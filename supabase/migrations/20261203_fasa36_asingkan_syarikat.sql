-- =====================================================================
-- BizProfit Pro · Fasa 36: Asingkan satu outlet menjadi syarikat sendiri
--
-- Permintaan pengguna (3 Dis): 3 syarikat keluarga (Amir Food Industry Services,
-- Lubok Sarapan, Restoran 3 Intan) kini satu syarikat (satu business_id) dengan 3 outlet.
-- Mereka mahu setiap satu terasing sepenuhnya (SaaS: setiap business_id terasing).
-- Keputusan pengguna: emel berasingan setiap syarikat (tiada ubah kod app); Amir Food
-- kekal pada business_id asal; Lubok Sarapan & Restoran 3 Intan dipindah ke syarikat baru;
-- pakej disalin daripada syarikat asal (Business).
--
-- Apa berubah (MIGRATION INI TIDAK MENGUBAH DATA, hanya mencipta alat):
--   1. Fungsi public.asingkan_outlet(p_outlet, p_nama, p_pemilik) -> uuid (syarikat baru).
--      Satu panggilan = satu outlet dipindah ke syarikat baharu, dalam SATU transaksi
--      (gagal satu langkah, tiada apa berubah). Ia:
--        a. mencipta syarikat baru (pakej/tempoh disalin daripada syarikat asal);
--        b. menyalin SEMUA kategori + kaedah bayaran ke syarikat baru (rekod lama merujuknya
--           melalui FK komposit, jadi mesti wujud dengan nama/kunci sama);
--        c. memindahkan outlet itu dan semua datanya: transaksi, stok, pekerja, kehadiran,
--           gaji, advance, menu, POS (order, shift, refund), tetapan POS, jemputan, akaun staf,
--           DAN log audit milik outlet itu (supaya admin syarikat lama tak nampak audit syarikat
--           baru dan sebaliknya). Hanya lajur business_id berubah; kandungan audit tak disentuh;
--        d. menaikkan p_pemilik (mesti sudah ada akaun di outlet itu) kepada peranan owner;
--        e. mencatat operasi + bilangan baris dalam public.business_split_log.
--   2. Jadual public.business_split_log: jejak setiap pemisahan. RLS hidup tanpa polisi dan
--      semua hak dicabut, jadi hanya peranan database (postgres) boleh baca/tulis; tak boleh
--      diubah/dipadam lewat API.
--
-- Siapa boleh buat apa: fungsi ini HANYA boleh dipanggil oleh peranan database (postgres,
-- SQL Editor). Dicabut daripada public/anon/authenticated, jadi tiada pengguna app boleh
-- memindahkan outlet. Tiada perubahan polisi RLS lain.
--
-- Kes tepi (semua ditolak SEBELUM sebarang perubahan):
--   * outlet tak wujud / satu-satunya outlet syarikatnya (tiada apa nak diasingkan);
--   * p_pemilik tiada akaun di outlet itu;
--   * ada akaun owner LAIN di outlet itu (owner ialah peringkat syarikat, tak boleh dibelah);
--   * ada jadual baharu berlajur business_id yang fungsi ini belum diurus (elak data tertinggal);
--   * selepas pindah, mana-mana FK yatim ATAU rujukan antara dua syarikat berbeza
--     (cth. gaji dibayar guna transaksi outlet lain) -> batal dan rollback semuanya.
-- Trigger/FK mesti dimatikan sementara supaya pengawal transaksi/audit tak mencatat "ubah" palsu
-- dan FK komposit tak menghalang. Di Supabase, set_config('session_replication_role') DARI DALAM
-- fungsi ditolak (hanya pernyataan SET oleh postgres dibenarkan), jadi PEMANGGIL yang menetapkannya,
-- dalam transaksi yang sama (fungsi menolak kalau tak ditetapkan, sebelum mengubah apa-apa):
--     begin;
--     set local session_replication_role = replica;
--     select public.asingkan_outlet(<outlet>, '<nama syarikat>', <user pemilik>);
--     commit;
-- Integriti disahkan sendiri di hujung fungsi (kalau gagal, ralat; jangan commit).
-- category_audit (sejarah kategori peringkat syarikat) sengaja kekal pada syarikat asal.
-- =====================================================================
begin;

create table if not exists public.business_split_log (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  old_business uuid not null,
  new_business uuid not null,
  outlet_id uuid not null,
  new_name text not null,
  owner_user uuid not null,
  moved jsonb not null
);
alter table public.business_split_log enable row level security;
revoke all on public.business_split_log from public, anon, authenticated;

create or replace function public.asingkan_outlet(p_outlet uuid, p_nama text, p_pemilik uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_b uuid; new_b uuid; n int; r record; moved jsonb := '{}'::jsonb; bad int; tot int;
  -- (jadual, syarat). $1 = syarikat baru, $2 = outlet, $3 = syarikat lama
  spec text[][] := array[
    ['outlets',               'id = $2'],
    ['staff_profiles',        'outlet_id = $2'],
    ['staff_invites',         'outlet_id = $2'],
    ['pos_settings',          'outlet_id = $2'],
    ['transactions',          'outlet_id = $2'],
    ['transaction_audit',     'outlet_id = $2'],
    ['inventory_items',       'outlet_id = $2'],
    ['inventory_stock_logs',  'outlet_id = $2'],
    ['ingredient_costs',      'outlet_id = $2'],
    ['employees',             'outlet_id = $2'],
    ['attendance',            'employee_id in (select id from public.employees where outlet_id = $2)'],
    ['attendance_audit',      'outlet_id = $2'],
    ['payroll',               'employee_id in (select id from public.employees where outlet_id = $2)'],
    ['payroll_days',          'employee_id in (select id from public.employees where outlet_id = $2)'],
    ['salary_advances',       'employee_id in (select id from public.employees where outlet_id = $2)'],
    ['menu_categories',       'outlet_id = $2'],
    ['menu_items',            'outlet_id = $2'],
    ['menu_variants',         'menu_item_id in (select id from public.menu_items where outlet_id = $2)'],
    ['menu_addons',           'menu_item_id in (select id from public.menu_items where outlet_id = $2)'],
    ['menu_ingredients',      'menu_item_id in (select id from public.menu_items where outlet_id = $2)'],
    ['menu_modifier_groups',  'outlet_id = $2'],
    ['menu_modifier_options', 'group_id in (select id from public.menu_modifier_groups where outlet_id = $2)'],
    ['menu_modifier_links',   'group_id in (select id from public.menu_modifier_groups where outlet_id = $2)'],
    ['pos_shifts',            'outlet_id = $2'],
    ['pos_shift_moves',       'outlet_id = $2'],
    ['pos_orders',            'outlet_id = $2'],
    ['pos_order_items',       'order_id in (select id from public.pos_orders where outlet_id = $2)'],
    ['pos_refunds',           'order_id in (select id from public.pos_orders where outlet_id = $2)'],
    ['pos_refund_items',      'refund_id in (select f.id from public.pos_refunds f join public.pos_orders o on o.id = f.order_id where o.outlet_id = $2)']
  ];
  -- jadual berlajur business_id yang SENGAJA tak dipindah ikut outlet
  skip text[] := array['businesses', 'categories', 'payment_methods', 'category_audit', 'business_split_log'];
  i int; tbl text;
begin
  -- ===== Semakan awal (tiada apa berubah lagi) =====
  select business_id into old_b from public.outlets where id = p_outlet;
  if old_b is null then raise exception 'Outlet tidak wujud'; end if;
  if (select count(*) from public.outlets where business_id = old_b) < 2 then
    raise exception 'Ini satu-satunya outlet syarikatnya; tiada apa untuk diasingkan';
  end if;
  p_nama := btrim(coalesce(p_nama, ''));
  if length(p_nama) not between 1 and 120 then raise exception 'Nama syarikat tidak sah'; end if;
  if not exists (select 1 from public.staff_profiles where user_id = p_pemilik and outlet_id = p_outlet) then
    raise exception 'Pemilik mesti sudah ada akaun di outlet ini';
  end if;
  if exists (select 1 from public.staff_profiles where outlet_id = p_outlet and role = 'owner' and user_id <> p_pemilik) then
    raise exception 'Ada akaun owner lain di outlet ini; owner ialah peringkat syarikat dan tak boleh dibelah';
  end if;
  -- jadual baharu berlajur business_id yang belum diurus -> berhenti (elak data tertinggal di syarikat lama)
  for r in
    select c.table_name from information_schema.columns c
    join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
    where c.table_schema = 'public' and c.column_name = 'business_id'
  loop
    if r.table_name = any (skip) then continue; end if;
    if not exists (select 1 from unnest(array(select spec[i2][1] from generate_subscripts(spec, 1) i2)) x where x = r.table_name) then
      raise exception 'Jadual % ada business_id tetapi fungsi ini belum menguruskannya; kemas kini fungsi dahulu', r.table_name;
    end if;
  end loop;

  -- trigger/FK mesti sudah dimatikan oleh pemanggil (lihat header); kalau tidak, berhenti sebelum mengubah apa-apa
  if current_setting('session_replication_role') <> 'replica' then
    raise exception 'Mula dengan: begin; set local session_replication_role = replica; kemudian panggil fungsi ini; commit;';
  end if;

  -- ===== Pindah =====

  insert into public.businesses (name, plan, plan_until, trial_ends_at)
    select p_nama, plan, plan_until, trial_ends_at from public.businesses where id = old_b
    returning id into new_b;

  -- salin semua kategori + kaedah bayaran (sama kunci/nama supaya rekod lama sah di syarikat baru)
  insert into public.categories
    select * from jsonb_populate_recordset(null::public.categories,
      (select jsonb_agg(to_jsonb(c) || jsonb_build_object('business_id', new_b)) from public.categories c where c.business_id = old_b));
  get diagnostics n = row_count; moved := moved || jsonb_build_object('categories_disalin', n);
  insert into public.payment_methods
    select * from jsonb_populate_recordset(null::public.payment_methods,
      (select jsonb_agg(to_jsonb(p) || jsonb_build_object('business_id', new_b)) from public.payment_methods p where p.business_id = old_b));
  get diagnostics n = row_count; moved := moved || jsonb_build_object('payment_methods_disalin', n);

  for i in 1 .. array_length(spec, 1) loop
    tbl := spec[i][1];
    execute format('update public.%I set business_id = $1 where business_id = $3 and (%s)', tbl, spec[i][2])
      using new_b, p_outlet, old_b;
    get diagnostics n = row_count;
    moved := moved || jsonb_build_object(tbl, n);
  end loop;

  update public.staff_profiles set role = 'owner' where user_id = p_pemilik;

  -- ===== Sahkan integriti (kalau gagal, rollback semua) =====
  -- 1) FK yatim: setiap rujukan mesti masih jumpa baris induk
  for r in
    select con.conrelid::regclass as child, con.confrelid::regclass as parent,
      (select string_agg(format('c.%I = p.%I', ca.attname, pa.attname), ' and ' order by k.ord)
         from unnest(con.conkey, con.confkey) with ordinality k(ck, pk, ord)
         join pg_attribute ca on ca.attrelid = con.conrelid and ca.attnum = k.ck
         join pg_attribute pa on pa.attrelid = con.confrelid and pa.attnum = k.pk) as joincond,
      (select string_agg(format('c.%I is not null', ca.attname), ' and ')
         from unnest(con.conkey) ck join pg_attribute ca on ca.attrelid = con.conrelid and ca.attnum = ck) as notnull
    from pg_constraint con
    where con.contype = 'f' and con.connamespace = 'public'::regnamespace and con.confrelid::regclass::text not like 'auth.%'
  loop
    execute format('select count(*) from %s c where %s and not exists (select 1 from %s p where %s)', r.child, r.notnull, r.parent, r.joincond) into bad;
    if bad > 0 then raise exception 'Integriti gagal: % baris dalam % hilang induk (%)', bad, r.child, r.parent; end if;
  end loop;
  -- 2) rujukan merentas dua syarikat (kedua-dua jadual ada business_id)
  for r in
    select con.conrelid::regclass as child, con.confrelid::regclass as parent,
      (select string_agg(format('c.%I = p.%I', ca.attname, pa.attname), ' and ' order by k.ord)
         from unnest(con.conkey, con.confkey) with ordinality k(ck, pk, ord)
         join pg_attribute ca on ca.attrelid = con.conrelid and ca.attnum = k.ck
         join pg_attribute pa on pa.attrelid = con.confrelid and pa.attnum = k.pk) as joincond
    from pg_constraint con
    where con.contype = 'f' and con.connamespace = 'public'::regnamespace and con.confrelid::regclass::text not like 'auth.%'
      and exists (select 1 from pg_attribute a where a.attrelid = con.conrelid and a.attname = 'business_id' and not a.attisdropped)
      and exists (select 1 from pg_attribute a where a.attrelid = con.confrelid and a.attname = 'business_id' and not a.attisdropped)
  loop
    execute format('select count(*) from %s c join %s p on %s where c.business_id <> p.business_id', r.child, r.parent, r.joincond) into bad;
    if bad > 0 then raise exception 'Integriti gagal: % baris dalam % merujuk % syarikat lain', bad, r.child, r.parent; end if;
  end loop;
  -- 3) pekerja yang dipautkan ke akaun mesti akaun syarikat yang sama
  select count(*) into bad from public.employees e join public.staff_profiles s on s.user_id = e.user_id where s.business_id <> e.business_id;
  if bad > 0 then raise exception 'Integriti gagal: % pekerja dipautkan ke akaun syarikat lain', bad; end if;

  insert into public.business_split_log (old_business, new_business, outlet_id, new_name, owner_user, moved)
    values (old_b, new_b, p_outlet, p_nama, p_pemilik, moved);
  return new_b;
end $$;

revoke all on function public.asingkan_outlet(uuid, text, uuid) from public, anon, authenticated;

commit;
