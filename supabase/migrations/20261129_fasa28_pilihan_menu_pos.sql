-- =====================================================================
-- BizProfit Pro · Fasa 28: Pilihan menu (harga penuh) + add-on milik menu
--
-- Keputusan pengguna 29 Nov (contoh Nasi Lemak):
--   - "Pilih satu" dengan HARGA PENUH: Telur RM3, Ayam RM8. Resit tulis "Nasi Lemak Telur" (bukan "+ Telur").
--   - Add-on bebas dengan harga tambahan: Telur +RM1.50, Ayam +RM6, Paru +RM5. Resit tulis "+ Paru" di bawah.
--   - Setup mesti mudah: taip terus dalam Edit menu, tanpa konsep "kumpulan".
--
-- Apa berubah:
--   1. menu_variants: pilihan harga penuh setiap menu (nama, harga > 0, ada/habis, susunan).
--   2. pos_order_items.variant_id: tablet hantar ID pilihan SAHAJA. Trigger tetapkan harga = harga pilihan
--      dan nama = "<menu> <pilihan>". Menu yang ada pilihan tersedia WAJIB dipilih.
--   3. menu_modifier_groups.menu_item_id: kumpulan add-on milik satu menu (disembunyi dari senarai kumpulan
--      kongsi). Semakan, harga dan snapshot guna sistem modifier Fasa 25 sedia ada.
--      Nama kumpulan unik setiap outlet hanya untuk kumpulan kongsi; kumpulan milik menu unik setiap menu.
--
-- Siapa boleh buat apa:
--   Baca pilihan: sesiapa yang boleh guna POS outlet itu. Tambah / ubah / padam: owner (semua outlet),
--   admin (outlet sendiri), pakej Pro ke atas (sama dengan menu_items, Fasa 12). Syarikat lain: tiada akses.
--
-- Kes tepi:
--   - Semua pilihan Habis: menu dijual tanpa pilihan (harga menu biasa).
--   - Padam pilihan: order lama kekal (nama & harga disalin; variant_id jadi null).
--   - Order sebelum Fasa 28 dan menu tanpa pilihan: tidak terjejas.
-- Seluruh skrip satu transaksi: kalau satu langkah gagal, tiada apa berubah.
-- =====================================================================
begin;

-- 1. Pilihan harga penuh -------------------------------------------------------------------
create table public.menu_variants (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null default public.current_business_id() references public.businesses(id),
  menu_item_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 40 and name = btrim(name)),
  price numeric(12,2) not null check (price > 0 and price <= 99999),
  available boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  constraint menu_variants_name_key unique (menu_item_id, name),
  foreign key (business_id, menu_item_id) references public.menu_items(business_id, id) on delete cascade
);
create index idx_menu_variants_menu on public.menu_variants (menu_item_id);

alter table public.menu_variants enable row level security;
revoke all on public.menu_variants from anon, authenticated;
grant select, insert, update, delete on public.menu_variants to authenticated;
create policy tenant_isolation on public.menu_variants as restrictive for all to authenticated
  using (business_id = (select public.current_business_id()))
  with check (business_id = (select public.current_business_id()));
create policy "pakej pro: tambah" on public.menu_variants as restrictive for insert to authenticated
  with check ((select public.current_plan()) <> 'free');
create policy "pakej pro: ubah" on public.menu_variants as restrictive for update to authenticated
  using ((select public.current_plan()) <> 'free') with check ((select public.current_plan()) <> 'free');
create policy "pakej pro: padam" on public.menu_variants as restrictive for delete to authenticated
  using ((select public.current_plan()) <> 'free');
create policy "pos baca pilihan menu" on public.menu_variants for select to authenticated
  using (exists (select 1 from public.menu_items m where m.id = menu_item_id
                 and (select public.can_keyin_outlet(m.outlet_id))));
create policy "owner admin urus pilihan menu" on public.menu_variants for all to authenticated
  using (exists (select 1 from public.menu_items m where m.id = menu_item_id
                 and (select public.can_admin_outlet(m.outlet_id))))
  with check (exists (select 1 from public.menu_items m where m.id = menu_item_id
                 and (select public.can_admin_outlet(m.outlet_id))));

-- 2. Kumpulan add-on milik menu ------------------------------------------------------------
alter table public.menu_modifier_groups add column menu_item_id uuid;
alter table public.menu_modifier_groups add constraint menu_modifier_groups_menu_fk
  foreign key (business_id, menu_item_id) references public.menu_items(business_id, id) on delete cascade;
alter table public.menu_modifier_groups drop constraint menu_modifier_groups_name_key;
create unique index menu_modifier_groups_shared_name_key on public.menu_modifier_groups (outlet_id, name) where menu_item_id is null;
create unique index menu_modifier_groups_menu_name_key on public.menu_modifier_groups (menu_item_id, name) where menu_item_id is not null;

create function public.modifier_groups_menu_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.menu_item_id is not null
     and (select outlet_id from public.menu_items where id = new.menu_item_id) is distinct from new.outlet_id then
    raise exception 'Kumpulan add-on mesti dari outlet yang sama dengan menunya';
  end if;
  return new;
end $$;
revoke execute on function public.modifier_groups_menu_guard() from public, anon, authenticated;
create trigger trg_modifier_groups_menu_guard before insert or update on public.menu_modifier_groups
  for each row execute function public.modifier_groups_menu_guard();

-- 3. Item order: pilihan harga penuh ---------------------------------------------------------
alter table public.pos_order_items add column variant_id uuid references public.menu_variants(id) on delete set null;
grant insert (variant_id) on public.pos_order_items to authenticated;

create or replace function public.pos_items_before_write() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  m public.menu_items; o public.pos_orders; v public.menu_variants;
  ids uuid[]; n_opt int; r record; v_mods jsonb; v_price numeric;
begin
  if tg_op = 'INSERT' then
    select * into o from public.pos_orders where id = new.order_id;
    select * into m from public.menu_items where id = new.menu_item_id;
    if m.id is null or o.id is null or m.outlet_id <> o.outlet_id or m.business_id <> o.business_id then
      raise exception 'Menu tidak dijumpai untuk outlet ini';
    end if;
    if not m.available then raise exception 'Menu "%" sedang habis', m.name; end if;

    -- Pilihan harga penuh (Fasa 28)
    if new.variant_id is not null then
      select * into v from public.menu_variants where id = new.variant_id and menu_item_id = m.id;
      if v.id is null then raise exception 'Pilihan tidak sah untuk "%"', m.name; end if;
      if not v.available then raise exception '"% %" sedang habis', m.name, v.name; end if;
    elsif exists (select 1 from public.menu_variants where menu_item_id = m.id and available) then
      raise exception 'Pilih satu pilihan untuk "%"', m.name;
    end if;

    -- Modifier / add-on (Fasa 25): tablet hantar ID sahaja; nama & harga dari database.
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
    new.name := case when v.id is not null then m.name || ' ' || v.name else m.name end;
    new.unit_price := coalesce(v.price, m.selling_price);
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
