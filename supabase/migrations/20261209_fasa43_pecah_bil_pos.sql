-- =====================================================================
-- BizProfit Pro · Fasa 43: Pecah bil POS ikut item (split bill)
--
-- Keputusan pengguna 9 Dis: satu meja, setiap orang bayar item sendiri. Kasir pilih item (dan berapa kuantiti) dari bil
-- terbuka untuk dipindah ke bil BARU; setiap bil dibayar dan dapat resit sendiri. (Pecah kaedah bayaran = fasa lain.)
--
-- Apa berubah:
--   1. Fungsi public.pos_split_order(p_order, p_new_order, p_items, p_label):
--      - p_items = [{"id": <item induk>, "qty": n}, ...]. Item dipindah dengan NAMA, HARGA, modifier, pilihan, nota,
--        pencipta dan masa asal (TIDAK dikira semula dari menu: harga yang pelanggan order kekal, walaupun menu sudah
--        habis / harga berubah / menu dipadam).
--      - Kuantiti penuh: baris itu sendiri dipindah (order_id ditukar). Sebahagian: kuantiti baris asal dikurangkan dan
--        salinan dengan kuantiti dipindah dicipta dalam bil baru. Add-on ikut induknya (kuantiti add-on = kuantiti induk).
--      - Bil baru: jenis order + no. meja sama dengan bil asal, nama bil = p_label, nombor order baru (trigger sedia ada).
--      - Item yang dipindah TIDAK ditanda "dibuang" (removed_at): ia bukan pembatalan. Setiap pecahan direkod dalam
--        jadual pos_order_splits (tak boleh diubah/dipadam oleh pengguna).
--   2. Trigger trg_pos_items_before_write dan trg_pos_items_zaddon dilangkau HANYA dalam fungsi ini (bendera
--      bizprofit.pos_pecah, sama corak dengan bizprofit.pos_batal Fasa 34). Pengguna tak boleh set bendera ini melalui API.
--
-- Siapa boleh buat apa: sesiapa yang boleh Key In di outlet bil itu (can_keyin_outlet: owner, admin, manager, staff
-- outlet sendiri), sama seperti tambah/ubah item bil terbuka. Syarikat lain: "Order tidak dijumpai".
--
-- Kes tepi:
--   - Hanya bil TERBUKA. Bil dibayar/dibatalkan ditolak.
--   - Mesti tinggal sekurang-kurangnya satu item dalam bil asal (pindah semua = tiada beza, bayar terus).
--   - Item add-on tak boleh dipilih sendiri (ia ikut induk). Item dibuang / item bil lain / ID berulang ditolak.
--   - Dipanggil semula dengan p_new_order yang sama (internet putus selepas berjaya): pulangkan hasil sama, tiada pindah dua kali.
--   - Add-on yang kuantitinya lain daripada induk (data lama): pindah sebahagian ditolak, pindah penuh dibenarkan.
-- Seluruh skrip satu transaksi: kalau satu langkah gagal, tiada apa berubah.
-- =====================================================================
begin;

-- 1. Log pecahan bil (baca sahaja untuk pengguna) ---------------------------------------------
create table public.pos_order_splits (
  id bigint generated always as identity primary key,
  business_id uuid not null references public.businesses(id),
  outlet_id uuid not null references public.outlets(id),
  from_order uuid not null,
  to_order uuid not null unique,
  items jsonb not null,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create index idx_pos_order_splits_from on public.pos_order_splits (from_order);
alter table public.pos_order_splits enable row level security;
revoke all on public.pos_order_splits from anon, authenticated;
grant select on public.pos_order_splits to authenticated;
create policy tenant_isolation on public.pos_order_splits as restrictive for all to authenticated
  using (business_id = (select public.current_business_id())) with check (business_id = (select public.current_business_id()));
create policy "baca pecahan bil" on public.pos_order_splits for select to authenticated
  using ((select public.can_keyin_outlet(outlet_id)));

-- 2. Trigger item: langkau bila bendera pecah bil hidup ------------------------------------------
drop trigger trg_pos_items_before_write on public.pos_order_items;
create trigger trg_pos_items_before_write before insert or update on public.pos_order_items
  for each row when (coalesce(current_setting('bizprofit.pos_pecah', true), '') <> 'on')
  execute function public.pos_items_before_write();
drop trigger trg_pos_items_zaddon on public.pos_order_items;
create trigger trg_pos_items_zaddon before insert on public.pos_order_items
  for each row when (coalesce(current_setting('bizprofit.pos_pecah', true), '') <> 'on')
  execute function public.pos_items_addon_check();

-- 3. Pecah bil -----------------------------------------------------------------------------------
create function public.pos_split_order(p_order uuid, p_new_order uuid, p_items jsonb, p_label text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  o public.pos_orders; n public.pos_orders; lg public.pos_order_splits;
  e jsonb; it public.pos_order_items; ad public.pos_order_items;
  v_id uuid; v_qty int; v_new uuid; v_ids uuid[] := '{}'; v_left int;
begin
  if p_order is null or p_new_order is null or p_order = p_new_order then raise exception 'Order tidak sah'; end if;
  select * into o from public.pos_orders where id = p_order for update;
  if o.id is null or o.business_id is distinct from public.current_business_id() then
    raise exception 'Order tidak dijumpai';
  end if;
  if not public.can_keyin_outlet(o.outlet_id) then raise exception 'Tiada akses untuk outlet ini'; end if;

  -- Dipanggil semula selepas berjaya: pulangkan hasil yang sama.
  select * into lg from public.pos_order_splits where to_order = p_new_order;
  if lg.id is not null then
    if lg.from_order <> p_order then raise exception 'Order tidak sah'; end if;
    select * into n from public.pos_orders where id = p_new_order;
    return jsonb_build_object('order_id', n.id, 'order_no', n.order_no, 'already', true);
  end if;
  if exists (select 1 from public.pos_orders where id = p_new_order) then raise exception 'Order tidak sah'; end if;

  if o.status <> 'terbuka' then raise exception 'Hanya bil terbuka boleh dipecahkan'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Pilih item untuk bil baru';
  end if;

  -- Bil baru (trigger sedia ada: status terbuka, tarikh KL, nombor order, pencipta).
  insert into public.pos_orders (id, business_id, outlet_id, order_type, table_no, label)
  values (p_new_order, o.business_id, o.outlet_id, o.order_type, o.table_no, nullif(left(trim(coalesce(p_label, '')), 100), ''));

  perform set_config('bizprofit.pos_pecah', 'on', true);
  for e in select * from jsonb_array_elements(p_items) loop
    begin
      v_id := (e->>'id')::uuid;
      v_qty := (e->>'qty')::int;
    exception when others then raise exception 'Senarai item tidak sah';
    end;
    if v_id is null or v_qty is null or v_qty < 1 then raise exception 'Senarai item tidak sah'; end if;
    if v_id = any(v_ids) then raise exception 'Item berulang dalam senarai'; end if;
    v_ids := v_ids || v_id;
    select * into it from public.pos_order_items where id = v_id and order_id = o.id and removed_at is null for update;
    if it.id is null then raise exception 'Item tidak dijumpai dalam bil ini'; end if;
    if it.parent_item_id is not null then raise exception 'Add-on ikut item induknya, pilih item induk'; end if;
    if v_qty > it.qty then raise exception 'Kuantiti "%" lebih daripada dalam bil', it.name; end if;

    if v_qty = it.qty then
      -- Pindah penuh: baris induk + add-on aktifnya.
      update public.pos_order_items set order_id = p_new_order
       where order_id = o.id and removed_at is null and (id = it.id or parent_item_id = it.id);
    else
      if exists (select 1 from public.pos_order_items where parent_item_id = it.id and removed_at is null and qty <> it.qty) then
        raise exception 'Add-on "%" tak sama kuantiti dengan induk, pindah semua sekali', it.name;
      end if;
      v_new := gen_random_uuid();
      insert into public.pos_order_items (id, business_id, order_id, menu_item_id, name, unit_price, qty, note, created_by,
                                          created_at, modifier_ids, modifiers, mod_price, parent_item_id, variant_id)
      values (v_new, it.business_id, p_new_order, it.menu_item_id, it.name, it.unit_price, v_qty, it.note, it.created_by,
              it.created_at, it.modifier_ids, it.modifiers, it.mod_price, null, it.variant_id);
      for ad in select * from public.pos_order_items where parent_item_id = it.id and removed_at is null order by created_at, id loop
        insert into public.pos_order_items (id, business_id, order_id, menu_item_id, name, unit_price, qty, note, created_by,
                                            created_at, modifier_ids, modifiers, mod_price, parent_item_id, variant_id)
        values (gen_random_uuid(), ad.business_id, p_new_order, ad.menu_item_id, ad.name, ad.unit_price, v_qty, ad.note, ad.created_by,
                ad.created_at, ad.modifier_ids, ad.modifiers, ad.mod_price, v_new, ad.variant_id);
      end loop;
      update public.pos_order_items set qty = qty - v_qty
       where order_id = o.id and removed_at is null and (id = it.id or parent_item_id = it.id);
    end if;
  end loop;
  perform set_config('bizprofit.pos_pecah', 'off', true);

  select count(*) into v_left from public.pos_order_items where order_id = o.id and removed_at is null;
  if v_left = 0 then raise exception 'Tinggalkan sekurang-kurangnya satu item dalam bil asal'; end if;

  insert into public.pos_order_splits (business_id, outlet_id, from_order, to_order, items, created_by)
  values (o.business_id, o.outlet_id, o.id, p_new_order, p_items, (select auth.uid()));

  select * into n from public.pos_orders where id = p_new_order;
  return jsonb_build_object('order_id', n.id, 'order_no', n.order_no, 'already', false);
end $$;
revoke execute on function public.pos_split_order(uuid, uuid, jsonb, text) from public, anon;
grant execute on function public.pos_split_order(uuid, uuid, jsonb, text) to authenticated;

commit;
