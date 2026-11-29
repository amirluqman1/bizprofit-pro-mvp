-- =====================================================================
-- BizProfit Pro · Fasa 25: Modifier menu POS (saiz / gula / ais, extra berbayar)
--
-- Keputusan pengguna 29 Nov:
--   - Pilih satu (Kecil/Besar, Kurang manis) DAN tambah extra berbayar (+Telur RM1.50) DAN nota bebas
--     (nota bebas sudah wujud: pos_order_items.note).
--   - Kumpulan modifier dikongsi: dibuat sekali (cth. "Ais", "Extra"), kemudian dilekat pada banyak menu.
--
-- Apa berubah:
--   1. menu_modifier_groups: kumpulan (nama, satu pilihan atau banyak, wajib atau tidak) setiap outlet.
--   2. menu_modifier_options: pilihan dalam kumpulan (nama, tambahan harga >= 0, ada/habis).
--   3. menu_modifier_links: menu mana guna kumpulan mana.
--   4. pos_order_items: lajur modifier_ids (tablet hantar ID pilihan SAHAJA), modifiers (gambar snapshot
--      nama kumpulan, nama & harga pilihan, ditulis database), mod_price (jumlah tambahan seunit).
--      line_total = (unit_price + mod_price) * qty. pos_pay_order() sedia ada menjumlahkan line_total,
--      jadi jumlah bil kekal dikira database; harga dari tablet tidak pernah dipercayai.
--   5. Trigger pos_items_before_write() disemak: pilihan mesti dari kumpulan yang dilekat pada menu itu,
--      outlet sama, ada (tidak habis), kumpulan "pilih satu" maksimum satu pilihan, kumpulan wajib
--      mesti dipilih.
--
-- Siapa boleh buat apa:
--   Baca: sesiapa yang boleh guna POS outlet itu (can_keyin_outlet), sama dengan menu.
--   Tambah / ubah / padam kumpulan, pilihan dan lekatan: owner (semua outlet), admin (outlet sendiri),
--   pakej Pro ke atas (sama dengan menu_items, Fasa 12). Manager & staff: baca sahaja.
--   Syarikat lain: tiada akses (tenant_isolation).
--
-- Kes tepi:
--   - Modifier tidak boleh diubah selepas item ditambah ke bil (grant ubah hanya qty/note/removed_at).
--     Nak tukar: buang item dan tambah semula.
--   - Padam / ubah harga pilihan kemudian: order lama KEKAL (snapshot dalam pos_order_items.modifiers).
--   - Turun ke Free: kumpulan kekal dan masih dipakai pada order baru (baca sahaja), cuma tak boleh diubah.
--   - Menu dengan kumpulan wajib: order tanpa pilihan ditolak. Order dibuat sebelum Fasa 25 tidak terjejas.
-- Seluruh skrip satu transaksi: kalau satu langkah gagal, tiada apa berubah.
-- =====================================================================
begin;

-- 1. Kumpulan ------------------------------------------------------------------------------
create table public.menu_modifier_groups (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null default public.current_business_id() references public.businesses(id),
  outlet_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 40 and name = btrim(name)),
  multi boolean not null default false,       -- false = pilih satu, true = boleh pilih banyak
  required boolean not null default false,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  constraint menu_modifier_groups_biz_key unique (business_id, id),
  constraint menu_modifier_groups_name_key unique (outlet_id, name),
  foreign key (business_id, outlet_id) references public.outlets(business_id, id)
);

-- 2. Pilihan -------------------------------------------------------------------------------
create table public.menu_modifier_options (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null default public.current_business_id() references public.businesses(id),
  group_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 40 and name = btrim(name)),
  price numeric(12,2) not null default 0 check (price >= 0 and price <= 9999),
  available boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  constraint menu_modifier_options_name_key unique (group_id, name),
  foreign key (business_id, group_id) references public.menu_modifier_groups(business_id, id) on delete cascade
);
create index idx_modifier_options_group on public.menu_modifier_options (group_id);

-- 3. Lekatan menu <-> kumpulan --------------------------------------------------------------
create table public.menu_modifier_links (
  business_id uuid not null default public.current_business_id() references public.businesses(id),
  menu_item_id uuid not null,
  group_id uuid not null,
  primary key (menu_item_id, group_id),
  foreign key (business_id, menu_item_id) references public.menu_items(business_id, id) on delete cascade,
  foreign key (business_id, group_id) references public.menu_modifier_groups(business_id, id) on delete cascade
);
create index idx_modifier_links_group on public.menu_modifier_links (group_id);

-- Menu dan kumpulan mesti dari outlet yang sama.
create function public.modifier_links_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select outlet_id from public.menu_items where id = new.menu_item_id)
     is distinct from (select outlet_id from public.menu_modifier_groups where id = new.group_id) then
    raise exception 'Menu dan kumpulan modifier mesti dari outlet yang sama';
  end if;
  return new;
end $$;
revoke execute on function public.modifier_links_guard() from public, anon, authenticated;
create trigger trg_modifier_links_guard before insert or update on public.menu_modifier_links
  for each row execute function public.modifier_links_guard();

-- RLS: tiga table sama corak -------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['menu_modifier_groups', 'menu_modifier_options', 'menu_modifier_links'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format($p$create policy tenant_isolation on public.%I as restrictive for all to authenticated
      using (business_id = (select public.current_business_id()))
      with check (business_id = (select public.current_business_id()))$p$, t);
    execute format($p$create policy "pakej pro: tambah" on public.%I as restrictive for insert to authenticated
      with check ((select public.current_plan()) <> 'free')$p$, t);
    execute format($p$create policy "pakej pro: ubah" on public.%I as restrictive for update to authenticated
      using ((select public.current_plan()) <> 'free') with check ((select public.current_plan()) <> 'free')$p$, t);
    execute format($p$create policy "pakej pro: padam" on public.%I as restrictive for delete to authenticated
      using ((select public.current_plan()) <> 'free')$p$, t);
  end loop;
end $$;

-- Kumpulan: baca ikut outlet, urus oleh owner/admin outlet itu.
create policy "pos baca kumpulan" on public.menu_modifier_groups for select to authenticated
  using ((select public.can_keyin_outlet(menu_modifier_groups.outlet_id)));
create policy "owner admin urus kumpulan" on public.menu_modifier_groups for all to authenticated
  using ((select public.can_admin_outlet(menu_modifier_groups.outlet_id)))
  with check ((select public.can_admin_outlet(menu_modifier_groups.outlet_id)));
-- Pilihan & lekatan: ikut outlet kumpulan.
create policy "pos baca pilihan" on public.menu_modifier_options for select to authenticated
  using (exists (select 1 from public.menu_modifier_groups g where g.id = group_id
                 and (select public.can_keyin_outlet(g.outlet_id))));
create policy "owner admin urus pilihan" on public.menu_modifier_options for all to authenticated
  using (exists (select 1 from public.menu_modifier_groups g where g.id = group_id
                 and (select public.can_admin_outlet(g.outlet_id))))
  with check (exists (select 1 from public.menu_modifier_groups g where g.id = group_id
                 and (select public.can_admin_outlet(g.outlet_id))));
create policy "pos baca lekatan" on public.menu_modifier_links for select to authenticated
  using (exists (select 1 from public.menu_modifier_groups g where g.id = group_id
                 and (select public.can_keyin_outlet(g.outlet_id))));
create policy "owner admin urus lekatan" on public.menu_modifier_links for all to authenticated
  using (exists (select 1 from public.menu_modifier_groups g where g.id = group_id
                 and (select public.can_admin_outlet(g.outlet_id))))
  with check (exists (select 1 from public.menu_modifier_groups g where g.id = group_id
                 and (select public.can_admin_outlet(g.outlet_id))));

-- 4. Item order -----------------------------------------------------------------------------
alter table public.pos_order_items
  add column modifier_ids uuid[],
  add column modifiers jsonb not null default '[]'::jsonb,
  add column mod_price numeric(12,2) not null default 0 check (mod_price >= 0);
alter table public.pos_order_items drop column line_total;
alter table public.pos_order_items
  add column line_total numeric(12,2) generated always as ((unit_price + mod_price) * qty) stored;
grant insert (modifier_ids) on public.pos_order_items to authenticated;
-- (hanya baca modifier_ids/modifiers/mod_price; ubah kekal qty, note, removed_at)

-- 5. Trigger item: tambah semakan modifier ----------------------------------------------------
create or replace function public.pos_items_before_write() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  m public.menu_items; o public.pos_orders;
  ids uuid[]; n_opt int; r record; v_mods jsonb; v_price numeric;
begin
  if tg_op = 'INSERT' then
    select * into o from public.pos_orders where id = new.order_id;
    select * into m from public.menu_items where id = new.menu_item_id;
    if m.id is null or o.id is null or m.outlet_id <> o.outlet_id or m.business_id <> o.business_id then
      raise exception 'Menu tidak dijumpai untuk outlet ini';
    end if;
    if not m.available then raise exception 'Menu "%" sedang habis', m.name; end if;

    -- Modifier: tablet hantar ID sahaja; nama & harga dari database.
    select coalesce(array_agg(distinct x), '{}') into ids from unnest(coalesce(new.modifier_ids, '{}')) x;
    if cardinality(ids) > 20 then raise exception 'Terlalu banyak pilihan modifier'; end if;
    select count(*) into n_opt
      from public.menu_modifier_options op
      join public.menu_modifier_groups g on g.id = op.group_id
      join public.menu_modifier_links l on l.group_id = g.id and l.menu_item_id = m.id
     where op.id = any (ids) and g.outlet_id = o.outlet_id and g.business_id = o.business_id and op.available;
    if n_opt <> cardinality(ids) then
      raise exception 'Pilihan modifier tidak sah atau sudah habis untuk "%"', m.name;
    end if;
    for r in
      select g.id, g.name, g.multi, g.required,
             count(op.id) filter (where op.id = any (ids)) as dipilih
        from public.menu_modifier_groups g
        join public.menu_modifier_links l on l.group_id = g.id and l.menu_item_id = m.id
        left join public.menu_modifier_options op on op.group_id = g.id
       group by g.id, g.name, g.multi, g.required
    loop
      if r.required and r.dipilih = 0 then
        raise exception 'Pilih "%" untuk "%"', r.name, m.name;
      end if;
      if not r.multi and r.dipilih > 1 then
        raise exception 'Hanya satu pilihan dibenarkan untuk "%"', r.name;
      end if;
    end loop;
    select coalesce(jsonb_agg(jsonb_build_object('group', g.name, 'name', op.name, 'price', op.price)
                              order by g.sort_order, g.name, op.sort_order, op.name), '[]'::jsonb),
           coalesce(sum(op.price), 0)
      into v_mods, v_price
      from public.menu_modifier_options op join public.menu_modifier_groups g on g.id = op.group_id
     where op.id = any (ids);

    new.business_id := o.business_id;
    new.name := m.name;
    new.unit_price := m.selling_price;
    new.modifiers := v_mods;
    new.mod_price := v_price;
    new.created_by := (select auth.uid());
    new.removed_at := null; new.removed_by := null;
  else
    if old.removed_at is not null then raise exception 'Item ini sudah dibuang'; end if;
    if new.removed_at is not null then
      new.removed_at := now();
      new.removed_by := (select auth.uid());
    end if;
  end if;
  return new;
end $$;

commit;
