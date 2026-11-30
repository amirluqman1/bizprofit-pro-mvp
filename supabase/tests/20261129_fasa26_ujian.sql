-- NOTA (Fasa 30): ujian ini mengandaikan transaksi Rekod dicipta serta-merta (bayar/cash out/refund). Selepas Fasa 30 itu berubah
-- (masuk Rekod bila shift ditutup), jadi bahagian Rekod ujian ini akan gagal. Jangan jalankan semula; lihat ujian Fasa 30.
-- Ujian Fasa 26: refund sebahagian order POS (semua dibatalkan). Hasil keluar sebagai ralat "HASIL UJIAN".
-- Syarikat A: owner, admin outlet 1, admin outlet 2, manager outlet 1, staff outlet 1. Syarikat B: owner.
do $$
declare res text := ''; gagal int := 0; n int; s text; num numeric; j jsonb;
  uO uuid := gen_random_uuid(); uAd uuid := gen_random_uuid(); uAd2 uuid := gen_random_uuid();
  uM uuid := gen_random_uuid(); uS uuid := gen_random_uuid(); uB uuid := gen_random_uuid();
  bizA uuid; bizB uuid; out1 uuid; out2 uuid; outB uuid; mTeh uuid; mNasi uuid;
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); o3 uuid := gen_random_uuid(); o4 uuid := gen_random_uuid();
  i1t uuid := gen_random_uuid(); i1n uuid := gen_random_uuid(); i2n uuid := gen_random_uuid(); i3 uuid := gen_random_uuid(); i4 uuid := gen_random_uuid();
  r1 uuid := gen_random_uuid(); r2 uuid := gen_random_uuid(); r3 uuid := gen_random_uuid(); r4 uuid := gen_random_uuid(); r5 uuid := gen_random_uuid();
  sh uuid; tx1 bigint;
begin
  begin
    insert into auth.users (id, email, aud, role) values
      (uO, 'uji-f26-owner@example.com', 'authenticated', 'authenticated'), (uAd, 'uji-f26-admin@example.com', 'authenticated', 'authenticated'),
      (uAd2, 'uji-f26-admin2@example.com', 'authenticated', 'authenticated'), (uM, 'uji-f26-mgr@example.com', 'authenticated', 'authenticated'),
      (uS, 'uji-f26-staff@example.com', 'authenticated', 'authenticated'), (uB, 'uji-f26-b@example.com', 'authenticated', 'authenticated');
    insert into public.businesses (name, plan, trial_ends_at) values ('UJI F26 A', 'free', null) returning id into bizA;
    insert into public.businesses (name, plan, trial_ends_at) values ('UJI F26 B', 'free', null) returning id into bizB;
    insert into public.outlets (business_id, name) values (bizA, 'UJI F26 A1') returning id into out1;
    insert into public.outlets (business_id, name) values (bizA, 'UJI F26 A2') returning id into out2;
    insert into public.outlets (business_id, name) values (bizB, 'UJI F26 B1') returning id into outB;
    insert into public.staff_profiles (user_id, business_id, outlet_id, role) values
      (uO, bizA, out1, 'owner'), (uAd, bizA, out1, 'admin'), (uAd2, bizA, out2, 'admin'),
      (uM, bizA, out1, 'manager'), (uS, bizA, out1, 'staff'), (uB, bizB, outB, 'owner');
    insert into public.payment_methods (business_id, name) values (bizA, 'Tunai'), (bizA, 'QR');
    insert into public.menu_items (business_id, outlet_id, name, selling_price) values (bizA, out1, 'Teh', 2.5) returning id into mTeh;
    insert into public.menu_items (business_id, outlet_id, name, selling_price) values (bizA, out1, 'Nasi', 8) returning id into mNasi;

    -- ===== Staff: shift + order dibayar =====
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    sh := public.pos_open_shift(out1, 100);
    insert into public.pos_orders (id, outlet_id) values (o1, out1);
    insert into public.pos_order_items (id, order_id, menu_item_id, qty) values (i1t, o1, mTeh, 3), (i1n, o1, mNasi, 1);
    perform public.pos_pay_order(o1, 'Tunai', 20);                         -- 7.5 + 8 = 15.5 tunai
    insert into public.pos_orders (id, outlet_id) values (o2, out1);
    insert into public.pos_order_items (id, order_id, menu_item_id, qty) values (i2n, o2, mNasi, 2);
    perform public.pos_pay_order(o2, 'QR');                                -- 16 QR
    insert into public.pos_orders (id, outlet_id) values (o3, out1);
    insert into public.pos_order_items (id, order_id, menu_item_id, qty) values (i3, o3, mTeh, 1);   -- bil terbuka
    insert into public.pos_orders (id, outlet_id) values (o4, out1);
    insert into public.pos_order_items (id, order_id, menu_item_id, qty) values (i4, o4, mNasi, 1);
    perform public.pos_pay_order(o4, 'Tunai', 8);                          -- untuk uji batal penuh
    reset role;

    -- ===== Siapa tak boleh refund =====
    foreach s in array array['staff', 'manager', 'admin2', 'ownerB'] loop
      perform set_config('request.jwt.claims', json_build_object('sub', case s when 'staff' then uS when 'manager' then uM when 'admin2' then uAd2 else uB end, 'role', 'authenticated')::text, true);
      set local role authenticated;
      begin perform public.pos_refund_order(gen_random_uuid(), o1, jsonb_build_array(jsonb_build_object('item_id', i1t, 'qty', 1)), 'cuba');
        res := res || format(E'%s refund: DITERIMA (SALAH)\n', s); gagal := gagal + 1;
      exception when others then res := res || format(E'%s refund: ditolak (betul) — %s\n', s, sqlerrm); end;
      reset role;
    end loop;

    -- ===== Admin outlet 1: refund sebahagian tunai =====
    perform set_config('request.jwt.claims', json_build_object('sub', uAd, 'role', 'authenticated')::text, true);
    set local role authenticated;
    j := public.pos_refund_order(r1, o1, jsonb_build_array(jsonb_build_object('item_id', i1t, 'qty', 1)), 'Teh tumpah');
    res := res || format(E'Refund 1 Teh: %s (jangka 2.50, Tunai)\n', j); if (j->>'amount')::numeric <> 2.5 or j->>'payment_method' <> 'Tunai' then gagal := gagal + 1; end if;
    tx1 := (j->>'transaction_id')::bigint;
    select count(*), sum(amount) into n, num from public.transactions where id = tx1 and type = 'Out' and category = 'Refund POS' and payment_method = 'Tunai';
    res := res || format(E'Transaksi Out Refund POS: %s baris, RM %s (jangka 1, 2.50)\n', n, num); if n <> 1 or num <> 2.5 then gagal := gagal + 1; end if;
    select count(*) into n from public.transactions where category = 'Jualan POS' and amount = 15.5;
    res := res || format(E'Jualan asal tidak berubah: %s (jangka 1)\n', n); if n <> 1 then gagal := gagal + 1; end if;
    -- Jangkaan laci (fungsi dalaman, baca sebagai postgres)
    reset role;
    select expected_cash, cash_refunds into num, j from (select expected_cash, cash_refunds from public.pos_shift_figures(sh)) q;
    res := res || format(E'Jangkaan laci selepas refund tunai: %s, refund tunai %s (jangka 100 + 15.5 + 8 - 2.5 = 121, 2.5)\n', num, j);
    if num <> 121 or j::text::numeric <> 2.5 then gagal := gagal + 1; end if;

    set local role authenticated;
    -- Hantar semula ID sama: tiada refund kedua
    j := public.pos_refund_order(r1, o1, jsonb_build_array(jsonb_build_object('item_id', i1t, 'qty', 1)), 'Teh tumpah');
    select count(*) into n from public.pos_refunds where order_id = o1;
    res := res || format(E'Hantar semula ID sama: already=%s, refund order 1 = %s (jangka true, 1)\n', j->>'already', n); if n <> 1 or j->>'already' <> 'true' then gagal := gagal + 1; end if;
    -- Lebih baki
    begin perform public.pos_refund_order(r2, o1, jsonb_build_array(jsonb_build_object('item_id', i1t, 'qty', 3)), 'lebih');
      res := res || E'Refund melebihi baki: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || format(E'Refund melebihi baki: ditolak (betul) — %s\n', sqlerrm); end;
    -- Dua baris item sama dalam satu permintaan dijumlah (1+2 = 3 > baki 2)
    begin perform public.pos_refund_order(r2, o1, jsonb_build_array(jsonb_build_object('item_id', i1t, 'qty', 1), jsonb_build_object('item_id', i1t, 'qty', 2)), 'pecah');
      res := res || E'Item sama dipecah untuk elak had: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Item sama dipecah untuk elak had: ditolak (betul)\n'; end;
    foreach s in array array['sifar', 'negatif', 'item_order_lain', 'item_bil_terbuka', 'tiada_sebab', 'tiada_item'] loop
      begin
        perform public.pos_refund_order(gen_random_uuid(),
          case s when 'item_bil_terbuka' then o3 else o1 end,
          case s when 'sifar' then jsonb_build_array(jsonb_build_object('item_id', i1t, 'qty', 0))
                 when 'negatif' then jsonb_build_array(jsonb_build_object('item_id', i1t, 'qty', -1))
                 when 'item_order_lain' then jsonb_build_array(jsonb_build_object('item_id', i2n, 'qty', 1))
                 when 'item_bil_terbuka' then jsonb_build_array(jsonb_build_object('item_id', i3, 'qty', 1))
                 when 'tiada_item' then '[]'::jsonb
                 else jsonb_build_array(jsonb_build_object('item_id', i1t, 'qty', 1)) end,
          case s when 'tiada_sebab' then '   ' else 'ujian' end);
        res := res || format(E'Refund %s: DITERIMA (SALAH)\n', s); gagal := gagal + 1;
      exception when others then res := res || format(E'Refund %s: ditolak (betul) — %s\n', s, sqlerrm); end;
    end loop;
    -- Refund baki Teh (2) + Nasi (1)
    j := public.pos_refund_order(r3, o1, jsonb_build_array(jsonb_build_object('item_id', i1t, 'qty', 2), jsonb_build_object('item_id', i1n, 'qty', 1)), 'baki');
    res := res || format(E'Refund baki order 1: %s (jangka 13)\n', j->>'amount'); if (j->>'amount')::numeric <> 13 then gagal := gagal + 1; end if;
    begin perform public.pos_refund_order(gen_random_uuid(), o1, jsonb_build_array(jsonb_build_object('item_id', i1n, 'qty', 1)), 'lagi');
      res := res || E'Refund selepas semua dipulangkan: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Refund selepas semua dipulangkan: ditolak (betul)\n'; end;
    -- Refund QR (tidak sentuh laci)
    j := public.pos_refund_order(r4, o2, jsonb_build_array(jsonb_build_object('item_id', i2n, 'qty', 1)), 'salah pesan');
    res := res || format(E'Refund QR: %s (jangka 8, QR)\n', j); if (j->>'amount')::numeric <> 8 or j->>'payment_method' <> 'QR' then gagal := gagal + 1; end if;

    -- ===== Batal penuh disekat selepas refund; order tanpa refund masih boleh dibatal =====
    begin perform public.pos_void_order(o2, 'cuba batal');
      res := res || E'Batal penuh order yang ada refund: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || format(E'Batal penuh order yang ada refund: ditolak (betul) — %s\n', sqlerrm); end;
    perform public.pos_void_order(o4, 'pelanggan batal');
    select status into s from public.pos_orders where id = o4;
    res := res || format(E'Batal penuh order tanpa refund: %s (jangka batal)\n', s); if s <> 'batal' then gagal := gagal + 1; end if;
    begin perform public.pos_refund_order(gen_random_uuid(), o4, jsonb_build_array(jsonb_build_object('item_id', i4, 'qty', 1)), 'selepas batal');
      res := res || E'Refund order yang dibatal: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Refund order yang dibatal: ditolak (betul)\n'; end;

    -- ===== Rekod: transaksi refund dilindungi =====
    begin update public.transactions set amount = 1 where id = tx1;
      res := res || E'Ubah jumlah transaksi refund di Rekod: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Ubah jumlah transaksi refund di Rekod: ditolak (betul)\n'; end;
    begin delete from public.transactions where id = tx1;
      res := res || E'Padam transaksi refund di Rekod: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Padam transaksi refund di Rekod: ditolak (betul)\n'; end;
    -- Tulis terus ke table refund
    begin insert into public.pos_refunds (id, order_id, outlet_id, amount, payment_method, reason) values (gen_random_uuid(), o1, out1, 1, 'Tunai', 'tipu');
      res := res || E'Tulis terus pos_refunds: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Tulis terus pos_refunds: ditolak (betul)\n'; end;
    select count(*) into n from public.pos_refunds where order_id in (o1, o2);
    res := res || format(E'Admin nampak refund sendiri: %s (jangka 3)\n', n); if n <> 3 then gagal := gagal + 1; end if;
    reset role;
    begin update public.pos_refunds set reason = 'ubah' where id = r1;
      res := res || E'Ubah log refund (walau sebagai postgres): DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Ubah log refund (walau sebagai postgres): ditolak (betul)\n'; end;
    begin delete from public.pos_refunds where id = r1;
      res := res || E'Padam log refund (walau sebagai postgres): DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Padam log refund (walau sebagai postgres): ditolak (betul)\n'; end;

    -- ===== Siapa nampak log refund =====
    foreach s in array array['staff', 'manager', 'admin2', 'ownerB'] loop
      perform set_config('request.jwt.claims', json_build_object('sub', case s when 'staff' then uS when 'manager' then uM when 'admin2' then uAd2 else uB end, 'role', 'authenticated')::text, true);
      set local role authenticated;
      select count(*) into n from public.pos_refunds;
      res := res || format(E'%s nampak log refund: %s (jangka 0)\n', s, n); if n <> 0 then gagal := gagal + 1; end if;
      reset role;
    end loop;
    perform set_config('request.jwt.claims', json_build_object('sub', uO, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.pos_refunds;
    res := res || format(E'Owner nampak log refund: %s (jangka 3)\n', n); if n <> 3 then gagal := gagal + 1; end if;
    reset role;

    -- ===== Tutup shift: refund tunai ditolak, refund QR dibenarkan =====
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    perform public.pos_close_shift(sh, 121);
    reset role;
    perform set_config('request.jwt.claims', json_build_object('sub', uAd, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin perform public.pos_refund_order(gen_random_uuid(), o2, jsonb_build_array(jsonb_build_object('item_id', i2n, 'qty', 1)), 'selepas tutup');
      res := res || format(E'Refund QR tanpa shift dibuka: diterima (betul)\n');
    exception when others then res := res || format(E'Refund QR tanpa shift dibuka: DITOLAK (SALAH) — %s\n', sqlerrm); gagal := gagal + 1; end;
    reset role;
    -- order tunai baru (shift lain), tutup, kemudian refund tunai
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    sh := public.pos_open_shift(out1, 50);
    insert into public.pos_orders (id, outlet_id) values (gen_random_uuid(), out1) returning id into o4;
    insert into public.pos_order_items (id, order_id, menu_item_id, qty) values (gen_random_uuid(), o4, mNasi, 1) returning id into i4;
    perform public.pos_pay_order(o4, 'Tunai', 8);
    perform public.pos_close_shift(sh, 58);
    reset role;
    perform set_config('request.jwt.claims', json_build_object('sub', uAd, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin perform public.pos_refund_order(gen_random_uuid(), o4, jsonb_build_array(jsonb_build_object('item_id', i4, 'qty', 1)), 'tiada shift');
      res := res || E'Refund tunai tanpa shift dibuka: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || format(E'Refund tunai tanpa shift dibuka: ditolak (betul) — %s\n', sqlerrm); end;
    reset role;

    raise exception 'UNDO_UJIAN';
  exception when raise_exception then if sqlerrm <> 'UNDO_UJIAN' then raise; end if; end;
  raise exception E'\n===== HASIL UJIAN FASA 26 (semua dibatalkan) =====\n%\nGAGAL: % ujian', res, gagal;
end $$;
