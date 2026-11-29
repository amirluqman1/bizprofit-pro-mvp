-- =====================================================================
-- BizProfit Pro · Fasa 27: Add-on dari menu sedia ada (cth. Nasi Lemak + Ayam Goreng + Telur Mata)
--
-- Keputusan pengguna 29 Nov:
--   - Lauk tambahan diambil dari MENU sedia ada (nama & harga ikut menu itu), bukan ditaip semula.
--   - Pelanggan boleh tick banyak add-on (atau tiada langsung).
--
-- Apa berubah:
--   1. menu_addons: menu mana boleh ditambah pada menu mana (cth. Nasi Lemak -> Ayam Goreng). Outlet sama.
--   2. pos_order_items.parent_item_id: add-on disimpan sebagai BARIS SENDIRI (menu sebenar, harga menu itu
--      disalin oleh DB macam biasa) yang menunjuk ke baris induk. Jumlah bil tidak berubah cara dikira
--      (pos_pay_order jumlahkan line_total semua baris). Laporan menu / stok / refund boleh guna baris ini terus.
--   3. Trigger: add-on mesti dalam order sama, induk bukan add-on (satu peringkat), induk belum dibuang,
--      dan menu add-on mesti dilekat pada menu induk (menu_addons). Buang induk = add-on ikut dibuang.
--
-- Siapa boleh buat apa:
--   Baca menu_addons: sesiapa yang boleh guna POS outlet itu. Tambah / padam: owner (semua outlet),
--   admin (outlet sendiri), pakej Pro ke atas (sama dengan menu_items, Fasa 12). Syarikat lain: tiada akses.
--
-- Kes tepi:
--   - Menu add-on yang Habis (available = false): ditolak oleh trigger sedia ada.
--   - Padam menu add-on / menu induk: lekatan dipadam (cascade); order lama kekal (nama & harga disalin).
--   - Menu tak boleh jadi add-on dirinya sendiri.
-- Seluruh skrip satu transaksi: kalau satu langkah gagal, tiada apa berubah.
-- =====================================================================
begin;

-- 1. Lekatan add-on ----------------------------------------------------------------------
create table public.menu_addons (
  business_id uuid not null default public.current_business_id() references public.businesses(id),
  menu_item_id uuid not null,
  addon_item_id uuid not null,
  sort_order int not null default 0,
  primary key (menu_item_id, addon_item_id),
  check (menu_item_id <> addon_item_id),
  foreign key (business_id, menu_item_id) references public.menu_items(business_id, id) on delete cascade,
  foreign key (business_id, addon_item_id) references public.menu_items(business_id, id) on delete cascade
);
create index idx_menu_addons_addon on public.menu_addons (addon_item_id);

create function public.menu_addons_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select outlet_id from public.menu_items where id = new.menu_item_id)
     is distinct from (select outlet_id from public.menu_items where id = new.addon_item_id) then
    raise exception 'Menu dan add-on mesti dari outlet yang sama';
  end if;
  return new;
end $$;
revoke execute on function public.menu_addons_guard() from public, anon, authenticated;
create trigger trg_menu_addons_guard before insert or update on public.menu_addons
  for each row execute function public.menu_addons_guard();

alter table public.menu_addons enable row level security;
revoke all on public.menu_addons from anon, authenticated;
grant select, insert, update, delete on public.menu_addons to authenticated;
create policy tenant_isolation on public.menu_addons as restrictive for all to authenticated
  using (business_id = (select public.current_business_id()))
  with check (business_id = (select public.current_business_id()));
create policy "pakej pro: tambah" on public.menu_addons as restrictive for insert to authenticated
  with check ((select public.current_plan()) <> 'free');
create policy "pakej pro: ubah" on public.menu_addons as restrictive for update to authenticated
  using ((select public.current_plan()) <> 'free') with check ((select public.current_plan()) <> 'free');
create policy "pakej pro: padam" on public.menu_addons as restrictive for delete to authenticated
  using ((select public.current_plan()) <> 'free');
create policy "pos baca add-on" on public.menu_addons for select to authenticated
  using (exists (select 1 from public.menu_items m where m.id = menu_item_id
                 and (select public.can_keyin_outlet(m.outlet_id))));
create policy "owner admin urus add-on" on public.menu_addons for all to authenticated
  using (exists (select 1 from public.menu_items m where m.id = menu_item_id
                 and (select public.can_admin_outlet(m.outlet_id))))
  with check (exists (select 1 from public.menu_items m where m.id = menu_item_id
                 and (select public.can_admin_outlet(m.outlet_id))));

-- 2. Baris add-on dalam order ------------------------------------------------------------
alter table public.pos_order_items add column parent_item_id uuid references public.pos_order_items(id);
create index idx_pos_order_items_parent on public.pos_order_items (parent_item_id);
grant insert (parent_item_id) on public.pos_order_items to authenticated;

-- Semakan add-on (berjalan selepas trigger harga sedia ada, ikut abjad nama trigger).
create function public.pos_items_addon_check() returns trigger
language plpgsql security definer set search_path = '' as $$
declare p public.pos_order_items;
begin
  if new.parent_item_id is null then return new; end if;
  select * into p from public.pos_order_items where id = new.parent_item_id;
  if p.id is null or p.order_id <> new.order_id then raise exception 'Add-on mesti dalam order yang sama'; end if;
  if p.parent_item_id is not null then raise exception 'Add-on tidak boleh ada add-on sendiri'; end if;
  if p.removed_at is not null then raise exception 'Item induk sudah dibuang'; end if;
  if not exists (select 1 from public.menu_addons a where a.menu_item_id = p.menu_item_id and a.addon_item_id = new.menu_item_id) then
    raise exception '"%" bukan add-on untuk "%"', new.name, p.name;
  end if;
  return new;
end $$;
revoke execute on function public.pos_items_addon_check() from public, anon, authenticated;
create trigger trg_pos_items_zaddon before insert on public.pos_order_items
  for each row execute function public.pos_items_addon_check();

-- Buang induk: add-on ikut dibuang (direkod removed_at/by melalui trigger sedia ada).
create function public.pos_items_remove_addons() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.removed_at is null and new.removed_at is not null and new.parent_item_id is null then
    update public.pos_order_items set removed_at = now() where parent_item_id = new.id and removed_at is null;
  end if;
  return null;
end $$;
revoke execute on function public.pos_items_remove_addons() from public, anon, authenticated;
create trigger trg_pos_items_remove_addons after update of removed_at on public.pos_order_items
  for each row execute function public.pos_items_remove_addons();

commit;
