-- Ujian Fasa 30: data POS masuk Rekod selepas shift ditutup (semua dibatalkan). Hasil keluar sebagai ralat "HASIL UJIAN".
-- Syarikat A: owner, admin outlet 1, admin outlet 2, manager outlet 1, staff outlet 1. Syarikat B: owner.
-- NOTA: ujian Fasa 23 dan 26 mengandaikan transaksi dicipta serta-merta semasa bayar/cash out/refund. Selepas Fasa 30
-- tingkah laku itu berubah (sengaja), jadi dua ujian lama itu akan gagal pada bahagian Rekod. Jangan jalankan semula.
do $$
declare res text := ''; gagal int := 0; n int; num numeric; j jsonb; tx bigint; d date;
  uO uuid := gen_random_uuid(); uAd uuid := gen_random_uuid(); uAd2 uuid := gen_random_uuid();
  uM uuid := gen_random_uuid(); uS uuid := gen_random_uuid(); uB uuid := gen_random_uuid();
  bizA uuid; bizB uuid; out1 uuid; out2 uuid; outB uuid; mTeh uuid; mNasi uuid;
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); o3 uuid := gen_random_uuid(); o4 uuid := gen_random_uuid();
  o5 uuid := gen_random_uuid(); o6 uuid := gen_random_uuid(); o7 uuid := gen_random_uuid();
  i1t uuid := gen_random_uuid(); i1n uuid := gen_random_uuid(); i2n uuid := gen_random_uuid(); i3 uuid := gen_random_uuid();
  i4 uuid := gen_random_uuid(); i5 uuid := gen_random_uuid(); i6 uuid := gen_random_uuid(); i7 uuid := gen_random_uuid();
  r1 uuid := gen_random_uuid(); r2 uuid := gen_random_uuid(); r3 uuid := gen_random_uuid();
  sh uuid; sh2 uuid; sh3 uuid;
begin
  begin
    insert into auth.users (id, email, aud, role) values
      (uO, 'uji-f30-owner@example.com', 'authenticated', 'authenticated'), (uAd, 'uji-f30-admin@example.com', 'authenticated', 'authenticated'),
      (uAd2, 'uji-f30-admin2@example.com', 'authenticated', 'authenticated'), (uM, 'uji-f30-mgr@example.com', 'authenticated', 'authenticated'),
      (uS, 'uji-f30-staff@example.com', 'authenticated', 'authenticated'), (uB, 'uji-f30-b@example.com', 'authenticated', 'authenticated');
    insert into public.businesses (name, plan, trial_ends_at) values ('UJI F30 A', 'business', null) returning id into bizA;
    insert into public.businesses (name, plan, trial_ends_at) values ('UJI F30 B', 'business', null) returning id into bizB;
    insert into public.outlets (business_id, name) values (bizA, 'UJI F30 A1') returning id into out1;
    insert into public.outlets (business_id, name) values (bizA, 'UJI F30 A2') returning id into out2;
    insert into public.outlets (business_id, name) values (bizB, 'UJI F30 B1') returning id into outB;
    insert into public.staff_profiles (user_id, business_id, outlet_id, role) values
      (uO, bizA, out1, 'owner'), (uAd, bizA, out1, 'admin'), (uAd2, bizA, out2, 'admin'),
      (uM, bizA, out1, 'manager'), (uS, bizA, out1, 'staff'), (uB, bizB, outB, 'owner');
    insert into public.payment_methods (business_id, name) values (bizA, 'Tunai'), (bizA, 'QR');
    insert into public.categories (business_id, key, name, type, counts_in_profit) values (bizA, 'OUTUJI30', 'Belanja UJI', 'Out', true);
    insert into public.menu_items (business_id, outlet_id, name, selling_price) values (bizA, out1, 'Teh', 2.5) returning id into mTeh;
    insert into public.menu_items (business_id, outlet_id, name, selling_price) values (bizA, out1, 'Nasi', 8) returning id into mNasi;

    -- ===== Staff: buka shift, jual, cash out/in =====
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    sh := public.pos_open_shift(out1, 100);
    insert into public.pos_orders (id, outlet_id) values (o1, out1);
    insert into public.pos_order_items (id, order_id, menu_item_id, qty) values (i1t, o1, mTeh, 3), (i1n, o1, mNasi, 1);
    perform public.pos_pay_order(o1, 'Tunai', 20);                         -- 7.5 + 8 = 15.5 tunai
    insert into public.pos_orders (id, outlet_id) values (o2, out1);
    insert into public.pos_order_items (id, order_id, menu_item_id, qty) values (i2n, o2, mNasi, 2);
    j := public.pos_pay_order(o2, 'QR');                                   -- 16 QR
    res := res || format(E'pos_pay_order pulang transaction_id: %s (jangka null)\n', coalesce(j->>'transaction_id', 'null'));
    if j->>'transaction_id' is not null then gagal := gagal + 1; end if;
    insert into public.pos_orders (id, outlet_id) values (o3, out1);
    insert into public.pos_order_items (id, order_id, menu_item_id, qty) values (i3, o3, mTeh, 1);   -- bil terbuka
    insert into public.pos_orders (id, outlet_id) values (o4, out1);
    insert into public.pos_order_items (id, order_id, menu_item_id, qty) values (i4, o4, mNasi, 1);
    perform public.pos_pay_order(o4, 'Tunai', 8);                          -- akan dibatal sebelum tutup
    insert into public.pos_orders (id, outlet_id) values (o5, out1);
    insert into public.pos_order_items (id, order_id, menu_item_id, qty) values (i5, o5, mTeh, 4);
    perform public.pos_pay_order(o5, 'QR');                                -- 10 QR, akan di-refund penuh
    perform public.pos_cash_move(sh, 'keluar', 5, 'Beli ais', 'Belanja UJI');
    perform public.pos_cash_move(sh, 'masuk', 20, 'Syiling');
    reset role;

    -- ===== Semasa shift terbuka: TIADA apa masuk Rekod =====
    select count(*) into n from public.transactions where business_id = bizA;
    res := res || format(E'Transaksi dalam Rekod semasa shift terbuka: %s (jangka 0)\n', n); if n <> 0 then gagal := gagal + 1; end if;
    select count(*) into n from public.pos_orders where business_id = bizA and status = 'dibayar' and transaction_id is null;
    res := res || format(E'Order dibayar tanpa transaksi: %s (jangka 3: o1, o2, o5 + o4 belum batal = 4)\n', n); if n <> 4 then gagal := gagal + 1; end if;
    select expected_cash into num from public.pos_shift_figures(sh);
    res := res || format(E'Jangkaan laci (belum batal/refund): %s (jangka 100 + 23.5 + 20 - 5 = 138.5)\n', num); if num <> 138.5 then gagal := gagal + 1; end if;

    -- ===== Batal & refund SEBELUM tutup (admin) =====
    perform set_config('request.jwt.claims', json_build_object('sub', uAd, 'role', 'authenticated')::text, true);
    set local role authenticated;
    perform public.pos_void_order(o4, 'Salah order');
    j := public.pos_refund_order(r1, o1, jsonb_build_array(jsonb_build_object('item_id', i1t, 'qty', 1)), 'Teh tumpah');
    res := res || format(E'Refund sebelum tutup: jumlah %s, transaction_id %s (jangka 2.50, null)\n', j->>'amount', coalesce(j->>'transaction_id', 'null'));
    if (j->>'amount')::numeric <> 2.5 or j->>'transaction_id' is not null then gagal := gagal + 1; end if;
    j := public.pos_refund_order(r2, o5, jsonb_build_array(jsonb_build_object('item_id', i5, 'qty', 4)), 'Pelanggan batal');
    reset role;
    select count(*) into n from public.transactions where business_id = bizA;
    res := res || format(E'Transaksi selepas batal + 2 refund (masih sebelum tutup): %s (jangka 0)\n', n); if n <> 0 then gagal := gagal + 1; end if;
    select count(*) into n from public.pos_refunds where business_id = bizA and transaction_id is null;
    res := res || format(E'Baris pos_refunds tanpa transaksi: %s (jangka 2)\n', n); if n <> 2 then gagal := gagal + 1; end if;
    select expected_cash, cash_refunds into num, j from (select expected_cash, cash_refunds from public.pos_shift_figures(sh)) q;
    res := res || format(E'Jangkaan laci selepas batal + refund tunai: %s, pulangan tunai %s (jangka 128, 10.5)\n', num, j);
    if num <> 128 or j::text::numeric <> 10.5 then gagal := gagal + 1; end if;

    -- ===== Fungsi dalaman tidak boleh dipanggil pengguna =====
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin perform public.pos_post_shift(sh);
      res := res || E'staff panggil pos_post_shift: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'staff panggil pos_post_shift: ditolak (betul)\n'; end;
    -- Ringkasan semasa terbuka: tanda deferred
    j := public.pos_shift_summary(sh);
    res := res || format(E'pos_shift_summary deferred: %s (jangka true)\n', j->>'deferred'); if j->>'deferred' <> 'true' then gagal := gagal + 1; end if;

    -- ===== Tutup shift biasa (staff, kiraan 128) =====
    j := public.pos_close_shift(sh, 128, 'tutup biasa');
    res := res || format(E'Tutup shift: beza %s (jangka 0), force_closed %s (jangka false)\n', j->>'difference', j->>'force_closed');
    if (j->>'difference')::numeric <> 0 or j->>'force_closed' <> 'false' then gagal := gagal + 1; end if;
    begin perform public.pos_close_shift(sh, 128);
      res := res || E'Tutup shift kali kedua: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Tutup shift kali kedua: ditolak (betul)\n'; end;
    reset role;

    -- ===== Selepas tutup: masuk Rekod =====
    select count(*), coalesce(sum(amount), 0) into n, num from public.transactions where business_id = bizA and category = 'Jualan POS' and type = 'In';
    res := res || format(E'Jualan POS dalam Rekod: %s baris, RM %s (jangka 2 baris: o1 bersih 13.00 + o2 16.00 = 29.00; o4 batal & o5 penuh refund tiada)\n', n, num);
    if n <> 2 or num <> 29 then gagal := gagal + 1; end if;
    -- Fasa 34: baris digabung ikut kaedah bayaran (bukan satu baris setiap order, tiada nota per order)
    select count(*) into n from public.transactions where business_id = bizA and category = 'Jualan POS' and amount = 13 and payment_method = 'Tunai';
    res := res || format(E'Baris Tunai RM 13 (o1 bersih lepas refund): %s (jangka 1)\n', n); if n <> 1 then gagal := gagal + 1; end if;
    select count(*) into n from public.transactions where business_id = bizA and category = 'Belanja UJI' and type = 'Out' and amount = 5 and payment_method = 'Tunai' and reference_no like 'SHIFT-%';
    res := res || format(E'Cash out masuk Rekod sebagai belanja tunai: %s (jangka 1)\n', n); if n <> 1 then gagal := gagal + 1; end if;
    select count(*) into n from public.transactions where business_id = bizA;
    res := res || format(E'Jumlah transaksi selepas tutup: %s (jangka 3, tiada refund Out)\n', n); if n <> 3 then gagal := gagal + 1; end if;
    select count(*) into n from public.transactions t join public.pos_orders o on o.transaction_id = t.id
      where o.business_id = bizA and t.created_by = uS and t.transaction_date = (now() at time zone 'Asia/Kuala_Lumpur')::date;
    res := res || format(E'Transaksi jualan dicipta atas nama juruwang & tarikh bayar: %s (jangka 2)\n', n); if n <> 2 then gagal := gagal + 1; end if;
    select count(*) into n from public.pos_orders where id in (o4, o5) and transaction_id is not null;
    res := res || format(E'Order batal / penuh refund ada transaksi: %s (jangka 0)\n', n); if n <> 0 then gagal := gagal + 1; end if;
    -- Panggil semula pos_post_shift (superuser): tiada ganda
    perform public.pos_post_shift(sh);
    select count(*) into n from public.transactions where business_id = bizA;
    res := res || format(E'Selepas pos_post_shift kali kedua: %s transaksi (jangka 3)\n', n); if n <> 3 then gagal := gagal + 1; end if;
    -- Jualan POS dilindungi di Rekod
    perform set_config('request.jwt.claims', json_build_object('sub', uAd, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin delete from public.transactions where id = (select transaction_id from public.pos_orders where id = o2);
      res := res || E'Padam jualan POS di Rekod: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Padam jualan POS di Rekod: ditolak (betul)\n'; end;

    -- ===== Refund SELEPAS tutup: transaksi Out serta-merta (macam dulu) =====
    j := public.pos_refund_order(r3, o2, jsonb_build_array(jsonb_build_object('item_id', i2n, 'qty', 1)), 'Salah menu');
    tx := (j->>'transaction_id')::bigint;
    reset role;
    select count(*), coalesce(sum(amount), 0) into n, num from public.transactions where id = tx and type = 'Out' and category = 'Refund POS' and payment_method = 'QR';
    res := res || format(E'Refund selepas tutup: %s baris Out, RM %s (jangka 1, 8.00)\n', n, num); if n <> 1 or num <> 8 then gagal := gagal + 1; end if;

    -- ===== Batal SELEPAS tutup: transaksi jualan dipadam (macam dulu) =====
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    sh2 := public.pos_open_shift(out1, 50);
    insert into public.pos_orders (id, outlet_id) values (o6, out1);
    insert into public.pos_order_items (id, order_id, menu_item_id, qty) values (i6, o6, mNasi, 1);
    perform public.pos_pay_order(o6, 'Tunai', 10);
    perform public.pos_close_shift(sh2, 58);
    reset role;
    select transaction_id into tx from public.pos_orders where id = o6;
    res := res || format(E'Shift 2 ditutup, order o6 masuk Rekod: transaction_id %s (jangka bukan null)\n', coalesce(tx::text, 'null')); if tx is null then gagal := gagal + 1; end if;
    perform set_config('request.jwt.claims', json_build_object('sub', uAd, 'role', 'authenticated')::text, true);
    set local role authenticated;
    perform public.pos_void_order(o6, 'Salah kira');
    reset role;
    select count(*) into n from public.transactions where id = tx;
    res := res || format(E'Batal selepas tutup memadam transaksi: %s baris (jangka 0)\n', n); if n <> 0 then gagal := gagal + 1; end if;

    -- ===== Tutup paksa =====
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    sh3 := public.pos_open_shift(out1, 30);
    insert into public.pos_orders (id, outlet_id) values (o7, out1);
    insert into public.pos_order_items (id, order_id, menu_item_id, qty) values (i7, o7, mNasi, 1);
    perform public.pos_pay_order(o7, 'QR');
    perform public.pos_cash_move(sh3, 'keluar', 3, 'Beli gula', 'Belanja UJI');
    reset role;
    select count(*) into n from public.transactions where business_id = bizA and reference_no = 'POS-' || left(o7::text, 8);
    res := res || format(E'Shift 3 terbuka, jualan o7 belum dalam Rekod: %s (jangka 0)\n', n); if n <> 0 then gagal := gagal + 1; end if;

    foreach j in array array['"staff"'::jsonb, '"manager"'::jsonb, '"admin2"'::jsonb, '"ownerB"'::jsonb] loop
      perform set_config('request.jwt.claims', json_build_object('sub',
        case j #>> '{}' when 'staff' then uS when 'manager' then uM when 'admin2' then uAd2 else uB end, 'role', 'authenticated')::text, true);
      set local role authenticated;
      begin perform public.pos_force_close_shift(sh3, 'lupa tutup');
        res := res || format(E'%s tutup paksa: DITERIMA (SALAH)\n', j #>> '{}'); gagal := gagal + 1;
      exception when others then res := res || format(E'%s tutup paksa: ditolak (betul) — %s\n', j #>> '{}', sqlerrm); end;
      reset role;
    end loop;

    perform set_config('request.jwt.claims', json_build_object('sub', uAd, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin perform public.pos_force_close_shift(sh3, '   ');
      res := res || E'Admin tutup paksa tanpa sebab: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Admin tutup paksa tanpa sebab: ditolak (betul)\n'; end;
    j := public.pos_force_close_shift(sh3, 'Staf lupa tutup semalam');
    res := res || format(E'Admin tutup paksa: force_closed %s, counted %s, expected %s (jangka true, null, 30 + 0 tunai... = 27)\n',
      j->>'force_closed', coalesce(j->>'counted_cash', 'null'), j->>'expected_cash');
    if j->>'force_closed' <> 'true' or j->>'counted_cash' is not null or (j->>'expected_cash')::numeric <> 27 then gagal := gagal + 1; end if;
    begin perform public.pos_force_close_shift(sh3, 'sekali lagi');
      res := res || E'Tutup paksa shift yang sudah ditutup: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Tutup paksa shift yang sudah ditutup: ditolak (betul)\n'; end;
    reset role;
    select count(*), coalesce(sum(amount), 0) into n, num from public.transactions where business_id = bizA and reference_no = 'POS-' || left(sh3::text, 8) and type = 'In';   -- Fasa 34: rujukan = shift
    res := res || format(E'Tutup paksa memasukkan jualan o7: %s baris RM %s (jangka 1, 8.00)\n', n, num); if n <> 1 or num <> 8 then gagal := gagal + 1; end if;
    select count(*) into n from public.transactions where business_id = bizA and type = 'Out' and amount = 3 and category = 'Belanja UJI';
    res := res || format(E'Tutup paksa memasukkan cash out: %s (jangka 1)\n', n); if n <> 1 then gagal := gagal + 1; end if;
    select count(*) into n from public.pos_shifts where id = sh3 and force_closed and counted_cash is null and difference is null and close_note like 'Ditutup paksa:%' and closed_by = uAd;
    res := res || format(E'Baris shift: ditutup paksa, tiada kiraan, sebab direkod, ditutup oleh admin: %s (jangka 1)\n', n); if n <> 1 then gagal := gagal + 1; end if;
    -- Shift baru boleh dibuka lepas tutup paksa
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    perform public.pos_open_shift(out1, 40);
    res := res || E'Buka shift baru selepas tutup paksa: OK\n';
    reset role;

    -- ===== Constraint: shift biasa masih wajib ada kiraan =====
    begin update public.pos_shifts set counted_cash = null, difference = null where id = sh;
      res := res || E'Shift tutup biasa tanpa kiraan (bukan tutup paksa): DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Shift tutup biasa tanpa kiraan (bukan tutup paksa): ditolak (betul)\n'; end;

    -- ===== Pengasingan syarikat B =====
    select count(*) into n from public.transactions where business_id = bizB;
    res := res || format(E'Syarikat B tiada transaksi: %s (jangka 0)\n', n); if n <> 0 then gagal := gagal + 1; end if;
  end;
  raise exception E'HASIL UJIAN (% gagal)\n%', gagal, res;
end $$;
