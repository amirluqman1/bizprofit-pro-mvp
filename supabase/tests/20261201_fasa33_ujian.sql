-- Ujian Fasa 33: bayar offline POS (pos_pay_order_offline + pos_offline_ready). Semua dibatalkan; hasil keluar sebagai ralat "HASIL UJIAN".
-- Syarikat A: owner, admin outlet 1, admin outlet 2, staff outlet 1. Syarikat B: owner.
-- Memerlukan Fasa 30 (Rekod selepas tutup shift) dan Fasa 32 (diskaun).
do $$
declare res text := ''; gagal int := 0; n int; num numeric; num2 numeric; j jsonb; s text; d date;
  uO uuid := gen_random_uuid(); uAd uuid := gen_random_uuid(); uAd2 uuid := gen_random_uuid(); uS uuid := gen_random_uuid(); uB uuid := gen_random_uuid();
  bizA uuid; bizB uuid; out1 uuid; out2 uuid; outB uuid; mTeh uuid; mNasi uuid; sh uuid;
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); o3 uuid := gen_random_uuid(); o4 uuid := gen_random_uuid(); o5 uuid := gen_random_uuid();
  o6 uuid := gen_random_uuid(); o6b uuid := gen_random_uuid(); o7 uuid := gen_random_uuid(); o8 uuid := gen_random_uuid(); o9 uuid := gen_random_uuid();
  oB uuid := gen_random_uuid(); t90 timestamptz; t47 timestamptz; t1 timestamptz; t2 timestamptz;
begin
  begin
    insert into auth.users (id, email, aud, role) values
      (uO, 'uji-f33-owner@example.com', 'authenticated', 'authenticated'), (uAd, 'uji-f33-admin@example.com', 'authenticated', 'authenticated'),
      (uAd2, 'uji-f33-admin2@example.com', 'authenticated', 'authenticated'), (uS, 'uji-f33-staff@example.com', 'authenticated', 'authenticated'),
      (uB, 'uji-f33-b@example.com', 'authenticated', 'authenticated');
    insert into public.businesses (name, plan, trial_ends_at) values ('UJI F33 A', 'business', null) returning id into bizA;
    insert into public.businesses (name, plan, trial_ends_at) values ('UJI F33 B', 'business', null) returning id into bizB;
    insert into public.outlets (business_id, name) values (bizA, 'UJI F33 A1') returning id into out1;
    insert into public.outlets (business_id, name) values (bizA, 'UJI F33 A2') returning id into out2;
    insert into public.outlets (business_id, name) values (bizB, 'UJI F33 B1') returning id into outB;
    insert into public.staff_profiles (user_id, business_id, outlet_id, role) values
      (uO, bizA, out1, 'owner'), (uAd, bizA, out1, 'admin'), (uAd2, bizA, out2, 'admin'), (uS, bizA, out1, 'staff'), (uB, bizB, outB, 'owner');
    insert into public.payment_methods (business_id, name) values (bizA, 'Tunai'), (bizA, 'QR'), (bizB, 'Tunai');
    insert into public.menu_items (business_id, outlet_id, name, selling_price) values (bizA, out1, 'Teh', 2.5) returning id into mTeh;
    insert into public.menu_items (business_id, outlet_id, name, selling_price) values (bizA, out1, 'Nasi', 8) returning id into mNasi;
    t90 := now() - interval '90 minutes'; t47 := now() - interval '47 hours';

    -- ===== Staf: buka shift, buat bil =====
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    sh := public.pos_open_shift(out1, 100);
    insert into public.pos_orders (id, outlet_id) values (o1, out1), (o2, out1), (o3, out1), (o4, out1), (o5, out1), (o6, out1), (o6b, out1), (o7, out1), (o8, out1), (o9, out1);
    insert into public.pos_order_items (order_id, menu_item_id, qty) values
      (o1, mTeh, 2), (o1, mNasi, 1),        -- RM 13
      (o2, mNasi, 1), (o3, mTeh, 2), (o4, mNasi, 1), (o5, mNasi, 1),
      (o6, mNasi, 1), (o6b, mNasi, 1), (o7, mNasi, 1), (o8, mTeh, 2), (o9, mNasi, 2);
    reset role;
    update public.pos_shifts set opened_at = now() - interval '5 hours' where id = sh;   -- shift dibuka 5 jam lalu (jualan offline berlaku selepas itu)
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;

    -- ===== Fungsi sedia / akses fungsi =====
    select public.pos_offline_ready()::text into s;
    res := res || format(E'pos_offline_ready() untuk staf: %s (jangka true)\n', s); if s is distinct from 'true' then gagal := gagal + 1; end if;
    reset role;
    res := res || format(E'anon boleh jalankan pos_pay_order_offline: %s (jangka false)\n', has_function_privilege('anon', 'public.pos_pay_order_offline(uuid, text, numeric, text, numeric, text, timestamptz, numeric)', 'execute'));
    if has_function_privilege('anon', 'public.pos_pay_order_offline(uuid, text, numeric, text, numeric, text, timestamptz, numeric)', 'execute') then gagal := gagal + 1; end if;
    res := res || format(E'anon boleh jalankan pos_offline_ready: %s (jangka false)\n', has_function_privilege('anon', 'public.pos_offline_ready()', 'execute'));
    if has_function_privilege('anon', 'public.pos_offline_ready()', 'execute') then gagal := gagal + 1; end if;

    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;

    -- ===== Bayar offline berjaya: masa bayar sebenar, jumlah sama =====
    j := public.pos_pay_order_offline(o1, 'QR', null, null, null, null, t90, 13);
    select (status = 'dibayar' and paid_at = t90 and shift_id = sh and total = 13)::text into s from public.pos_orders where id = o1;
    res := res || format(E'Bayar offline RM13 pada masa 90 minit lalu: sah=%s (jangka true), jumlah dipulang %s\n', s, j ->> 'total'); if s is distinct from 'true' then gagal := gagal + 1; end if;

    -- ===== Jumlah tak sama: seluruh bayaran dibatalkan, bil kekal terbuka =====
    begin perform public.pos_pay_order_offline(o2, 'QR', null, null, null, null, t90, 9);
      res := res || E'Jumlah resit RM9 untuk bil RM8: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || format(E'Jumlah resit RM9 untuk bil RM8: ditolak (betul) — %s\n', sqlerrm); end;
    select (status = 'terbuka' and paid_at is null and shift_id is null)::text into s from public.pos_orders where id = o2;
    res := res || format(E'Selepas ditolak, bil masih terbuka tanpa masa bayar: %s (jangka true)\n', s); if s is distinct from 'true' then gagal := gagal + 1; end if;
    begin perform public.pos_pay_order_offline(o2, 'QR', null, null, null, null, t90, null);
      res := res || E'Tanpa jumlah resit: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Tanpa jumlah resit: ditolak (betul)\n'; end;
    begin perform public.pos_pay_order_offline(o2, 'QR', null, null, null, null, t90, 0);
      res := res || E'Jumlah resit RM0: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Jumlah resit RM0: ditolak (betul)\n'; end;

    -- ===== Masa bayar tak sah =====
    begin perform public.pos_pay_order_offline(o3, 'QR', null, null, null, null, now() + interval '10 minutes', 5);
      res := res || E'Masa bayar 10 minit di masa depan: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Masa bayar 10 minit di masa depan: ditolak (betul)\n'; end;
    begin perform public.pos_pay_order_offline(o3, 'QR', null, null, null, null, null, 5);
      res := res || E'Tanpa masa bayar: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Tanpa masa bayar: ditolak (betul)\n'; end;
    reset role;
    update public.pos_shifts set opened_at = now() - interval '30 minutes' where id = sh;   -- shift baru dibuka 30 minit lalu
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin perform public.pos_pay_order_offline(o5, 'QR', null, null, null, null, now() - interval '2 hours', 8);
      res := res || E'Masa bayar sebelum shift dibuka: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || format(E'Masa bayar sebelum shift dibuka: ditolak (betul) — %s\n', sqlerrm); end;
    select status into s from public.pos_orders where id = o5;
    res := res || format(E'Selepas ditolak (sebelum shift), bil o5: %s (jangka terbuka)\n', s); if s is distinct from 'terbuka' then gagal := gagal + 1; end if;
    reset role;
    update public.pos_shifts set opened_at = now() - interval '5 days' where id = sh;   -- shift dibuka lama (simulasi jualan semalam)
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin perform public.pos_pay_order_offline(o5, 'QR', null, null, null, null, now() - interval '49 hours', 8);
      res := res || E'Masa bayar 49 jam lalu: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Masa bayar 49 jam lalu: ditolak (betul)\n'; end;
    perform public.pos_pay_order_offline(o4, 'QR', null, null, null, null, t47, 8);
    reset role;   -- staf tak boleh baca bil yang dibayar sebelum hari ini (polisi Fasa 29): semak sebagai pemilik jadual
    select (paid_at = t47)::text into s from public.pos_orders where id = o4;
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    res := res || format(E'Masa bayar 47 jam lalu (shift dibuka 5 hari lalu): diterima, masa tepat=%s (jangka true)\n', s); if s is distinct from 'true' then gagal := gagal + 1; end if;
    perform public.pos_pay_order_offline(o3, 'QR', null, null, null, null, now() + interval '2 minutes', 5);
    res := res || E'Masa bayar 2 minit di masa depan (had 5 minit): diterima\n';

    -- ===== Diskaun offline =====
    j := public.pos_pay_order_offline(o6, 'Tunai', 10, 'rm', 2, 'Kupon', t90, 6);
    select (discount_amount = 2 and total = 6 and subtotal = 8)::text into s from public.pos_orders where id = o6;
    res := res || format(E'Diskaun RM2 bil RM8, jumlah resit RM6: sah=%s (jangka true), baki %s (jangka 4)\n', s, j ->> 'change'); if s is distinct from 'true' or (j ->> 'change')::numeric <> 4 then gagal := gagal + 1; end if;
    begin perform public.pos_pay_order_offline(o6b, 'Tunai', 10, 'rm', 2, 'Kupon', t90, 8);
      res := res || E'Diskaun tapi resit tablet RM8 (tiada diskaun): DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Diskaun tapi resit tablet RM8 (tiada diskaun): ditolak (betul)\n'; end;

    -- ===== Semakan pos_pay_order masih berkuat kuasa =====
    begin perform public.pos_pay_order_offline(o7, 'Tunai', 5, null, null, null, t90, 8);
      res := res || E'Tunai RM5 untuk bil RM8: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Tunai RM5 untuk bil RM8: ditolak (betul)\n'; end;
    begin perform public.pos_pay_order_offline(o7, 'Kad Pelik', null, null, null, null, t90, 8);
      res := res || E'Kaedah bayaran tak wujud: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Kaedah bayaran tak wujud: ditolak (betul)\n'; end;

    -- ===== Dihantar dua kali: masa bayar pertama kekal =====
    t1 := now() - interval '3 hours'; t2 := now() - interval '10 minutes';
    perform public.pos_pay_order_offline(o8, 'QR', null, null, null, null, t1, 5);
    j := public.pos_pay_order_offline(o8, 'QR', null, null, null, null, t2, 5);
    select (paid_at = t1)::text into s from public.pos_orders where id = o8;
    res := res || format(E'Dihantar dua kali: already_paid=%s (jangka true), masa bayar kekal masa pertama=%s (jangka true)\n', j ->> 'already_paid', s);
    if s is distinct from 'true' or (j ->> 'already_paid') is distinct from 'true' then gagal := gagal + 1; end if;
    reset role;

    -- ===== Akses: outlet lain, syarikat lain, anon =====
    perform set_config('request.jwt.claims', json_build_object('sub', uAd2, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin perform public.pos_pay_order_offline(o9, 'QR', null, null, null, null, t90, 16);
      res := res || E'Admin outlet 2 bayar bil outlet 1: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Admin outlet 2 bayar bil outlet 1: ditolak (betul)\n'; end;
    reset role;
    perform set_config('request.jwt.claims', json_build_object('sub', uB, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin perform public.pos_pay_order_offline(o9, 'Tunai', 100, null, null, null, t90, 16);
      res := res || E'Owner syarikat B bayar bil syarikat A: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Owner syarikat B bayar bil syarikat A: ditolak (betul)\n'; end;
    reset role;
    set local role anon;
    begin perform public.pos_pay_order_offline(o9, 'QR', null, null, null, null, t90, 16);
      res := res || E'anon bayar offline: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'anon bayar offline: ditolak (betul)\n'; end;
    reset role;
    select status into s from public.pos_orders where id = o9;
    res := res || format(E'Selepas semua cubaan tak sah, bil o9: %s (jangka terbuka)\n', s); if s is distinct from 'terbuka' then gagal := gagal + 1; end if;

    -- ===== Tutup shift: Rekod guna tarikh bayar sebenar (waktu Malaysia) =====
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    perform public.pos_pay_order(o9, 'QR');   -- bil o9 dibayar dalam talian seperti biasa (paid_at = sekarang)
    perform public.pos_close_shift(sh, 150);
    reset role;
    d := (t47 at time zone 'Asia/Kuala_Lumpur')::date;
    select count(*) into n from public.transactions where business_id = bizA and category = 'Jualan POS' and transaction_date = d and amount = 8;
    res := res || format(E'Rekod: jualan RM8 dibayar 47 jam lalu masuk tarikh %s: %s transaksi (jangka 1)\n', d, n); if n <> 1 then gagal := gagal + 1; end if;
    d := (t90 at time zone 'Asia/Kuala_Lumpur')::date;
    -- Fasa 34: baris digabung ikut hari + kaedah, jadi bandingkan jumlah Rekod dengan jumlah order dibayar pada tarikh itu
    select coalesce(sum(amount), 0) into num from public.transactions where business_id = bizA and category = 'Jualan POS' and transaction_date = d;
    select coalesce(sum(total), 0) into num2 from public.pos_orders where shift_id = sh and status = 'dibayar' and (paid_at at time zone 'Asia/Kuala_Lumpur')::date = d;
    res := res || format(E'Rekod: jumlah jualan tarikh %s = jumlah order dibayar tarikh itu: RM %s lawan RM %s (jangka sama, > 13)\n', d, num, num2);
    if num <> num2 or num < 13 then gagal := gagal + 1; end if;
    select count(*) into n from public.pos_orders where business_id = bizA and status = 'dibayar' and shift_id = sh;
    res := res || format(E'Semua jualan masuk shift yang sama: %s bil dibayar (jangka 6: o1, o3, o4, o6, o8 offline + o9 dalam talian)\n', n); if n <> 6 then gagal := gagal + 1; end if;

    raise exception 'UNDO_UJIAN';
  exception when raise_exception then if sqlerrm <> 'UNDO_UJIAN' then raise; end if; end;
  raise exception E'\n===== HASIL UJIAN FASA 33 (semua dibatalkan) =====\n%\nGAGAL: % ujian', res, gagal;
end $$;
