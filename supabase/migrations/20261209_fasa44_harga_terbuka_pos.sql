-- Fasa 44: harga terbuka (open price) untuk menu POS. Menu bertanda "Open price" tiada harga tetap:
-- juruwang taip harga masa jual (macam kalkulator), cth. kuih timbang, katering, tempahan khas.
--
-- Apa berubah:
--   1. menu_items.open_price (boolean, lalai false). Hanya owner/admin boleh tukar (polisi menu sedia ada).
--   2. pos_order_items.custom_price: harga yang ditaip (0.01 hingga 99,999.99). Staff boleh INSERT lajur ini sahaja,
--      tidak boleh UPDATE (harga tak boleh diubah selepas baris dibuat; padam baris & tambah semula).
--   3. Trigger pos_items_before_write (versi Fasa 28 + Fasa 43 sedia ada, langkah lain TIDAK diubah):
--        - menu open_price: custom_price WAJIB; unit_price = custom_price. Tiada pilihan harga penuh (variant) untuk menu ini.
--        - menu biasa: custom_price dibuang (jadi null), unit_price kekal dari database. Tablet tak boleh ubah harga menu biasa.
--      Add-on / modifier (mod_price) tetap dikira database dan ditambah atas harga yang ditaip.
-- Kes tepi: pecah bil (Fasa 43) menyalin unit_price (trigger dilangkau), jadi harga yang ditaip ikut ke bil baru.
--   Refund guna baris item sedia ada. Menu RM0 yang bukan open_price kekal disorok dari POS (tiada perubahan).
-- Siapa boleh taip harga: sesiapa yang boleh jual di outlet itu (sama seperti kalkulator POS); harga direkod dalam baris item.
-- Bila lajur belum wujud: kod POS tahan (lihat pos/js/app.js), ciri ini sahaja yang tersembunyi.
begin;

alter table public.menu_items add column open_price boolean not null default false;

alter table public.pos_order_items add column custom_price numeric(12,2)
  check (custom_price is null or (custom_price > 0 and custom_price <= 99999.99));
grant insert (custom_price) on public.pos_order_items to authenticated;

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
      if m.open_price then raise exception 'Menu "%" harga terbuka, tiada pilihan harga', m.name; end if;
      select * into v from public.menu_variants where id = new.variant_id and menu_item_id = m.id;
      if v.id is null then raise exception 'Pilihan tidak sah untuk "%"', m.name; end if;
      if not v.available then raise exception '"% %" sedang habis', m.name, v.name; end if;
    elsif not m.open_price and exists (select 1 from public.menu_variants where menu_item_id = m.id and available) then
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
    -- Harga terbuka (Fasa 44): hanya menu bertanda open_price boleh bawa harga yang ditaip di tablet.
    -- Menu biasa: custom_price dibuang senyap, harga tetap dari database.
    if m.open_price then
      if new.custom_price is null then raise exception 'Masukkan harga untuk "%"', m.name; end if;
      new.unit_price := new.custom_price;
    else
      new.custom_price := null;
      new.unit_price := coalesce(v.price, m.selling_price);
    end if;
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
