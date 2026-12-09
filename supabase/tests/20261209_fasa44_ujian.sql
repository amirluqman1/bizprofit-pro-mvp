-- Ujian Fasa 44: harga terbuka (open price) POS. Semua dibatalkan; hasil keluar sebagai ralat "HASIL UJIAN".
-- Syarikat A: owner, admin outlet 2, staff outlet 1. Syarikat B: owner.
do $$
declare res text := ''; gagal int := 0; n int; s text; num numeric; j jsonb;
  uO uuid := gen_random_uuid(); uAd2 uuid := gen_random_uuid(); uS uuid := gen_random_uuid(); uB uuid := gen_random_uuid();
  bizA uuid; bizB uuid; out1 uuid; out2 uuid; outB uuid;
  mKuih uuid; mNasi uuid; mTelur uuid; mBiasa uuid; mVar uuid; mBMenu uuid;
  ord uuid := gen_random_uuid(); nw uuid := gen_random_uuid(); ordB uuid := gen_random_uuid();
  itK uuid := gen_random_uuid(); itKA uuid := gen_random_uuid(); itN uuid := gen_random_uuid(); itT uuid := gen_random_uuid();
begin
  begin
    insert into auth.users (id, email, aud, role) values
      (uO, 'uji-f44-owner@example.com', 'authenticated', 'authenticated'), (uAd2, 'uji-f44-admin2@example.com', 'authenticated', 'authenticated'),
      (uS, 'uji-f44-staff@example.com', 'authenticated', 'authenticated'), (uB, 'uji-f44-b@example.com', 'authenticated', 'authenticated');
    insert into public.businesses (name, plan, trial_ends_at) values ('UJI F44 A', 'business', null) returning id into bizA;
    insert into public.businesses (name, plan, trial_ends_at) values ('UJI F44 B', 'business', null) returning id into bizB;
    insert into public.outlets (business_id, name) values (bizA, 'UJI F44 A1') returning id into out1;
    insert into public.outlets (business_id, name) values (bizA, 'UJI F44 A2') returning id into out2;
    insert into public.outlets (business_id, name) values (bizB, 'UJI F44 B1') returning id into outB;
    insert into public.staff_profiles (user_id, business_id, outlet_id, role) values
      (uO, bizA, out1, 'owner'), (uAd2, bizA, out2, 'admin'), (uS, bizA, out1, 'staff'), (uB, bizB, outB, 'owner');
    insert into public.payment_methods (business_id, name) values (bizA, 'Tunai'), (bizB, 'Tunai');
    insert into public.menu_items (business_id, outlet_id, name, selling_price) values (bizA, out1, 'Kuih Timbang', 0) returning id into mKuih;
    insert into public.menu_items (business_id, outlet_id, name, selling_price) values (bizA, out1, 'Nasi Lemak', 8) returning id into mNasi;
    insert into public.menu_items (business_id, outlet_id, name, selling_price) values (bizA, out1, 'Telur Mata', 1.5) returning id into mTelur;
    insert into public.menu_items (business_id, outlet_id, name, selling_price) values (bizA, out1, 'Menu Biasa', 5) returning id into mBiasa;
    insert into public.menu_items (business_id, outlet_id, name, selling_price) values (bizA, out1, 'Menu Pilihan', 0) returning id into mVar;
    insert into public.menu_items (business_id, outlet_id, name, selling_price) values (bizB, outB, 'Menu B', 0) returning id into mBMenu;
    insert into public.menu_variants (business_id, menu_item_id, name, price) values (bizA, mVar, 'Besar', 9);
    insert into public.menu_addons (business_id, menu_item_id, addon_item_id, sort_order) values (bizA, mKuih, mTelur, 1);

    -- ===== Siapa boleh tanda menu harga terbuka =====
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    update public.menu_items set open_price = true where id = mKuih;
    get diagnostics n = row_count;
    res := res || format(E'Staff tanda open_price: %s baris berubah (jangka 0)\n', n); if n <> 0 then gagal := gagal + 1; end if;
    reset role;
    foreach s in array array['admin outlet 2', 'owner syarikat B'] loop
      perform set_config('request.jwt.claims', json_build_object('sub', case s when 'admin outlet 2' then uAd2 else uB end, 'role', 'authenticated')::text, true);
      set local role authenticated;
      update public.menu_items set open_price = true where id = mKuih;
      get diagnostics n = row_count;
      res := res || format(E'%s tanda open_price menu A1: %s baris berubah (jangka 0)\n', s, n); if n <> 0 then gagal := gagal + 1; end if;
      reset role;
    end loop;
    perform set_config('request.jwt.claims', json_build_object('sub', uO, 'role', 'authenticated')::text, true);
    set local role authenticated;
    update public.menu_items set open_price = true where id in (mKuih, mVar);
    get diagnostics n = row_count;
    res := res || format(E'Owner tanda open_price: %s baris berubah (jangka 2)\n', n); if n <> 2 then gagal := gagal + 1; end if;
    reset role;
    update public.menu_items set open_price = true where id = mBMenu;

    -- ===== Staff jual =====
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    insert into public.pos_orders (id, outlet_id) values (ord, out1);

    -- Diterima: harga ditaip + add-on telur
    insert into public.pos_order_items (id, order_id, menu_item_id, qty, custom_price) values (itK, ord, mKuih, 2, 12.35);
    insert into public.pos_order_items (id, order_id, menu_item_id, qty, parent_item_id) values (itKA, ord, mTelur, 2, itK);
    select unit_price, line_total into num, s from public.pos_order_items where id = itK;
    res := res || format(E'Open price 12.35 x2: unit %s, jumlah %s (jangka 12.35, 24.70)\n', num, s); if num <> 12.35 or s::numeric <> 24.70 then gagal := gagal + 1; end if;
    select string_agg(name || ':' || line_total, ', ' order by name) into s from public.pos_order_items where order_id = ord;
    res := res || format(E'Baris order: %s (jangka Kuih Timbang:24.70, Telur Mata:3.00)\n', s); if s is distinct from 'Kuih Timbang:24.70, Telur Mata:3.00' then gagal := gagal + 1; end if;
    -- sempadan sah
    insert into public.pos_order_items (order_id, menu_item_id, qty, custom_price) values (ord, mKuih, 1, 0.01), (ord, mKuih, 1, 99999.99);
    select count(*) into n from public.pos_order_items where order_id = ord and menu_item_id = mKuih and unit_price in (0.01, 99999.99);
    res := res || format(E'Harga sempadan 0.01 dan 99999.99 diterima: %s (jangka 2)\n', n); if n <> 2 then gagal := gagal + 1; end if;

    -- Menu biasa: custom_price dibuang, harga dari database
    insert into public.pos_order_items (id, order_id, menu_item_id, qty, custom_price) values (itN, ord, mBiasa, 1, 0.5);
    select unit_price, custom_price::text into num, s from public.pos_order_items where id = itN;
    res := res || format(E'Menu biasa dengan custom_price 0.50: unit %s, custom_price %s (jangka 5.00, null)\n', num, coalesce(s, 'null')); if num <> 5 or s is not null then gagal := gagal + 1; end if;

    -- Ditolak
    foreach s in array array['tiada harga', 'harga 0', 'harga negatif', 'lebih had', 'menu ada pilihan harga', 'menu syarikat lain'] loop
      begin
        if s = 'menu syarikat lain' then insert into public.pos_order_items (order_id, menu_item_id, qty, custom_price) values (ord, mBMenu, 1, 5);
        elsif s = 'menu ada pilihan harga' then insert into public.pos_order_items (order_id, menu_item_id, qty, custom_price, variant_id)
          values (ord, mVar, 1, 5, (select id from public.menu_variants where menu_item_id = mVar));
        else insert into public.pos_order_items (order_id, menu_item_id, qty, custom_price) values (ord, mKuih, 1,
          case s when 'tiada harga' then null when 'harga 0' then 0 when 'harga negatif' then -3 else 100000 end);
        end if;
        res := res || format(E'Ditolak? %s: DITERIMA (SALAH)\n', s); gagal := gagal + 1;
      exception when others then res := res || format(E'Ditolak? %s: ditolak (betul: %s)\n', s, left(sqlerrm, 70)); end;
    end loop;

    -- Selepas dibuat, harga tak boleh diubah oleh staff
    foreach s in array array['custom_price', 'unit_price'] loop
      begin
        execute format('update public.pos_order_items set %I = 1 where id = %L', s, itK);
        res := res || format(E'Staff ubah %s selepas: DITERIMA (SALAH)\n', s); gagal := gagal + 1;
      exception when others then res := res || format(E'Staff ubah %s selepas: ditolak (betul)\n', s); end;
    end loop;
    update public.pos_order_items set qty = 3 where id = itK;
    select unit_price into num from public.pos_order_items where id = itK;
    res := res || format(E'Ubah kuantiti ok, harga kekal: %s (jangka 12.35)\n', num); if num <> 12.35 then gagal := gagal + 1; end if;
    update public.pos_order_items set qty = 2 where id = itK;
    reset role;

    -- Harga menu berubah kemudian: baris sedia ada kekal
    update public.menu_items set selling_price = 3 where id = mKuih;
    select unit_price into num from public.pos_order_items where id = itK;
    res := res || format(E'Selepas selling_price menu ditukar, harga baris: %s (jangka 12.35)\n', num); if num <> 12.35 then gagal := gagal + 1; end if;
    -- Menu dimatikan open_price: tambah tanpa harga ikut selling_price (3.00), harga ditaip dibuang
    update public.menu_items set open_price = false where id = mKuih;
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    insert into public.pos_order_items (id, order_id, menu_item_id, qty, custom_price) values (itT, ord, mKuih, 1, 99);
    select unit_price into num from public.pos_order_items where id = itT;
    res := res || format(E'Menu bukan lagi open price, custom_price 99: unit %s (jangka 3.00)\n', num); if num <> 3 then gagal := gagal + 1; end if;
    reset role;
    update public.menu_items set open_price = true, selling_price = 0 where id = mKuih;
    delete from public.pos_order_items where id = itT;

    -- ===== Pecah bil: harga ditaip ikut ke bil baru =====
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    j := public.pos_split_order(ord, nw, jsonb_build_array(jsonb_build_object('id', itK, 'qty', 1)));
    select string_agg(name || ':' || qty || ':' || unit_price || ':' || line_total, ', ' order by name) into s from public.pos_order_items where order_id = nw;
    res := res || format(E'Pecah bil: %s (jangka Kuih Timbang:1:12.35:12.35, Telur Mata:1:1.50:1.50)\n', s);
    if s is distinct from 'Kuih Timbang:1:12.35:12.35, Telur Mata:1:1.50:1.50' then gagal := gagal + 1; end if;

    -- ===== Bayar: jumlah ikut harga ditaip =====
    perform public.pos_open_shift(out1, 100);
    j := public.pos_pay_order(nw, 'Tunai', 20, null, null, null);
    num := (select total from public.pos_orders where id = nw);
    res := res || format(E'Bayar bil pecahan: jumlah %s (jangka 13.85)\n', num); if num <> 13.85 then gagal := gagal + 1; end if;
    reset role;

    -- ===== Syarikat B tak nampak item A =====
    perform set_config('request.jwt.claims', json_build_object('sub', uB, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.pos_order_items where custom_price is not null;
    res := res || format(E'Syarikat B nampak baris harga terbuka A: %s (jangka 0)\n', n); if n <> 0 then gagal := gagal + 1; end if;
    insert into public.pos_orders (id, outlet_id) values (ordB, outB);
    insert into public.pos_order_items (order_id, menu_item_id, qty, custom_price) values (ordB, mBMenu, 1, 7);
    select unit_price into num from public.pos_order_items where order_id = ordB;
    res := res || format(E'Syarikat B jual menu open price sendiri: %s (jangka 7.00)\n', num); if num <> 7 then gagal := gagal + 1; end if;
    begin insert into public.pos_order_items (order_id, menu_item_id, qty, custom_price) values (ordB, mKuih, 1, 1);
      res := res || E'B guna menu open price syarikat A: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'B guna menu open price syarikat A: ditolak (betul)\n'; end;
    reset role;

    raise exception 'UNDO_UJIAN';
  exception when raise_exception then if sqlerrm <> 'UNDO_UJIAN' then raise; end if; end;
  raise exception E'\n===== HASIL UJIAN FASA 44 (semua dibatalkan) =====\n%\nHASIL UJIAN (% gagal)', res, gagal;
end $$;
