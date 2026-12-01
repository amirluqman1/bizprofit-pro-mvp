-- Ujian Fasa 34: Rekod jualan POS = satu baris setiap kaedah bayaran (semua dibatalkan). Hasil keluar sebagai ralat "HASIL UJIAN".
-- Syarikat A: owner, admin outlet 1, manager outlet 1, staff outlet 1. Syarikat B: owner.
-- NOTA: ujian Fasa 30 mengandaikan satu baris setiap order (jangka "2 baris" dsb.). Selepas Fasa 34 itu berubah (sengaja),
-- jadi bahagian Rekod dalam ujian Fasa 30 akan gagal. Jangan jalankan semula; ujian ini menggantikannya untuk tingkah laku Rekod.
do $$
declare res text := ''; gagal int := 0; n int; num numeric; j jsonb; today date := (now() at time zone 'Asia/Kuala_Lumpur')::date;
  uO uuid := gen_random_uuid(); uAd uuid := gen_random_uuid(); uM uuid := gen_random_uuid();
  uS uuid := gen_random_uuid(); uB uuid := gen_random_uuid();
  bizA uuid; bizB uuid; out1 uuid; outB uuid; mTeh uuid; mNasi uuid;
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); o3 uuid := gen_random_uuid(); o5 uuid := gen_random_uuid();
  o7 uuid := gen_random_uuid(); o8 uuid := gen_random_uuid(); o9 uuid := gen_random_uuid();
  i1t uuid := gen_random_uuid(); i1n uuid := gen_random_uuid(); i2n uuid := gen_random_uuid(); i3 uuid := gen_random_uuid();
  i5 uuid := gen_random_uuid(); i7 uuid := gen_random_uuid(); i8 uuid := gen_random_uuid(); i9 uuid := gen_random_uuid();
  r1 uuid := gen_random_uuid(); r2 uuid := gen_random_uuid(); r3 uuid := gen_random_uuid();
  sh uuid; sh2 uuid; txT bigint; txQ bigint; txR bigint;
begin
  begin
    insert into auth.users (id, email, aud, role) values
      (uO, 'uji-f34-owner@example.com', 'authenticated', 'authenticated'), (uAd, 'uji-f34-admin@example.com', 'authenticated', 'authenticated'),
      (uM, 'uji-f34-mgr@example.com', 'authenticated', 'authenticated'), (uS, 'uji-f34-staff@example.com', 'authenticated', 'authenticated'),
      (uB, 'uji-f34-b@example.com', 'authenticated', 'authenticated');
    insert into public.businesses (name, plan, trial_ends_at) values ('UJI F34 A', 'business', null) returning id into bizA;
    insert into public.businesses (name, plan, trial_ends_at) values ('UJI F34 B', 'business', null) returning id into bizB;
    insert into public.outlets (business_id, name) values (bizA, 'UJI F34 A1') returning id into out1;
    insert into public.outlets (business_id, name) values (bizB, 'UJI F34 B1') returning id into outB;
    insert into public.staff_profiles (user_id, business_id, outlet_id, role) values
      (uO, bizA, out1, 'owner'), (uAd, bizA, out1, 'admin'), (uM, bizA, out1, 'manager'), (uS, bizA, out1, 'staff'), (uB, bizB, outB, 'owner');
    insert into public.payment_methods (business_id, name) values (bizA, 'Tunai'), (bizA, 'QR');
    insert into public.categories (business_id, key, name, type, counts_in_profit) values (bizA, 'OUTUJI34', 'Belanja UJI', 'Out', true);
    insert into public.menu_items (business_id, outlet_id, name, selling_price) values (bizA, out1, 'Teh', 2.5) returning id into mTeh;
    insert into public.menu_items (business_id, outlet_id, name, selling_price) values (bizA, out1, 'Nasi', 8) returning id into mNasi;

    -- ===== Shift 1 (staff): jual tunai + QR, satu dengan diskaun, cash out =====
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    sh := public.pos_open_shift(out1, 100);
    insert into public.pos_orders (id, outlet_id) values (o1, out1);
    insert into public.pos_order_items (id, order_id, menu_item_id, qty) values (i1t, o1, mTeh, 3), (i1n, o1, mNasi, 1);
    perform public.pos_pay_order(o1, 'Tunai', 20);                                  -- 15.5 tunai (nanti refund 2.5 -> bersih 13)
    insert into public.pos_orders (id, outlet_id) values (o2, out1);
    insert into public.pos_order_items (id, order_id, menu_item_id, qty) values (i2n, o2, mNasi, 2);
    perform public.pos_pay_order(o2, 'QR');                                         -- 16 QR
    insert into public.pos_orders (id, outlet_id) values (o3, out1);
    insert into public.pos_order_items (id, order_id, menu_item_id, qty) values (i3, o3, mNasi, 1);
    perform public.pos_pay_order(o3, 'Tunai', 8);                                   -- 8 tunai
    insert into public.pos_orders (id, outlet_id) values (o5, out1);
    insert into public.pos_order_items (id, order_id, menu_item_id, qty) values (i5, o5, mTeh, 4);
    perform public.pos_pay_order(o5, 'QR');                                         -- 10 QR, di-refund penuh sebelum tutup
    insert into public.pos_orders (id, outlet_id) values (o7, out1);
    insert into public.pos_order_items (id, order_id, menu_item_id, qty) values (i7, o7, mNasi, 1);
    perform public.pos_pay_order(o7, 'QR', null, 'rm', 1, 'Kawan');                 -- 8 - 1 = 7 QR
    perform public.pos_cash_move(sh, 'keluar', 5, 'Beli ais', 'Belanja UJI');
    reset role;

    -- ===== Refund sebelum tutup (admin) =====
    perform set_config('request.jwt.claims', json_build_object('sub', uAd, 'role', 'authenticated')::text, true);
    set local role authenticated;
    perform public.pos_refund_order(r1, o1, jsonb_build_array(jsonb_build_object('item_id', i1t, 'qty', 1)), 'Teh tumpah');
    perform public.pos_refund_order(r2, o5, jsonb_build_array(jsonb_build_object('item_id', i5, 'qty', 4)), 'Pelanggan batal');
    reset role;
    select count(*) into n from public.transactions where business_id = bizA;
    res := res || format(E'Semasa shift terbuka: %s transaksi di Rekod (jangka 0)\n', n); if n <> 0 then gagal := gagal + 1; end if;

    -- ===== Tutup shift 1 (staff) =====
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    perform public.pos_close_shift(sh, 116);
    reset role;

    select count(*), coalesce(sum(amount), 0) into n, num from public.transactions where business_id = bizA and category = 'Jualan POS' and type = 'In';
    res := res || format(E'Jualan POS dalam Rekod: %s baris, RM %s (jangka 2 baris: Tunai 21 + QR 23 = 44; bukan satu baris setiap order)\n', n, num);
    if n <> 2 or num <> 44 then gagal := gagal + 1; end if;
    select id into txT from public.transactions where business_id = bizA and category = 'Jualan POS' and payment_method = 'Tunai';
    select id into txQ from public.transactions where business_id = bizA and category = 'Jualan POS' and payment_method = 'QR';
    select amount into num from public.transactions where id = txT;
    res := res || format(E'Baris Tunai: RM %s (jangka 21 = o1 bersih 13 + o3 8)\n', num); if num is distinct from 21 then gagal := gagal + 1; end if;
    select amount into num from public.transactions where id = txQ;
    res := res || format(E'Baris QR: RM %s (jangka 23 = o2 16 + o7 bersih diskaun 7; o5 penuh refund tiada)\n', num); if num is distinct from 23 then gagal := gagal + 1; end if;
    select count(*) into n from public.transactions where business_id = bizA and category = 'Jualan POS'
      and description like 'Jualan POS · Shift __:__-__:__' and reference_no = 'POS-' || left(sh::text, 8) and created_by = uS and transaction_date = today;
    res := res || format(E'Keterangan "Jualan POS · Shift HH:MM-HH:MM", rujukan shift, juruwang penutup, tarikh hari ini: %s (jangka 2)\n', n); if n <> 2 then gagal := gagal + 1; end if;
    select count(*) into n from public.pos_orders where transaction_id = txT and id in (o1, o3);
    res := res || format(E'Order o1 + o3 menunjuk ke baris Tunai: %s (jangka 2)\n', n); if n <> 2 then gagal := gagal + 1; end if;
    select count(*) into n from public.pos_orders where transaction_id = txQ and id in (o2, o7);
    res := res || format(E'Order o2 + o7 menunjuk ke baris QR: %s (jangka 2)\n', n); if n <> 2 then gagal := gagal + 1; end if;
    select count(*) into n from public.pos_orders where id = o5 and transaction_id is not null;
    res := res || format(E'Order o5 (penuh refund) ada transaksi: %s (jangka 0)\n', n); if n <> 0 then gagal := gagal + 1; end if;
    select count(*) into n from public.transactions where business_id = bizA and type = 'Out' and category = 'Belanja UJI' and amount = 5 and payment_method = 'Tunai' and reference_no like 'SHIFT-%';
    res := res || format(E'Cash out masuk Rekod satu baris (tak berubah): %s (jangka 1)\n', n); if n <> 1 then gagal := gagal + 1; end if;

    -- pos_post_shift kali kedua: tiada baris berganda
    perform public.pos_post_shift(sh);
    select count(*) into n from public.transactions where business_id = bizA and category = 'Jualan POS';
    res := res || format(E'Selepas pos_post_shift kali kedua: %s baris Jualan POS (jangka 2)\n', n); if n <> 2 then gagal := gagal + 1; end if;

    -- ===== Baris gabungan dilindungi di Rekod =====
    perform set_config('request.jwt.claims', json_build_object('sub', uAd, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin update public.transactions set amount = 1 where id = txQ;
      res := res || E'Admin ubah jumlah baris gabungan: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Admin ubah jumlah baris gabungan: ditolak (betul)\n'; end;
    begin update public.transactions set amount = amount - 1 where id = txQ;
      res := res || E'Admin kurangkan jumlah baris gabungan terus di Rekod: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Admin kurangkan jumlah baris gabungan terus di Rekod: ditolak (betul)\n'; end;
    begin delete from public.transactions where id = txQ;
      res := res || E'Admin padam baris gabungan di Rekod: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Admin padam baris gabungan di Rekod: ditolak (betul)\n'; end;
    reset role;
    perform set_config('request.jwt.claims', json_build_object('sub', uO, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin delete from public.transactions where id = txT;                              -- ditolak trigger ATAU 0 baris (RLS): yang penting baris kekal
    exception when others then null; end;
    reset role;
    select count(*) into n from public.transactions where id = txT and amount = 21;
    res := res || format(E'Owner cuba padam baris gabungan: baris kekal %s (jangka 1)\n', n); if n <> 1 then gagal := gagal + 1; end if;

    -- ===== Refund SELEPAS tutup: baris Out berasingan, baris jualan tak berubah =====
    perform set_config('request.jwt.claims', json_build_object('sub', uAd, 'role', 'authenticated')::text, true);
    set local role authenticated;
    j := public.pos_refund_order(r3, o2, jsonb_build_array(jsonb_build_object('item_id', i2n, 'qty', 1)), 'Salah menu');
    reset role;
    txR := (j->>'transaction_id')::bigint;
    select count(*), coalesce(sum(amount), 0) into n, num from public.transactions where id = txR and type = 'Out' and category = 'Refund POS' and payment_method = 'QR';
    res := res || format(E'Refund selepas tutup: %s baris Out, RM %s (jangka 1, 8.00)\n', n, num); if n <> 1 or num <> 8 then gagal := gagal + 1; end if;
    select amount into num from public.transactions where id = txQ;
    res := res || format(E'Baris QR selepas refund: RM %s (jangka 23, tak berubah)\n', num); if num is distinct from 23 then gagal := gagal + 1; end if;

    -- ===== Batal order dalam baris gabungan =====
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin perform public.pos_void_order(o3, 'Cuba');
      res := res || E'Staff batal order dibayar: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Staff batal order dibayar: ditolak (betul)\n'; end;
    reset role;
    perform set_config('request.jwt.claims', json_build_object('sub', uM, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin perform public.pos_void_order(o3, 'Cuba');
      res := res || E'Manager batal order dibayar: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Manager batal order dibayar: ditolak (betul)\n'; end;
    reset role;
    perform set_config('request.jwt.claims', json_build_object('sub', uAd, 'role', 'authenticated')::text, true);
    set local role authenticated;
    perform public.pos_void_order(o3, 'Salah order');                                  -- Tunai 8: baris Tunai 21 -> 13
    reset role;
    select count(*), coalesce(max(amount), 0) into n, num from public.transactions where id = txT;
    res := res || format(E'Batal o3: baris Tunai masih ada %s, RM %s (jangka 1, 13.00; BUKAN dipadam)\n', n, num); if n <> 1 or num <> 13 then gagal := gagal + 1; end if;
    select count(*) into n from public.transaction_audit where transaction_id = txT and action = 'ubah'
      and (old_data->>'amount')::numeric = 21 and (new_data->>'amount')::numeric = 13;
    res := res || format(E'Pengurangan direkod dalam log audit (21 -> 13): %s (jangka 1)\n', n); if n <> 1 then gagal := gagal + 1; end if;
    select count(*) into n from public.pos_orders where id = o3 and status = 'batal' and transaction_id is null and void_transaction_id = txT;
    res := res || format(E'Order o3 batal, void_transaction_id = baris Tunai: %s (jangka 1)\n', n); if n <> 1 then gagal := gagal + 1; end if;
    select count(*) into n from public.pos_orders where id = o1 and transaction_id = txT;
    res := res || format(E'Order o1 masih menunjuk ke baris Tunai: %s (jangka 1)\n', n); if n <> 1 then gagal := gagal + 1; end if;

    perform set_config('request.jwt.claims', json_build_object('sub', uAd, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin perform public.pos_void_order(o1, 'Cuba');
      res := res || E'Batal order yang sudah ada refund: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Batal order yang sudah ada refund: ditolak (betul)\n'; end;
    perform public.pos_void_order(o7, 'Pelanggan tak jadi');                           -- QR 7: baris QR 23 -> 16
    reset role;
    select amount into num from public.transactions where id = txQ;
    res := res || format(E'Batal o7 (diskaun RM 1, bersih 7): baris QR RM %s (jangka 16)\n', num); if num is distinct from 16 then gagal := gagal + 1; end if;

    -- ===== Shift 2: dua tarikh (lepas tengah malam) + batal order terakhir =====
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    sh2 := public.pos_open_shift(out1, 50);
    insert into public.pos_orders (id, outlet_id) values (o8, out1);
    insert into public.pos_order_items (id, order_id, menu_item_id, qty) values (i8, o8, mNasi, 1);
    perform public.pos_pay_order(o8, 'Tunai', 8);                                       -- 8 tunai, hari ini
    insert into public.pos_orders (id, outlet_id) values (o9, out1);
    insert into public.pos_order_items (id, order_id, menu_item_id, qty) values (i9, o9, mTeh, 2);
    perform public.pos_pay_order(o9, 'Tunai', 5);                                       -- 5 tunai, dibayar semalam (disamar)
    reset role;
    update public.pos_orders set paid_at = paid_at - interval '1 day' where id = o9;
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    perform public.pos_close_shift(sh2, 63);
    reset role;
    select count(*) into n from public.transactions where business_id = bizA and category = 'Jualan POS' and reference_no = 'POS-' || left(sh2::text, 8);
    res := res || format(E'Shift 2 (dua tarikh): %s baris (jangka 2: hari ini 8 + semalam 5)\n', n); if n <> 2 then gagal := gagal + 1; end if;
    select count(*) into n from public.transactions where business_id = bizA and reference_no = 'POS-' || left(sh2::text, 8)
      and ((transaction_date = today and amount = 8) or (transaction_date = today - 1 and amount = 5));
    res := res || format(E'Satu baris setiap hari kalendar, jumlah betul: %s (jangka 2)\n', n); if n <> 2 then gagal := gagal + 1; end if;
    select count(*) into n from public.transactions where business_id = bizA and category = 'Jualan POS' and payment_method = 'Tunai' and reference_no = 'POS-' || left(sh::text, 8);
    res := res || format(E'Shift 1 dan shift 2 baris berasingan (baris Tunai shift 1 satu sahaja): %s (jangka 1)\n', n); if n <> 1 then gagal := gagal + 1; end if;

    perform set_config('request.jwt.claims', json_build_object('sub', uAd, 'role', 'authenticated')::text, true);
    set local role authenticated;
    perform public.pos_void_order(o8, 'Salah order');                                   -- order terakhir dalam barisnya: padam baris
    reset role;
    select count(*) into n from public.transactions where business_id = bizA and reference_no = 'POS-' || left(sh2::text, 8);
    res := res || format(E'Batal order terakhir dalam baris: shift 2 tinggal %s baris (jangka 1, baris semalam)\n', n); if n <> 1 then gagal := gagal + 1; end if;
    select count(*) into n from public.transaction_audit where business_id = bizA and action = 'padam' and (old_data->>'amount')::numeric = 8 and (old_data->>'reference_no') = 'POS-' || left(sh2::text, 8);
    res := res || format(E'Pemadaman baris direkod dalam log audit: %s (jangka 1)\n', n); if n <> 1 then gagal := gagal + 1; end if;

    -- ===== Jumlah akhir sepadan dengan order yang masih sah (jualan bersih) =====
    select coalesce(sum(amount), 0) into num from public.transactions where business_id = bizA and category = 'Jualan POS' and type = 'In';
    res := res || format(E'Jumlah Jualan POS akhir: RM %s (jangka 13 + 16 + 5 = 34: o1 bersih 13, o2 16, o9 5)\n', num); if num <> 34 then gagal := gagal + 1; end if;
    -- (o2 ada refund selepas tutup: refund itu baris Out berasingan, jadi order dibandingkan dengan jumlah penuh)
    select coalesce(sum(o.total), 0) into num from public.pos_orders o where o.business_id = bizA and o.status = 'dibayar' and o.transaction_id is not null
      and o.id <> o1;
    res := res || format(E'Jumlah order dibayar yang dipautkan (tanpa o1): RM %s (jangka 21 = o2 16 + o9 5)\n', num); if num <> 21 then gagal := gagal + 1; end if;

    -- ===== Pengasingan syarikat B =====
    perform set_config('request.jwt.claims', json_build_object('sub', uB, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin perform public.pos_void_order(o2, 'Cuba');
      res := res || E'Syarikat B batal order syarikat A: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Syarikat B batal order syarikat A: ditolak (betul)\n'; end;
    select count(*) into n from public.transactions where business_id = bizA;
    res := res || format(E'Syarikat B nampak transaksi syarikat A: %s (jangka 0)\n', n); if n <> 0 then gagal := gagal + 1; end if;
    reset role;
  end;
  raise exception E'HASIL UJIAN (% gagal)\n%', gagal, res;
end $$;
