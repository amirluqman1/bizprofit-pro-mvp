-- Ujian Fasa 29: staff POS baca order sendiri sahaja (semua dibatalkan). Hasil keluar sebagai ralat "HASIL UJIAN".
-- Syarikat A: owner, admin outlet 1, manager outlet 1, staff S1 & S2 outlet 1, staff outlet 2. Syarikat B: owner.
-- Order dimasukkan terus (trigger POS dimatikan dalam transaksi ini sahaja, supaya status/tarikh/pembuat boleh ditetapkan).
do $$
declare res text := ''; gagal int := 0; s text; got text; want text; map jsonb; n int;
  uO uuid := gen_random_uuid(); uAd uuid := gen_random_uuid(); uM uuid := gen_random_uuid();
  uS1 uuid := gen_random_uuid(); uS2 uuid := gen_random_uuid(); uSo2 uuid := gen_random_uuid(); uB uuid := gen_random_uuid();
  bizA uuid; bizB uuid; out1 uuid; out2 uuid; outB uuid;
  oOpenS1 uuid := gen_random_uuid(); oOpenS2 uuid := gen_random_uuid(); oPaidS1 uuid := gen_random_uuid();
  oPaidS2 uuid := gen_random_uuid(); oCross uuid := gen_random_uuid(); oOld uuid := gen_random_uuid();
  oYest uuid := gen_random_uuid(); oVoid uuid := gen_random_uuid(); oOut2 uuid := gen_random_uuid(); oB uuid := gen_random_uuid();
begin
  begin
    insert into auth.users (id, email, aud, role) values
      (uO, 'uji-f29-owner@example.com', 'authenticated', 'authenticated'), (uAd, 'uji-f29-admin@example.com', 'authenticated', 'authenticated'),
      (uM, 'uji-f29-mgr@example.com', 'authenticated', 'authenticated'), (uS1, 'uji-f29-s1@example.com', 'authenticated', 'authenticated'),
      (uS2, 'uji-f29-s2@example.com', 'authenticated', 'authenticated'), (uSo2, 'uji-f29-so2@example.com', 'authenticated', 'authenticated'),
      (uB, 'uji-f29-b@example.com', 'authenticated', 'authenticated');
    insert into public.businesses (name, plan, trial_ends_at) values ('UJI F29 A', 'business', null) returning id into bizA;
    insert into public.businesses (name, plan, trial_ends_at) values ('UJI F29 B', 'business', null) returning id into bizB;
    insert into public.outlets (business_id, name) values (bizA, 'UJI F29 A1') returning id into out1;
    insert into public.outlets (business_id, name) values (bizA, 'UJI F29 A2') returning id into out2;
    insert into public.outlets (business_id, name) values (bizB, 'UJI F29 B1') returning id into outB;
    insert into public.staff_profiles (user_id, business_id, outlet_id, role) values
      (uO, bizA, out1, 'owner'), (uAd, bizA, out1, 'admin'), (uM, bizA, out1, 'manager'),
      (uS1, bizA, out1, 'staff'), (uS2, bizA, out1, 'staff'), (uSo2, bizA, out2, 'staff'), (uB, bizB, outB, 'owner');

    alter table public.pos_orders disable trigger trg_pos_orders_before_insert;
    alter table public.pos_orders disable trigger trg_pos_orders_shift;
    alter table public.pos_order_items disable trigger user;
    -- Satu-satu: bil terbuka (S1, S2), dibayar S1, dibayar S2, dibuka S1 dibayar S2, dibayar 2 hari lalu,
    -- dibuka semalam dibayar hari ini (S2), dibatal S1, outlet 2, syarikat B.
    insert into public.pos_orders (id, business_id, outlet_id, status, total, created_by, paid_at, paid_by, voided_at, voided_by, order_date) values
      (oOpenS1, bizA, out1, 'terbuka', 0, uS1, null, null, null, null, current_date),
      (oOpenS2, bizA, out1, 'terbuka', 0, uS2, null, null, null, null, current_date),
      (oPaidS1, bizA, out1, 'dibayar', 10, uS1, now(), uS1, null, null, current_date),
      (oPaidS2, bizA, out1, 'dibayar', 20, uS2, now(), uS2, null, null, current_date),
      (oCross,  bizA, out1, 'dibayar', 30, uS1, now(), uS2, null, null, current_date),
      (oOld,    bizA, out1, 'dibayar', 40, uS1, now() - interval '2 days', uS1, null, null, current_date - 2),
      (oYest,   bizA, out1, 'dibayar', 50, uS2, now(), uS2, null, null, current_date - 1),
      (oVoid,   bizA, out1, 'batal', 0, uS1, null, null, now(), uS1, current_date),
      (oOut2,   bizA, out2, 'dibayar', 60, uSo2, now(), uSo2, null, null, current_date),
      (oB,      bizB, outB, 'dibayar', 70, uB, now(), uB, null, null, current_date);
    -- line_total ialah lajur generated (tak boleh diisi tangan).
    insert into public.pos_order_items (business_id, order_id, name, unit_price, qty, created_by) values
      (bizA, oPaidS1, 'Item S1', 10, 1, uS1), (bizA, oPaidS2, 'Item S2', 20, 1, uS2),
      (bizA, oOut2, 'Item A2', 60, 1, uSo2), (bizB, oB, 'Item B', 70, 1, uB);

    map := jsonb_build_object(oOpenS1::text, 'openS1', oOpenS2::text, 'openS2', oPaidS1::text, 'paidS1', oPaidS2::text, 'paidS2',
      oCross::text, 'cross', oOld::text, 'old', oYest::text, 'yest', oVoid::text, 'void', oOut2::text, 'out2', oB::text, 'B');

    -- ===== Siapa nampak order apa (senarai label, disusun) =====
    foreach s in array array['S1', 'S2', 'manager', 'admin', 'owner', 'staffOut2', 'ownerB'] loop
      perform set_config('request.jwt.claims', json_build_object('sub',
        case s when 'S1' then uS1 when 'S2' then uS2 when 'manager' then uM when 'admin' then uAd when 'owner' then uO
               when 'staffOut2' then uSo2 else uB end, 'role', 'authenticated')::text, true);
      set local role authenticated;
      select coalesce(string_agg(map ->> id::text, ',' order by map ->> id::text), '') into got
        from public.pos_orders where map ? id::text;
      want := case s
        -- Staff: semua bil terbuka outlet + order hari ini yang dia cipta/bayar/batal; bukan order rakan, bukan hari lain.
        when 'S1' then 'cross,openS1,openS2,paidS1,void'
        when 'S2' then 'cross,openS1,openS2,paidS2,yest'
        -- Manager: terbuka + semua order dibayar/dibatal hari ini outlet sendiri (bukan 2 hari lalu, bukan outlet lain).
        when 'manager' then 'cross,openS1,openS2,paidS1,paidS2,void,yest'
        -- Admin outlet 1: semua tarikh outlet 1.
        when 'admin' then 'cross,old,openS1,openS2,paidS1,paidS2,void,yest'
        -- Owner syarikat A: semua outlet syarikat A, bukan syarikat B.
        when 'owner' then 'cross,old,openS1,openS2,out2,paidS1,paidS2,void,yest'
        when 'staffOut2' then 'out2'
        else 'B' end;
      res := res || format(E'%s nampak [%s] (jangka [%s]): %s\n', s, got, want, case when got = want then 'OK' else 'GAGAL' end);
      if got <> want then gagal := gagal + 1; end if;
      reset role;
    end loop;

    -- ===== Item order ikut order yang nampak =====
    foreach s in array array['S1', 'S2', 'staffOut2', 'manager', 'ownerB'] loop
      perform set_config('request.jwt.claims', json_build_object('sub',
        case s when 'S1' then uS1 when 'S2' then uS2 when 'staffOut2' then uSo2 when 'manager' then uM else uB end, 'role', 'authenticated')::text, true);
      set local role authenticated;
      select coalesce(string_agg(name, ',' order by name), '') into got from public.pos_order_items
        where order_id in (oPaidS1, oPaidS2, oOut2, oB);
      want := case s when 'S1' then 'Item S1' when 'S2' then 'Item S2' when 'staffOut2' then 'Item A2'
                     when 'manager' then 'Item S1,Item S2' else 'Item B' end;
      res := res || format(E'Item order untuk %s [%s] (jangka [%s]): %s\n', s, got, want, case when got = want then 'OK' else 'GAGAL' end);
      if got <> want then gagal := gagal + 1; end if;
      reset role;
    end loop;

    -- ===== Tak berubah: staf masih boleh ubah bil terbuka rakan (kongsi antara kaunter) =====
    perform set_config('request.jwt.claims', json_build_object('sub', uS1, 'role', 'authenticated')::text, true);
    set local role authenticated;
    update public.pos_orders set label = 'meja 5' where id = oOpenS2; get diagnostics n = row_count;
    res := res || format(E'S1 ubah label bil terbuka milik S2: %s baris (jangka 1): %s\n', n, case when n = 1 then 'OK' else 'GAGAL' end);
    if n <> 1 then gagal := gagal + 1; end if;
    -- Staf tak boleh ubah order dibayar (RLS ubah tak diubah) walau milik sendiri.
    update public.pos_orders set label = 'x' where id = oPaidS1; get diagnostics n = row_count;
    res := res || format(E'S1 ubah order dibayar sendiri: %s baris (jangka 0): %s\n', n, case when n = 0 then 'OK' else 'GAGAL' end);
    if n <> 0 then gagal := gagal + 1; end if;
    reset role;

    -- ===== Anon tiada akses =====
    set local role anon;
    begin select count(*) into n from public.pos_orders;
      res := res || E'anon baca pos_orders: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'anon baca pos_orders: ditolak (betul)\n'; end;
    reset role;
    begin
      set local role anon; perform public.pos_sees_all_orders(out1);
      res := res || E'anon panggil pos_sees_all_orders: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'anon panggil pos_sees_all_orders: ditolak (betul)\n'; end;
    reset role;
  end;
  raise exception E'HASIL UJIAN (% gagal)\n%', gagal, res;
end $$;
