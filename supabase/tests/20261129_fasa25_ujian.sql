-- Ujian Fasa 25: modifier menu POS (semua dibatalkan). Hasil keluar sebagai ralat "HASIL UJIAN".
-- Syarikat A: owner, admin outlet 1, admin outlet 2, manager outlet 1, staff outlet 1. Syarikat B: owner.
do $$
declare res text := ''; gagal int := 0; n int; s text; num numeric;
  uO uuid := gen_random_uuid(); uAd uuid := gen_random_uuid(); uAd2 uuid := gen_random_uuid();
  uM uuid := gen_random_uuid(); uS uuid := gen_random_uuid(); uB uuid := gen_random_uuid();
  bizA uuid; bizB uuid; out1 uuid; out2 uuid; outB uuid;
  mTeh uuid; mNasi uuid; mB uuid; mOut2 uuid;
  gAis uuid; gExtra uuid; gSaiz uuid; gTakLekat uuid; gOut2 uuid; gB uuid;
  oKurang uuid; oBiasa uuid; oTelur uuid; oKeju uuid; oBesar uuid; oHabis uuid; oTak uuid; oOut2 uuid; oB uuid;
  ord uuid := gen_random_uuid(); it uuid := gen_random_uuid(); it2 uuid := gen_random_uuid(); sh uuid;
begin
  begin
    -- ===== Data ujian (sebagai postgres) =====
    insert into auth.users (id, email, aud, role) values
      (uO, 'uji-f25-owner@example.com', 'authenticated', 'authenticated'), (uAd, 'uji-f25-admin@example.com', 'authenticated', 'authenticated'),
      (uAd2, 'uji-f25-admin2@example.com', 'authenticated', 'authenticated'), (uM, 'uji-f25-mgr@example.com', 'authenticated', 'authenticated'),
      (uS, 'uji-f25-staff@example.com', 'authenticated', 'authenticated'), (uB, 'uji-f25-b@example.com', 'authenticated', 'authenticated');
    insert into public.businesses (name, plan, trial_ends_at) values ('UJI F25 A', 'business', null) returning id into bizA;
    insert into public.businesses (name, plan, trial_ends_at) values ('UJI F25 B', 'business', null) returning id into bizB;
    insert into public.outlets (business_id, name) values (bizA, 'UJI F25 A1') returning id into out1;
    insert into public.outlets (business_id, name) values (bizA, 'UJI F25 A2') returning id into out2;
    insert into public.outlets (business_id, name) values (bizB, 'UJI F25 B1') returning id into outB;
    insert into public.staff_profiles (user_id, business_id, outlet_id, role) values
      (uO, bizA, out1, 'owner'), (uAd, bizA, out1, 'admin'), (uAd2, bizA, out2, 'admin'),
      (uM, bizA, out1, 'manager'), (uS, bizA, out1, 'staff'), (uB, bizB, outB, 'owner');
    insert into public.payment_methods (business_id, name) values (bizA, 'Tunai');
    insert into public.menu_items (business_id, outlet_id, name, selling_price) values (bizA, out1, 'Teh Tarik', 2.5) returning id into mTeh;
    insert into public.menu_items (business_id, outlet_id, name, selling_price) values (bizA, out1, 'Nasi Lemak', 8) returning id into mNasi;
    insert into public.menu_items (business_id, outlet_id, name, selling_price) values (bizA, out2, 'Menu A2', 5) returning id into mOut2;
    insert into public.menu_items (business_id, outlet_id, name, selling_price) values (bizB, outB, 'Menu B', 5) returning id into mB;
    insert into public.menu_modifier_groups (business_id, outlet_id, name) values (bizA, out2, 'Kumpulan A2') returning id into gOut2;
    insert into public.menu_modifier_options (business_id, group_id, name, price) values (bizA, gOut2, 'Pilihan A2', 1) returning id into oOut2;
    insert into public.menu_modifier_groups (business_id, outlet_id, name) values (bizB, outB, 'Kumpulan B') returning id into gB;
    insert into public.menu_modifier_options (business_id, group_id, name, price) values (bizB, gB, 'Pilihan B', 1) returning id into oB;

    -- ===== Owner: cipta kumpulan, pilihan, lekatan =====
    perform set_config('request.jwt.claims', json_build_object('sub', uO, 'role', 'authenticated')::text, true);
    set local role authenticated;
    insert into public.menu_modifier_groups (outlet_id, name, multi, required, sort_order) values (out1, 'Ais', false, true, 1) returning id into gAis;
    insert into public.menu_modifier_groups (outlet_id, name, multi, required, sort_order) values (out1, 'Extra', true, false, 2) returning id into gExtra;
    insert into public.menu_modifier_groups (outlet_id, name) values (out1, 'Saiz') returning id into gTakLekat;
    insert into public.menu_modifier_options (group_id, name, price, sort_order) values (gAis, 'Kurang ais', 0, 1) returning id into oKurang;
    insert into public.menu_modifier_options (group_id, name, price, sort_order) values (gAis, 'Biasa', 0, 2) returning id into oBiasa;
    insert into public.menu_modifier_options (group_id, name, price, sort_order) values (gExtra, 'Telur', 1.5, 1) returning id into oTelur;
    insert into public.menu_modifier_options (group_id, name, price, sort_order) values (gExtra, 'Keju', 2, 2) returning id into oKeju;
    insert into public.menu_modifier_options (group_id, name, price, available) values (gExtra, 'Habis stok', 1, false) returning id into oHabis;
    insert into public.menu_modifier_options (group_id, name, price) values (gTakLekat, 'Besar', 2) returning id into oBesar;
    insert into public.menu_modifier_links (menu_item_id, group_id) values (mTeh, gAis), (mTeh, gExtra);
    res := res || E'Owner cipta kumpulan, pilihan, lekatan: OK\n';
    begin insert into public.menu_modifier_links (menu_item_id, group_id) values (mNasi, gOut2);
      res := res || E'Lekat menu outlet 1 pada kumpulan outlet 2: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || format(E'Lekat menu outlet 1 pada kumpulan outlet 2: ditolak (betul) — %s\n', sqlerrm); end;
    begin insert into public.menu_modifier_options (group_id, name, price) values (gExtra, 'Negatif', -1);
      res := res || E'Harga pilihan negatif: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Harga pilihan negatif: ditolak (betul)\n'; end;
    reset role;

    -- ===== Siapa boleh urus kumpulan =====
    perform set_config('request.jwt.claims', json_build_object('sub', uAd, 'role', 'authenticated')::text, true);
    set local role authenticated;
    insert into public.menu_modifier_groups (outlet_id, name) values (out1, 'Admin Kumpulan');
    res := res || E'Admin outlet 1 tambah kumpulan outlet 1: OK\n';
    reset role;
    foreach s in array array['manager', 'staff', 'admin2'] loop
      perform set_config('request.jwt.claims', json_build_object('sub', case s when 'manager' then uM when 'staff' then uS else uAd2 end, 'role', 'authenticated')::text, true);
      set local role authenticated;
      begin insert into public.menu_modifier_groups (outlet_id, name) values (out1, 'Jahat ' || s);
        res := res || format(E'%s tambah kumpulan outlet 1: DITERIMA (SALAH)\n', s); gagal := gagal + 1;
      exception when others then res := res || format(E'%s tambah kumpulan outlet 1: ditolak (betul)\n', s); end;
      update public.menu_modifier_options set price = 99 where id = oTelur; get diagnostics n = row_count;
      res := res || format(E'%s ubah harga pilihan: %s baris (jangka 0)\n', s, n); if n <> 0 then gagal := gagal + 1; end if;
      delete from public.menu_modifier_links where group_id = gAis; get diagnostics n = row_count;
      res := res || format(E'%s padam lekatan: %s baris (jangka 0)\n', s, n); if n <> 0 then gagal := gagal + 1; end if;
      reset role;
    end loop;

    -- ===== Staff baca & order =====
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.menu_modifier_options where group_id in (gAis, gExtra);
    res := res || format(E'Staff nampak pilihan outlet sendiri: %s (jangka 5)\n', n); if n <> 5 then gagal := gagal + 1; end if;
    select count(*) into n from public.menu_modifier_groups where outlet_id = out2;
    res := res || format(E'Staff nampak kumpulan outlet lain: %s (jangka 0)\n', n); if n <> 0 then gagal := gagal + 1; end if;

    insert into public.pos_orders (id, outlet_id) values (ord, out1);
    insert into public.pos_order_items (id, order_id, menu_item_id, qty, modifier_ids) values (it, ord, mTeh, 2, array[oKurang, oTelur, oKeju]);
    select mod_price, (select string_agg(x->>'group' || ':' || (x->>'name'), ', ') from jsonb_array_elements(modifiers) x)
      into num, s from public.pos_order_items where id = it;
    select line_total into n from public.pos_order_items where id = it;
    res := res || format(E'Teh x2 + Kurang ais + Telur + Keju: jumlah baris %s (jangka 12 = (2.5+3.5)x2), snapshot [%s]\n', n, s);
    if n <> 12 or num is distinct from 3.5 then gagal := gagal + 1; end if;

    begin insert into public.pos_order_items (order_id, menu_item_id, qty, modifier_ids) values (ord, mTeh, 1, array[oTelur]);
      res := res || E'Kumpulan wajib (Ais) tak dipilih: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || format(E'Kumpulan wajib tak dipilih: ditolak (betul) — %s\n', sqlerrm); end;
    begin insert into public.pos_order_items (order_id, menu_item_id, qty) values (ord, mTeh, 1);
      res := res || E'Tiada modifier langsung pada menu berkumpulan wajib: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Tiada modifier langsung pada menu berkumpulan wajib: ditolak (betul)\n'; end;
    begin insert into public.pos_order_items (order_id, menu_item_id, qty, modifier_ids) values (ord, mTeh, 1, array[oKurang, oBiasa]);
      res := res || E'Dua pilihan dalam kumpulan "pilih satu": DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || format(E'Dua pilihan dalam kumpulan "pilih satu": ditolak (betul) — %s\n', sqlerrm); end;
    begin insert into public.pos_order_items (order_id, menu_item_id, qty, modifier_ids) values (ord, mTeh, 1, array[oKurang, oBesar]);
      res := res || E'Pilihan dari kumpulan tak dilekat pada menu: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Pilihan dari kumpulan tak dilekat pada menu: ditolak (betul)\n'; end;
    begin insert into public.pos_order_items (order_id, menu_item_id, qty, modifier_ids) values (ord, mTeh, 1, array[oKurang, oHabis]);
      res := res || E'Pilihan yang habis: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Pilihan yang habis: ditolak (betul)\n'; end;
    begin insert into public.pos_order_items (order_id, menu_item_id, qty, modifier_ids) values (ord, mTeh, 1, array[oKurang, oOut2]);
      res := res || E'Pilihan outlet lain: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Pilihan outlet lain: ditolak (betul)\n'; end;
    begin insert into public.pos_order_items (order_id, menu_item_id, qty, modifier_ids) values (ord, mTeh, 1, array[oKurang, oB]);
      res := res || E'Pilihan syarikat lain: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Pilihan syarikat lain: ditolak (betul)\n'; end;
    begin insert into public.pos_order_items (order_id, menu_item_id, qty, modifier_ids) values (ord, mTeh, 1, array[gen_random_uuid()]);
      res := res || E'ID pilihan rekaan: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'ID pilihan rekaan: ditolak (betul)\n'; end;
    begin insert into public.pos_order_items (order_id, menu_item_id, qty, mod_price) values (ord, mNasi, 1, 0);
      res := res || E'Tablet hantar mod_price sendiri: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Tablet hantar mod_price sendiri: ditolak (betul)\n'; end;
    insert into public.pos_order_items (id, order_id, menu_item_id, qty) values (it2, ord, mNasi, 1);
    res := res || E'Menu tanpa kumpulan modifier masih boleh dipesan: OK\n';
    begin update public.pos_order_items set modifier_ids = array[oBiasa] where id = it;
      res := res || E'Ubah modifier selepas tambah: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Ubah modifier selepas tambah: ditolak (betul)\n'; end;
    update public.pos_order_items set qty = 3 where id = it;
    select line_total into num from public.pos_order_items where id = it;
    res := res || format(E'Ubah qty 2→3: jumlah baris %s (jangka 18)\n', num); if num <> 18 then gagal := gagal + 1; end if;
    reset role;

    -- Owner ubah harga & padam pilihan: order lama kekal (snapshot)
    perform set_config('request.jwt.claims', json_build_object('sub', uO, 'role', 'authenticated')::text, true);
    set local role authenticated;
    update public.menu_modifier_options set price = 5 where id = oTelur;
    delete from public.menu_modifier_options where id = oKeju;
    select line_total into num from public.pos_order_items where id = it;
    select count(*) into n from public.pos_order_items i, jsonb_array_elements(i.modifiers) x where i.id = it and x->>'name' = 'Keju';
    res := res || format(E'Harga/padam pilihan kemudian: jumlah baris %s (jangka 18), snapshot Keju %s (jangka 1)\n', num, n);
    if num <> 18 or n <> 1 then gagal := gagal + 1; end if;
    reset role;

    -- ===== Bayar: jumlah bil guna harga modifier =====
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    sh := public.pos_open_shift(out1, 100);
    s := (public.pos_pay_order(ord, 'Tunai', 50)->>'total');
    res := res || format(E'Jumlah bil dibayar: %s (jangka 26 = 18 + 8)\n', s); if s::numeric <> 26 then gagal := gagal + 1; end if;
    reset role;

    -- ===== Syarikat B =====
    perform set_config('request.jwt.claims', json_build_object('sub', uB, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.menu_modifier_groups where business_id = bizA;
    res := res || format(E'Owner B nampak kumpulan A: %s (jangka 0)\n', n); if n <> 0 then gagal := gagal + 1; end if;
    begin insert into public.menu_modifier_options (business_id, group_id, name) values (bizA, gAis, 'Jahat');
      res := res || E'Owner B tambah pilihan pada kumpulan A: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Owner B tambah pilihan pada kumpulan A: ditolak (betul)\n'; end;
    begin insert into public.menu_modifier_links (business_id, menu_item_id, group_id) values (bizB, mB, gAis);
      res := res || E'Owner B lekat menu B pada kumpulan A: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Owner B lekat menu B pada kumpulan A: ditolak (betul)\n'; end;
    insert into public.menu_modifier_groups (outlet_id, name) values (outB, 'Ais');
    res := res || E'Owner B cipta kumpulan sendiri (nama sama dengan A): OK\n';
    reset role;

    -- ===== Pakej Free: baca & order kekal, ubah disekat =====
    update public.businesses set plan = 'free' where id = bizA;
    perform set_config('request.jwt.claims', json_build_object('sub', uO, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin insert into public.menu_modifier_groups (outlet_id, name) values (out1, 'Free Jahat');
      res := res || E'Free: tambah kumpulan: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Free: tambah kumpulan: ditolak (betul)\n'; end;
    update public.menu_modifier_options set price = 77 where id = oBiasa; get diagnostics n = row_count;
    res := res || format(E'Free: ubah pilihan: %s baris (jangka 0)\n', n); if n <> 0 then gagal := gagal + 1; end if;
    select count(*) into n from public.menu_modifier_groups where outlet_id = out1;
    res := res || format(E'Free: kumpulan masih boleh dibaca: %s (jangka >0)\n', n); if n = 0 then gagal := gagal + 1; end if;
    reset role;

    raise exception 'UNDO_UJIAN';
  exception when raise_exception then if sqlerrm <> 'UNDO_UJIAN' then raise; end if; end;
  raise exception E'\n===== HASIL UJIAN FASA 25 (semua dibatalkan) =====\n%\nGAGAL: % ujian', res, gagal;
end $$;
