-- Fasa 31: urus kategori Rekod (tambah, tukar nama, tukar jenis, sembunyi, padam) oleh owner dan admin
--
-- Latar: jadual categories tiada cara tulis dari app (hanya SQL). Transaksi menyimpan NAMA kategori sebagai teks dan
-- disambung oleh foreign key (business_id, category, type) -> categories(business_id, name, type).
--
-- Siapa boleh apa:
--  - owner dan admin (mana-mana outlet) sahaja. Kategori dikongsi seluruh syarikat. Manager/staff: baca sahaja.
--  - Semua tulis melalui fungsi (security definer). Grant tulis terus pada jadual dicabut (sebelum ini hanya RLS yang menghalang).
--
-- Apa berubah:
--  1. categories.active (lalai true): kategori disembunyi tidak muncul untuk Key In baru, tetapi data lama kekal dan laporan masih nampak.
--  2. FK transactions -> categories jadi ON UPDATE CASCADE: tukar nama kategori mengemas kini semua transaksi lama sekali.
--     Setiap transaksi yang berubah direkod oleh trigger transactions_guard dalam transaction_audit (macam ubah biasa).
--  3. category_add / category_update / category_set_active / category_delete. Tukar nama juga mengemas kini
--     pos_shift_moves.category (cash out menunggu tutup shift, Fasa 30), kalau tidak tutup shift gagal kerana nama lama.
--  4. category_audit: log kekal setiap tambah/ubah/sembunyi/tunjuk/padam (owner/admin boleh baca, tidak boleh diubah/dipadam).
--
-- Jenis kategori (kind): sales | income | non_profit_in (Masuk) dan expense | non_profit_out (Keluar).
--   sales = jualan (masuk Sales & untung); income = pendapatan lain (untung, bukan jualan);
--   non_profit_in = bukan untung (cth. duit owner, pinjaman); expense = belanja (kira dalam untung);
--   non_profit_out = bukan belanja operasi (cth. owner ambil duit, bayar balik pinjaman, cukai, beli aset).
--
-- Kes tepi:
--  - Kategori sistem DIKUNCI (tak boleh tukar nama/jenis, sembunyi atau padam): 'Jualan POS', 'Refund POS', 'Staff Wages'
--    (kod POS dan gaji menulis nama itu terus; transaksi gaji/POS juga dilindungi trigger).
--  - Jenis Masuk/Keluar tidak boleh ditukar. Tukar jenis (penanda untung/jualan) mengubah cara transaksi LAMA dikira dalam laporan.
--  - Padam hanya kalau tiada transaksi dan tiada cash out POS menunggu. Kalau sudah dipakai: sembunyikan.
--  - Nama 1 hingga 40 aksara, unik dalam syarikat (merentas Masuk dan Keluar).
begin;

-- 1. Lajur sembunyi
alter table public.categories add column active boolean not null default true;

-- 2. FK ON UPDATE CASCADE (tukar nama mengalir ke transaksi)
alter table public.transactions drop constraint transactions_category_type_fk;
alter table public.transactions add constraint transactions_category_type_fk
  foreign key (business_id, category, type) references public.categories (business_id, name, type) on update cascade;

-- 3. Cabut grant tulis terus (semua tulis melalui fungsi)
revoke insert, update, delete, truncate, references, trigger on public.categories from anon, authenticated;

-- 4. Log audit kategori
create table public.category_audit (
  id bigint generated always as identity primary key,
  business_id uuid not null references public.businesses(id),
  action text not null check (action in ('tambah', 'ubah', 'sembunyi', 'tunjuk', 'padam')),
  category_key text not null,
  old_data jsonb,
  new_data jsonb,
  changed_by uuid,
  changed_by_email text,
  changed_by_role text,
  changed_at timestamptz not null default now()
);
alter table public.category_audit enable row level security;
revoke all on public.category_audit from anon, authenticated;
grant select on public.category_audit to authenticated;
create policy tenant_isolation on public.category_audit as restrictive for all to authenticated
  using (business_id = (select public.current_business_id())) with check (business_id = (select public.current_business_id()));
create policy "owner admin baca audit kategori" on public.category_audit for select to authenticated
  using (exists (select 1 from public.staff_profiles sp where sp.user_id = (select auth.uid()) and sp.role in ('owner', 'admin')));
create function public.category_audit_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin raise exception 'Log audit kategori tidak boleh diubah atau dipadam.'; end $$;
create trigger trg_category_audit_immutable before update or delete on public.category_audit
  for each row execute function public.category_audit_immutable();

-- 5. Pembantu
create function public.can_manage_categories() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.staff_profiles sp where sp.user_id = (select auth.uid()) and sp.role in ('owner', 'admin'))
$$;
revoke execute on function public.can_manage_categories() from public, anon;
grant execute on function public.can_manage_categories() to authenticated;

create function public.category_locked(p_key text, p_name text) returns boolean
language sql immutable set search_path = '' as $$
  select p_key in ('INPOS', 'OUTREFUNDPOS', 'OUT06') or p_name in ('Jualan POS', 'Refund POS', 'Staff Wages')
$$;
revoke execute on function public.category_locked(text, text) from public, anon;
grant execute on function public.category_locked(text, text) to authenticated;

-- DALAMAN: tulis log audit
create function public.category_log(p_action text, p_key text, p_old jsonb, p_new jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.category_audit (business_id, action, category_key, old_data, new_data, changed_by, changed_by_email, changed_by_role)
  values (public.current_business_id(), p_action, p_key, p_old, p_new, (select auth.uid()),
          (select u.email from auth.users u where u.id = (select auth.uid())),
          (select sp.role from public.staff_profiles sp where sp.user_id = (select auth.uid())));
end $$;
revoke execute on function public.category_log(text, text, jsonb, jsonb) from public, anon, authenticated;

-- 6. Tambah
create function public.category_add(p_name text, p_kind text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  biz uuid := public.current_business_id(); v_name text := btrim(coalesce(p_name, ''));
  v_type text; v_profit boolean; v_sales boolean; v_prefix text; v_n int; v_key text;
begin
  if not public.can_manage_categories() or biz is null then raise exception 'Hanya owner atau admin boleh urus kategori'; end if;
  if length(v_name) not between 1 and 40 then raise exception 'Nama kategori mesti 1 hingga 40 aksara'; end if;
  select x.t, x.p, x.s into v_type, v_profit, v_sales from (values
    ('sales', 'In', true, true), ('income', 'In', true, false), ('non_profit_in', 'In', false, false),
    ('expense', 'Out', true, false), ('non_profit_out', 'Out', false, false)) as x(k, t, p, s) where x.k = p_kind;
  if v_type is null then raise exception 'Jenis kategori tidak sah'; end if;
  if exists (select 1 from public.categories where business_id = biz and name = v_name) then
    raise exception 'Kategori "%" sudah wujud', v_name;
  end if;
  perform pg_advisory_xact_lock(hashtext('category:' || biz::text));
  v_prefix := case when v_type = 'In' then 'IN' else 'OUT' end;
  select coalesce(max(substring(key from '^' || v_prefix || '([0-9]+)$')::int), 0) + 1 into v_n
    from public.categories where business_id = biz and key ~ ('^' || v_prefix || '[0-9]+$');
  v_key := v_prefix || lpad(v_n::text, 2, '0');
  insert into public.categories (business_id, key, name, type, counts_in_profit, is_sales)
  values (biz, v_key, v_name, v_type, v_profit, v_sales);
  perform public.category_log('tambah', v_key, null,
    jsonb_build_object('name', v_name, 'type', v_type, 'counts_in_profit', v_profit, 'is_sales', v_sales));
  return v_key;
end $$;

-- 7. Tukar nama dan/atau jenis (p_kind null = jenis tak berubah)
create function public.category_update(p_key text, p_name text, p_kind text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  biz uuid := public.current_business_id(); c public.categories; v_name text := btrim(coalesce(p_name, ''));
  v_type text; v_profit boolean; v_sales boolean;
begin
  if not public.can_manage_categories() or biz is null then raise exception 'Hanya owner atau admin boleh urus kategori'; end if;
  select * into c from public.categories where business_id = biz and key = p_key for update;
  if c.key is null then raise exception 'Kategori tidak dijumpai'; end if;
  if public.category_locked(c.key, c.name) then raise exception 'Kategori sistem "%" tidak boleh diubah', c.name; end if;
  if length(v_name) not between 1 and 40 then raise exception 'Nama kategori mesti 1 hingga 40 aksara'; end if;
  v_profit := c.counts_in_profit; v_sales := c.is_sales;
  if p_kind is not null then
    select x.t, x.p, x.s into v_type, v_profit, v_sales from (values
      ('sales', 'In', true, true), ('income', 'In', true, false), ('non_profit_in', 'In', false, false),
      ('expense', 'Out', true, false), ('non_profit_out', 'Out', false, false)) as x(k, t, p, s) where x.k = p_kind;
    if v_type is null then raise exception 'Jenis kategori tidak sah'; end if;
    if v_type <> c.type then raise exception 'Masuk/Keluar tidak boleh ditukar. Buat kategori baru.'; end if;
  end if;
  if v_name = c.name and v_profit = c.counts_in_profit and v_sales = c.is_sales then return; end if;
  if v_name <> c.name and exists (select 1 from public.categories where business_id = biz and name = v_name) then
    raise exception 'Kategori "%" sudah wujud', v_name;
  end if;
  if v_name <> c.name then
    -- cash out POS yang menunggu tutup shift menyimpan nama sebagai teks
    update public.pos_shift_moves set category = v_name where business_id = biz and category = c.name;
  end if;
  -- nama berubah: ON UPDATE CASCADE mengemas kini semua transaksi (setiap satu direkod dalam transaction_audit)
  update public.categories set name = v_name, counts_in_profit = v_profit, is_sales = v_sales
   where business_id = biz and key = p_key;
  perform public.category_log('ubah', p_key,
    jsonb_build_object('name', c.name, 'counts_in_profit', c.counts_in_profit, 'is_sales', c.is_sales),
    jsonb_build_object('name', v_name, 'counts_in_profit', v_profit, 'is_sales', v_sales));
end $$;

-- 8. Sembunyi / tunjuk
create function public.category_set_active(p_key text, p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare biz uuid := public.current_business_id(); c public.categories;
begin
  if not public.can_manage_categories() or biz is null then raise exception 'Hanya owner atau admin boleh urus kategori'; end if;
  select * into c from public.categories where business_id = biz and key = p_key for update;
  if c.key is null then raise exception 'Kategori tidak dijumpai'; end if;
  if public.category_locked(c.key, c.name) then raise exception 'Kategori sistem "%" tidak boleh diubah', c.name; end if;
  if p_active is null then raise exception 'Nilai tidak sah'; end if;
  if c.active = p_active then return; end if;
  update public.categories set active = p_active where business_id = biz and key = p_key;
  perform public.category_log(case when p_active then 'tunjuk' else 'sembunyi' end, p_key,
    jsonb_build_object('name', c.name, 'active', c.active), jsonb_build_object('name', c.name, 'active', p_active));
end $$;

-- 9. Padam (hanya kalau tak dipakai)
create function public.category_delete(p_key text) returns void
language plpgsql security definer set search_path = '' as $$
declare biz uuid := public.current_business_id(); c public.categories; n int;
begin
  if not public.can_manage_categories() or biz is null then raise exception 'Hanya owner atau admin boleh urus kategori'; end if;
  select * into c from public.categories where business_id = biz and key = p_key for update;
  if c.key is null then raise exception 'Kategori tidak dijumpai'; end if;
  if public.category_locked(c.key, c.name) then raise exception 'Kategori sistem "%" tidak boleh dipadam', c.name; end if;
  select count(*) into n from public.transactions where business_id = biz and category = c.name;
  if n > 0 then raise exception 'Kategori "%" ada % transaksi. Sembunyikan kategori ini, jangan padam.', c.name, n; end if;
  if exists (select 1 from public.pos_shift_moves where business_id = biz and category = c.name) then
    raise exception 'Kategori "%" dipakai cash out POS. Sembunyikan kategori ini, jangan padam.', c.name;
  end if;
  delete from public.categories where business_id = biz and key = p_key;
  perform public.category_log('padam', p_key,
    jsonb_build_object('name', c.name, 'type', c.type, 'counts_in_profit', c.counts_in_profit, 'is_sales', c.is_sales), null);
end $$;

revoke execute on function public.category_add(text, text), public.category_update(text, text, text),
  public.category_set_active(text, boolean), public.category_delete(text) from public, anon;
grant execute on function public.category_add(text, text), public.category_update(text, text, text),
  public.category_set_active(text, boolean), public.category_delete(text) to authenticated;

commit;
