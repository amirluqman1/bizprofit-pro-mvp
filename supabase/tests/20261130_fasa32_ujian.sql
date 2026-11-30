-- Ujian Fasa 32: diskaun POS ikut bil (semua dibatalkan). Hasil keluar sebagai ralat "HASIL UJIAN".
-- Syarikat A: owner, admin outlet 1, manager outlet 1, staff outlet 1. Syarikat B: owner.
-- Memerlukan Fasa 30 (Rekod selepas tutup shift) dan Fasa 26 (refund).
do $$
declare res text := ''; gagal int := 0; n int; num numeric; j jsonb; s text; tx bigint; e jsonb; v_sum numeric;
  uO uuid := gen_random_uuid(); uAd uuid := gen_random_uuid(); uM uuid := gen_random_uuid();
  uS uuid := gen_random_uuid(); uB uuid := gen_random_uuid();
  bizA uuid; bizB uuid; out1 uuid; outB uuid; mTeh uuid; mNasi uuid; sh uuid; sh2 uuid;
  oA uuid := gen_random_uuid(); oB uuid := gen_random_uuid(); oC uuid := gen_random_uuid();
  oD uuid := gen_random_uuid(); oE uuid := gen_random_uuid(); oF uuid := gen_random_uuid();
  iAt uuid := gen_random_uuid(); iAn uuid := gen_random_uuid(); iB uuid := gen_random_uuid(); iC uuid := gen_random_uuid();
  iDt uuid := gen_random_uuid(); iDn uuid := gen_random_uuid(); iE uuid := gen_random_uuid(); iG uuid := gen_random_uuid();
  rE uuid := gen_random_uuid(); rC1 uuid := gen_random_uuid(); rC2 uuid := gen_random_uuid(); rC3 uuid := gen_random_uuid();
  rD1 uuid := gen_random_uuid(); rD2 uuid := gen_random_uuid(); rD3 uuid := gen_random_uuid(); rOver uuid := gen_random_uuid();
  rA1 uuid := gen_random_uuid(); rA2 uuid := gen_random_uuid(); rStaff uuid := gen_random_uuid();
begin
  begin
    insert into auth.users (id, email, aud, role) values
      (uO, 'uji-f32-owner@example.com', 'authenticated', 'authenticated'), (uAd, 'uji-f32-admin@example.com', 'authenticated', 'authenticated'),
      (uM, 'uji-f32-mgr@example.com', 'authenticated', 'authenticated'), (uS, 'uji-f32-staff@example.com', 'authenticated', 'authenticated'),
      (uB, 'uji-f32-b@example.com', 'authenticated', 'authenticated');
    insert into public.businesses (name, plan, trial_ends_at) values ('UJI F32 A', 'business', null) returning id into bizA;
    insert into public.businesses (name, plan, trial_ends_at) values ('UJI F32 B', 'business', null) returning id into bizB;
    insert into public.outlets (business_id, name) values (bizA, 'UJI F32 A1') returning id into out1;
    insert into public.outlets (business_id, name) values (bizB, 'UJI F32 B1') returning id into outB;
    insert into public.staff_profiles (user_id, business_id, outlet_id, role) values
      (uO, bizA, out1, 'owner'), (uAd, bizA, out1, 'admin'), (uM, bizA, out1, 'manager'), (uS, bizA, out1, 'staff'), (uB, bizB, outB, 'owner');
    insert into public.payment_methods (business_id, name) values (bizA, 'Tunai'), (bizA, 'QR'), (bizB, 'Tunai');
    insert into public.menu_items (business_id, outlet_id, name, selling_price) values (bizA, out1, 'Teh', 2.5) returning id into mTeh;
    insert into public.menu_items (business_id, outlet_id, name, selling_price) values (bizA, out1, 'Nasi', 8) returning id into mNasi;

    -- ===== Staf: buka shift, buat order =====
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    sh := public.pos_open_shift(out1, 100);
    insert into public.pos_orders (id, outlet_id) values (oA, out1), (oB, out1), (oC, out1), (oD, out1), (oE, out1), (oF, out1);
    insert into public.pos_order_items (id, order_id, menu_item_id, qty) values
      (iAt, oA, mTeh, 3), (iAn, oA, mNasi, 1), (iB, oB, mNasi, 2), (iC, oC, mTeh, 3),
      (iDt, oD, mTeh, 4), (iDn, oD, mNasi, 1), (iE, oE, mTeh, 2), (iG, oF, mNasi, 1);

    -- ===== Semua tolakan pada bil oB (RM 16): tiada satu pun boleh mengubah bil =====
    foreach e in array array[
      '{"t":"rm","v":2,"r":null,"n":"tiada sebab"}'::jsonb, '{"t":"rm","v":2,"r":"   ","n":"sebab kosong"}'::jsonb,
      '{"t":"rm","v":0,"r":"x","n":"RM 0"}'::jsonb, '{"t":"rm","v":-1,"r":"x","n":"negatif"}'::jsonb,
      '{"t":"abc","v":2,"r":"x","n":"jenis tak sah"}'::jsonb, '{"t":"peratus","v":101,"r":"x","n":"101%"}'::jsonb,
      '{"t":"peratus","v":100,"r":"x","n":"100% (percuma)"}'::jsonb, '{"t":"rm","v":16,"r":"x","n":"RM sama dengan bil"}'::jsonb,
      '{"t":"rm","v":20,"r":"x","n":"RM lebih dari bil"}'::jsonb, '{"t":"peratus","v":0.001,"r":"x","n":"0.001% (bundar 0)"}'::jsonb,
      '{"t":"peratus","v":0.01,"r":"x","n":"0.01% (terlalu kecil)"}'::jsonb, '{"t":null,"v":2,"r":"x","n":"jenis kosong"}'::jsonb,
      '{"t":"rm","v":null,"r":"x","n":"nilai kosong"}'::jsonb
    ] loop
      begin perform public.pos_pay_order(oB, 'Tunai', 100, e->>'t', (e->>'v')::numeric, e->>'r');
        res := res || format(E'Diskaun %s: DITERIMA (SALAH)\n', e->>'n'); gagal := gagal + 1;
      exception when others then res := res || format(E'Diskaun %s: ditolak (betul) — %s\n', e->>'n', sqlerrm); end;
    end loop;
    begin perform public.pos_pay_order(oB, 'Tunai', 100, 'rm', 2, repeat('x', 101));
      res := res || E'Sebab diskaun 101 aksara: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Sebab diskaun 101 aksara: ditolak (betul)\n'; end;
    begin perform public.pos_pay_order(oB, 'Tunai', 13, 'rm', 2, 'Kupon');
      res := res || E'Tunai RM 13 untuk bil RM 14 (lepas diskaun): DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Tunai RM 13 untuk bil RM 14 (lepas diskaun): ditolak (betul)\n'; end;
    select count(*) into n from public.pos_orders where id = oB and status = 'terbuka' and discount_amount = 0 and subtotal is null;
    res := res || format(E'Selepas semua tolakan bil oB masih terbuka & tanpa diskaun: %s (jangka 1)\n', n); if n <> 1 then gagal := gagal + 1; end if;

    -- ===== Bayar dengan diskaun =====
    j := public.pos_pay_order(oA, 'Tunai', 20, 'peratus', 10, 'Pelanggan tetap');
    res := res || format(E'oA 10%%: subtotal %s, diskaun %s, jumlah %s, baki %s (jangka 15.50, 1.55, 13.95, 6.05)\n', j->>'subtotal', j->>'discount', j->>'total', j->>'change');
    if (j->>'subtotal')::numeric <> 15.5 or (j->>'discount')::numeric <> 1.55 or (j->>'total')::numeric <> 13.95 or (j->>'change')::numeric <> 6.05 then gagal := gagal + 1; end if;
    j := public.pos_pay_order(oB, 'Tunai', 20, 'rm', 2, 'Kupon');
    res := res || format(E'oB RM2: jumlah %s, baki %s (jangka 14.00, 6.00)\n', j->>'total', j->>'change');
    if (j->>'total')::numeric <> 14 or (j->>'change')::numeric <> 6 then gagal := gagal + 1; end if;
    j := public.pos_pay_order(oC, 'QR', null, 'rm', 1, 'Promosi');                      -- 7.5 - 1 = 6.5
    j := public.pos_pay_order(oD, 'QR', null, 'peratus', 10, 'Staf');                   -- 18 - 1.8 = 16.2
    res := res || format(E'oD 10%%: jumlah %s (jangka 16.20)\n', j->>'total'); if (j->>'total')::numeric <> 16.2 then gagal := gagal + 1; end if;
    j := public.pos_pay_order(oE, 'Tunai', 5);                                          -- panggilan lama, tiada diskaun
    res := res || format(E'oE tanpa diskaun (3 parameter lama): jumlah %s, diskaun %s (jangka 5.00, 0)\n', j->>'total', j->>'discount');
    if (j->>'total')::numeric <> 5 or (j->>'discount')::numeric <> 0 then gagal := gagal + 1; end if;
    j := public.pos_pay_order(oF, 'Tunai', 7, 'rm', 1, 'Salah harga');                  -- 8 - 1 = 7, akan dibatal
    -- bayar kali kedua: data sedia ada, parameter diskaun diabaikan
    j := public.pos_pay_order(oA, 'Tunai', 20, 'rm', 5, 'Cuba tukar');
    res := res || format(E'Bayar oA kali kedua: already_paid %s, jumlah %s (jangka true, 13.95)\n', j->>'already_paid', j->>'total');
    if j->>'already_paid' <> 'true' or (j->>'total')::numeric <> 13.95 then gagal := gagal + 1; end if;
    reset role;

    select count(*) into n from public.pos_orders where id = oA and discount_type = 'peratus' and discount_value = 10 and discount_amount = 1.55
      and discount_reason = 'Pelanggan tetap' and discount_by = uS and subtotal = 15.5 and total = 13.95;
    res := res || format(E'Baris oA: jenis, nilai, jumlah, sebab, siapa (staf) direkod: %s (jangka 1)\n', n); if n <> 1 then gagal := gagal + 1; end if;
    select count(*) into n from public.pos_orders where id = oE and discount_type is null and discount_by is null and discount_reason is null and discount_amount = 0 and subtotal = 5 and total = 5;
    res := res || format(E'Baris oE (tanpa diskaun): lajur diskaun kosong: %s (jangka 1)\n', n); if n <> 1 then gagal := gagal + 1; end if;

    -- ===== Kawalan akses =====
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin update public.pos_orders set discount_amount = 0, total = 1 where id = oA;
      res := res || E'Staf ubah lajur diskaun/jumlah terus: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Staf ubah lajur diskaun/jumlah terus: ditolak (betul)\n'; end;
    begin update public.pos_orders set discount_reason = 'ubah' where id = oA;
      res := res || E'Staf ubah sebab diskaun terus: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Staf ubah sebab diskaun terus: ditolak (betul)\n'; end;
    begin insert into public.pos_orders (id, outlet_id, discount_amount) values (gen_random_uuid(), out1, 5);
      res := res || E'Staf cipta order dengan diskaun terus: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Staf cipta order dengan diskaun terus: ditolak (betul)\n'; end;
    begin perform public.pos_refund_order(rStaff, oA, jsonb_build_array(jsonb_build_object('item_id', iAt, 'qty', 1)), 'cuba');
      res := res || E'Staf buat refund: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Staf buat refund: ditolak (betul)\n'; end;
    reset role;
    set local role anon;
    begin perform public.pos_pay_order(oA, 'Tunai', 20, 'rm', 1, 'anon');
      res := res || E'anon panggil pos_pay_order: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'anon panggil pos_pay_order: ditolak (betul)\n'; end;
    reset role;

    -- ===== Jangkaan laci guna jumlah SELEPAS diskaun =====
    select expected_cash into num from public.pos_shift_figures(sh);
    res := res || format(E'Jangkaan laci: %s (jangka 100 + 13.95 + 14 + 5 + 7 = 139.95)\n', num); if num <> 139.95 then gagal := gagal + 1; end if;
    select sales_total into num from public.pos_shift_figures(sh);
    res := res || format(E'Jumlah jualan shift: %s (jangka 13.95 + 14 + 6.5 + 16.2 + 5 + 7 = 62.65)\n', num); if num <> 62.65 then gagal := gagal + 1; end if;

    -- ===== Refund order berdiskaun (admin) =====
    perform set_config('request.jwt.claims', json_build_object('sub', uAd, 'role', 'authenticated')::text, true);
    set local role authenticated;
    -- oE tanpa diskaun: jalan lama, harga penuh
    j := public.pos_refund_order(rE, oE, jsonb_build_array(jsonb_build_object('item_id', iE, 'qty', 1)), 'Tumpah');
    res := res || format(E'Refund oE (tiada diskaun) 1 Teh: %s (jangka 2.50)\n', j->>'amount'); if (j->>'amount')::numeric <> 2.5 then gagal := gagal + 1; end if;
    -- oF dibatal (tunai RM 7 dikembalikan penuh, bukan RM 8)
    perform public.pos_void_order(oF, 'Salah harga');
    -- oD: 10%, tiga refund, jumlah mesti tepat RM 16.20
    j := public.pos_refund_order(rD1, oD, jsonb_build_array(jsonb_build_object('item_id', iDt, 'qty', 1)), 'a');
    res := res || format(E'oD refund 1 Teh (RM 2.50 harga penuh): %s (jangka 2.25)\n', j->>'amount'); if (j->>'amount')::numeric <> 2.25 then gagal := gagal + 1; end if;
    j := public.pos_refund_order(rD2, oD, jsonb_build_array(jsonb_build_object('item_id', iDt, 'qty', 3)), 'b');
    res := res || format(E'oD refund 3 Teh: %s (jangka 6.75)\n', j->>'amount'); if (j->>'amount')::numeric <> 6.75 then gagal := gagal + 1; end if;
    j := public.pos_refund_order(rD3, oD, jsonb_build_array(jsonb_build_object('item_id', iDn, 'qty', 1)), 'c');
    res := res || format(E'oD refund Nasi (terakhir): %s (jangka 7.20)\n', j->>'amount'); if (j->>'amount')::numeric <> 7.2 then gagal := gagal + 1; end if;
    begin perform public.pos_refund_order(rOver, oD, jsonb_build_array(jsonb_build_object('item_id', iDn, 'qty', 1)), 'lebih');
      res := res || E'oD refund selepas semua dipulangkan: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'oD refund selepas semua dipulangkan: ditolak (betul)\n'; end;
    -- oC: RM 6.50 bagi 3 Teh; pembundaran 2.17 + 2.17 + 2.16
    j := public.pos_refund_order(rC1, oC, jsonb_build_array(jsonb_build_object('item_id', iC, 'qty', 1)), 'a');
    res := res || format(E'oC refund 1: %s (jangka 2.17)\n', j->>'amount'); if (j->>'amount')::numeric <> 2.17 then gagal := gagal + 1; end if;
    j := public.pos_refund_order(rC2, oC, jsonb_build_array(jsonb_build_object('item_id', iC, 'qty', 1)), 'b');
    res := res || format(E'oC refund 2: %s (jangka 2.17)\n', j->>'amount'); if (j->>'amount')::numeric <> 2.17 then gagal := gagal + 1; end if;
    j := public.pos_refund_order(rC3, oC, jsonb_build_array(jsonb_build_object('item_id', iC, 'qty', 1)), 'c');
    res := res || format(E'oC refund 3 (terakhir, tutup baki): %s (jangka 2.16)\n', j->>'amount'); if (j->>'amount')::numeric <> 2.16 then gagal := gagal + 1; end if;
    reset role;

    select coalesce(sum(amount), 0) into v_sum from public.pos_refunds where order_id = oD;
    res := res || format(E'Jumlah refund oD = jumlah dibayar: %s (jangka 16.20)\n', v_sum); if v_sum <> 16.2 then gagal := gagal + 1; end if;
    select coalesce(sum(amount), 0) into v_sum from public.pos_refunds where order_id = oC;
    res := res || format(E'Jumlah refund oC = jumlah dibayar: %s (jangka 6.50)\n', v_sum); if v_sum <> 6.5 then gagal := gagal + 1; end if;
    select coalesce(sum(ri.amount), 0) into v_sum from public.pos_refund_items ri join public.pos_refunds r on r.id = ri.refund_id where r.order_id in (oC, oD);
    res := res || format(E'Jumlah amount baris item refund oC + oD: %s (jangka 22.70)\n', v_sum); if v_sum <> 22.7 then gagal := gagal + 1; end if;

    -- laci: tunai 139.95 - tunai refund oE 2.50 - bil oF dibatal 7 = 130.45 (refund QR tak sentuh laci)
    select expected_cash, cash_refunds into num, v_sum from (select expected_cash, cash_refunds from public.pos_shift_figures(sh)) q;
    res := res || format(E'Jangkaan laci selepas refund & batal: %s, pulangan tunai %s (jangka 130.45, 9.50)\n', num, v_sum);
    if num <> 130.45 or v_sum <> 9.5 then gagal := gagal + 1; end if;

    -- ===== Tutup shift: Rekod dapat jumlah bersih + nota diskaun =====
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    j := public.pos_close_shift(sh, 130.45);
    res := res || format(E'Tutup shift: beza %s (jangka 0)\n', j->>'difference'); if (j->>'difference')::numeric <> 0 then gagal := gagal + 1; end if;
    reset role;
    select count(*), coalesce(sum(amount), 0) into n, num from public.transactions where business_id = bizA and category = 'Jualan POS';
    res := res || format(E'Jualan POS dalam Rekod: %s baris, RM %s (jangka 3 baris: oA 13.95 + oB 14.00 + oE 2.50 = 30.45; oC, oD penuh refund & oF batal tiada)\n', n, num);
    if n <> 3 or num <> 30.45 then gagal := gagal + 1; end if;
    select count(*) into n from public.transactions where business_id = bizA and amount = 13.95 and description like '%Diskaun RM 1.55%';
    res := res || format(E'oA dalam Rekod RM 13.95 dengan nota "Diskaun RM 1.55": %s (jangka 1)\n', n); if n <> 1 then gagal := gagal + 1; end if;
    select count(*) into n from public.transactions where business_id = bizA and amount = 14 and description like '%Diskaun RM 2.00%';
    res := res || format(E'oB dalam Rekod RM 14.00 dengan nota "Diskaun RM 2.00": %s (jangka 1)\n', n); if n <> 1 then gagal := gagal + 1; end if;
    select count(*) into n from public.transactions where business_id = bizA and amount = 2.5 and description like '%lepas refund RM 2.50%' and description not like '%Diskaun%';
    res := res || format(E'oE dalam Rekod RM 2.50 tanpa nota diskaun: %s (jangka 1)\n', n); if n <> 1 then gagal := gagal + 1; end if;

    -- ===== Refund SELEPAS tutup (shift baru dibuka): transaksi Out ikut kadar diskaun =====
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    sh2 := public.pos_open_shift(out1, 50);
    reset role;
    perform set_config('request.jwt.claims', json_build_object('sub', uAd, 'role', 'authenticated')::text, true);
    set local role authenticated;
    j := public.pos_refund_order(rA1, oA, jsonb_build_array(jsonb_build_object('item_id', iAt, 'qty', 1)), 'Teh tumpah');
    tx := (j->>'transaction_id')::bigint;
    reset role;
    select count(*), coalesce(sum(amount), 0) into n, num from public.transactions where id = tx and type = 'Out' and category = 'Refund POS' and payment_method = 'Tunai';
    res := res || format(E'Refund oA selepas tutup (1 Teh RM 2.50 x 13.95/15.50): %s baris Out, RM %s (jangka 1, 2.25)\n', n, num); if n <> 1 or num <> 2.25 then gagal := gagal + 1; end if;
    perform set_config('request.jwt.claims', json_build_object('sub', uAd, 'role', 'authenticated')::text, true);
    set local role authenticated;
    j := public.pos_refund_order(rA2, oA, jsonb_build_array(jsonb_build_object('item_id', iAt, 'qty', 2), jsonb_build_object('item_id', iAn, 'qty', 1)), 'Selebihnya');
    reset role;
    res := res || format(E'Refund oA baki (terakhir): %s (jangka 11.70)\n', j->>'amount'); if (j->>'amount')::numeric <> 11.7 then gagal := gagal + 1; end if;
    select coalesce(sum(amount), 0) into v_sum from public.pos_refunds where order_id = oA;
    res := res || format(E'Jumlah refund oA = jumlah dibayar: %s (jangka 13.95)\n', v_sum); if v_sum <> 13.95 then gagal := gagal + 1; end if;

    -- ===== Pengasingan syarikat B =====
    perform set_config('request.jwt.claims', json_build_object('sub', uB, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.pos_orders;
    res := res || format(E'Owner B nampak order syarikat A: %s (jangka 0)\n', n); if n <> 0 then gagal := gagal + 1; end if;
    begin perform public.pos_pay_order(oA, 'Tunai', 20, 'rm', 1, 'cuba');
      res := res || E'Owner B bayar order syarikat A: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Owner B bayar order syarikat A: ditolak (betul)\n'; end;
    begin perform public.pos_refund_order(gen_random_uuid(), oA, jsonb_build_array(jsonb_build_object('item_id', iAt, 'qty', 1)), 'cuba');
      res := res || E'Owner B refund order syarikat A: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Owner B refund order syarikat A: ditolak (betul)\n'; end;
    reset role;

    -- ===== Kekangan pangkalan data (walau oleh pemilik jadual) =====
    begin update public.pos_orders set discount_amount = 1 where id = oE;
      res := res || E'Diskaun tanpa jenis/sebab/siapa: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Diskaun tanpa jenis/sebab/siapa: ditolak (betul)\n'; end;
    begin update public.pos_orders set total = total + 1 where id = oA;
      res := res || E'Jumlah tak sama subtotal - diskaun: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Jumlah tak sama subtotal - diskaun: ditolak (betul)\n'; end;
    begin update public.pos_orders set discount_amount = subtotal, total = 0 where id = oA;
      res := res || E'Diskaun sama dengan subtotal: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Diskaun sama dengan subtotal: ditolak (betul)\n'; end;
  end;
  raise exception E'HASIL UJIAN (% gagal)\n%', gagal, res;
end $$;
