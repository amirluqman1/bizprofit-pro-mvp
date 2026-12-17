-- Ujian Fasa 44: elaun & potongan berbaris pada slip gaji (semua dibatalkan)
-- Hasil keluar sebagai ralat "HASIL UJIAN".
-- Syarikat A: owner, manager outlet 1, staff outlet 1. Syarikat B: owner.
do $$
declare res text := ''; gagal int := 0; n int; v numeric; v2 numeric; ok boolean; tx bigint; c record; s text; j jsonb;
  uO uuid := gen_random_uuid(); uM uuid := gen_random_uuid(); uS uuid := gen_random_uuid(); uB uuid := gen_random_uuid();
  bizA uuid; bizB uuid; out1 uuid; outB uuid; eH uuid; eB uuid; p1 uuid; p2 uuid; pM uuid; i int;
begin
  begin
    -- ===== Data ujian (sebagai postgres) =====
    insert into auth.users (id, email, aud, role) values
      (uO, 'uji-f44-owner@example.com', 'authenticated', 'authenticated'), (uM, 'uji-f44-mgr@example.com', 'authenticated', 'authenticated'),
      (uS, 'uji-f44-staff@example.com', 'authenticated', 'authenticated'), (uB, 'uji-f44-b@example.com', 'authenticated', 'authenticated');
    insert into public.businesses (name, plan, trial_ends_at) values ('UJI F44 A', 'business', null) returning id into bizA;
    insert into public.businesses (name, plan, trial_ends_at) values ('UJI F44 B', 'business', null) returning id into bizB;
    insert into public.outlets (business_id, name) values (bizA, 'UJI F44 A1') returning id into out1;
    insert into public.outlets (business_id, name) values (bizB, 'UJI F44 B1') returning id into outB;
    insert into public.categories (business_id, key, name, type, counts_in_profit) values
      (bizA, 'OUT06', 'Staff Wages', 'Out', true), (bizB, 'OUT06', 'Staff Wages', 'Out', true);
    insert into public.payment_methods (business_id, name) values (bizA, 'Tunai'), (bizB, 'Tunai');
    insert into public.staff_profiles (user_id, business_id, outlet_id, role) values
      (uO, bizA, out1, 'owner'), (uM, bizA, out1, 'manager'), (uS, bizA, out1, 'staff'), (uB, bizB, outB, 'owner');
    insert into public.employees (business_id, outlet_id, name, pay_type, rate, ot_rate) values (bizA, out1, 'UJI Harian', 'harian', 80, 10) returning id into eH;
    insert into public.employees (business_id, outlet_id, name, pay_type, rate) values (bizB, outB, 'UJI Pekerja B', 'harian', 50) returning id into eB;
    perform set_config('request.jwt.claims', json_build_object('sub', uO, 'role', 'authenticated')::text, true);   -- marked_by (trigger)
    insert into public.attendance (business_id, employee_id, work_date, status, ot_hours, marked_by) values
      (bizA, eH, '2026-11-01', 'hadir', 0, uO), (bizA, eH, '2026-11-03', 'hadir', 0, uO);

    -- ===== Owner: slip dengan item berbaris =====
    set local role authenticated;
    select * into c from public.payroll_calc(eH, '2026-11-01', '2026-11-02');   -- asas 8000 sen
    insert into public.payroll (employee_id, period_start, period_end, pay_type, rate, days_worked, ot_hours, ot_rate, base_amount, ot_amount, allowance, deduction, items, open_days)
      values (eH, '2026-11-01', '2026-11-02', 'harian', c.rate, c.days_worked, c.ot_hours, c.ot_rate, c.base_sen / 100.0, c.ot_sen / 100.0, 320, 30,
        '[{"label":"Bonus Raya","kind":"add","amount":200},{"label":"Elaun makan","kind":"add","amount":120},{"label":"Denda lewat","kind":"ded","amount":30}]'::jsonb, c.open_days)
      returning id into p1;
    select net_amount into v from public.payroll where id = p1;
    res := res || format(E'Slip dengan 3 item: bersih %s (jangka 370.00 = 80 + 320 - 30)\n', v); if v is distinct from 370.00 then gagal := gagal + 1; end if;

    -- Jumlah tidak sepadan dengan item (database mesti tolak)
    begin update public.payroll set allowance = 999 where id = p1;
      res := res || E'Ubah allowance tanpa ubah item: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || format(E'Ubah allowance tanpa ubah item: ditolak (betul) — %s\n', sqlerrm); end;
    begin update public.payroll set deduction = 0 where id = p1;
      res := res || E'Ubah deduction tanpa ubah item: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || format(E'Ubah deduction tanpa ubah item: ditolak (betul) — %s\n', sqlerrm); end;
    begin insert into public.payroll (employee_id, period_start, period_end, pay_type, rate, base_amount, allowance, items, open_days)
        values (eH, '2026-11-20', '2026-11-21', 'harian', 80, 80, 10, '[{"label":"X","kind":"ded","amount":10}]'::jsonb, 2);
      res := res || E'Item tolak tetapi allowance diisi: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || format(E'Item tolak tetapi allowance diisi: ditolak (betul) — %s\n', sqlerrm); end;

    -- Item tak sah (CHECK)
    foreach s in array array[
      '[{"label":"X","kind":"lain","amount":10}]',            -- kind tak sah
      '[{"label":"X","kind":"add","amount":0}]',              -- amaun 0
      '[{"label":"X","kind":"add","amount":-5}]',             -- amaun negatif
      '[{"label":"X","kind":"add","amount":12.345}]',         -- 3 titik perpuluhan
      '[{"label":"X","kind":"add","amount":"10"}]',           -- amaun bukan nombor
      '[{"label":"","kind":"add","amount":10}]',              -- label kosong
      '[{"label":"   ","kind":"add","amount":10}]',           -- label ruang sahaja
      '[{"kind":"add","amount":10}]',                         -- label tiada
      '[{"label":"X","amount":10}]',                          -- kind tiada
      '[{"label":"X","kind":"add"}]',                         -- amaun tiada
      '[{"label":"X","kind":"add","amount":10,"extra":1}]',   -- kunci tambahan
      '[{"label":"X","kind":"add","amount":2000000}]',        -- terlalu besar
      '{"label":"X","kind":"add","amount":10}',               -- bukan array
      '"teks"', 'null', '[1,2]'
    ] loop
      begin update public.payroll set items = s::jsonb where id = p1;
        res := res || format(E'Item tak sah %s: DITERIMA (SALAH)\n', s); gagal := gagal + 1;
      exception when others then res := res || format(E'Item tak sah %s: ditolak (betul)\n', s); end;
    end loop;
    begin update public.payroll set items = (select jsonb_agg(jsonb_build_object('label', 'I' || g, 'kind', 'add', 'amount', 1)) from generate_series(1, 21) g) where id = p1;
      res := res || E'21 item: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'21 item: ditolak (betul)\n'; end;
    -- label 60 aksara dibenarkan, 61 ditolak (guna slip lain supaya jumlah sepadan)
    begin update public.payroll set items = jsonb_build_array(jsonb_build_object('label', repeat('a', 61), 'kind', 'add', 'amount', 320)), deduction = 0 where id = p1;
      res := res || E'Label 61 aksara: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Label 61 aksara: ditolak (betul)\n'; end;
    -- Slip p1 masih utuh selepas semua percubaan gagal tadi
    select jsonb_array_length(items), allowance, deduction into n, v, v2 from public.payroll where id = p1;
    res := res || format(E'Slip utuh selepas percubaan gagal: %s item, allowance %s (jangka 3, 320)\n', n, v); if n <> 3 or v <> 320 then gagal := gagal + 1; end if;

    -- Ubah item dengan jumlah sepadan = diterima
    n := 0;
    begin update public.payroll set items = '[{"label":"Bonus Raya","kind":"add","amount":300},{"label":"Denda lewat","kind":"ded","amount":30}]'::jsonb, allowance = 300 where id = p1;
      get diagnostics n = row_count;
    exception when others then res := res || format(E'Ubah item sah: DITOLAK (SALAH) — %s\n', sqlerrm); end;
    res := res || format(E'Ubah item + jumlah sepadan: %s baris (jangka 1)\n', n); if n <> 1 then gagal := gagal + 1; end if;
    begin update public.payroll set items = '[{"label":"Bonus Raya","kind":"add","amount":200},{"label":"Elaun makan","kind":"add","amount":120},{"label":"Denda lewat","kind":"ded","amount":30}]'::jsonb, allowance = 320, deduction = 30 where id = p1;
    exception when others then null; end;

    -- Slip lama (tanpa item) masih berfungsi: allowance bebas
    insert into public.payroll (employee_id, period_start, period_end, pay_type, rate, days_worked, ot_hours, ot_rate, base_amount, ot_amount, allowance, open_days)
      values (eH, '2026-11-03', '2026-11-04', 'harian', 80, 1, 0, 10, 80, 0, 50, 2) returning id into p2;
    res := res || E'Slip lama tanpa item + allowance 50: diterima (betul)\n';
    begin tx := public.pay_payroll(p2, 'Tunai', 130.00);
      res := res || E'Bayar slip tanpa item dan tanpa nota: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || format(E'Bayar slip tanpa item dan tanpa nota: ditolak (betul) — %s\n', sqlerrm); end;
    -- Slip yang sama ditukar kepada item bernama (tiada nota): nama item = sebab
    update public.payroll set items = '[{"label":"Bonus","kind":"add","amount":50}]'::jsonb where id = p2;
    begin tx := public.pay_payroll(p2, 'Tunai', 130.00);
    exception when others then res := res || format(E'Bayar slip item bernama: DITOLAK (SALAH) — %s\n', sqlerrm); gagal := gagal + 1; end;
    select net_amount into v from public.payroll where id = p2;
    res := res || format(E'Bayar slip dengan item bernama tanpa nota: bersih %s (jangka 130.00)\n', v); if v is distinct from 130.00 then gagal := gagal + 1; end if;

    -- Bayar slip p1 (item: +200 +120 -30), tiada nota
    begin tx := public.pay_payroll(p1, 'Tunai', 370.00);
    exception when others then res := res || format(E'Bayar slip p1: DITOLAK (SALAH) — %s\n', sqlerrm); gagal := gagal + 1; end;
    select net_amount, status into v, s from public.payroll where id = p1;
    res := res || format(E'Bayar slip p1: bersih %s, status %s (jangka 370.00, dibayar)\n', v, s); if v is distinct from 370.00 or s <> 'dibayar' then gagal := gagal + 1; end if;
    select amount into v from public.transactions where id = tx;
    res := res || format(E'Transaksi Staff Wages: RM %s (jangka 370.00)\n', v); if v is distinct from 370.00 then gagal := gagal + 1; end if;

    -- Slip dibayar dikunci (item pun tak boleh diubah)
    update public.payroll set items = '[]'::jsonb, allowance = 0, deduction = 0 where id = p1;
    get diagnostics n = row_count;
    res := res || format(E'Ubah item slip dibayar: %s baris (jangka 0)\n', n); if n <> 0 then gagal := gagal + 1; end if;
    select jsonb_array_length(items) into n from public.payroll where id = p1;
    if n <> 3 then res := res || E'Item slip dibayar berubah (SALAH)\n'; gagal := gagal + 1; end if;
    delete from public.payroll where id = p1;
    get diagnostics n = row_count;
    res := res || format(E'Padam slip dibayar: %s baris (jangka 0)\n', n); if n <> 0 then gagal := gagal + 1; end if;

    -- Item tetap pekerja (employees.pay_items)
    update public.employees set pay_items = '[{"label":"Elaun makan","kind":"add","amount":120}]'::jsonb where id = eH;
    get diagnostics n = row_count;
    res := res || format(E'Owner tetapkan item tetap: %s baris (jangka 1)\n', n); if n <> 1 then gagal := gagal + 1; end if;
    begin update public.employees set pay_items = '[{"label":"X","kind":"add","amount":-1}]'::jsonb where id = eH;
      res := res || E'Item tetap tak sah: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || format(E'Item tetap tak sah: ditolak (betul) — %s\n', sqlerrm); end;

    -- Buka semula slip (padam transaksi gaji): item kekal
    delete from public.transactions where id = tx;
    select status, jsonb_array_length(items) into s, n from public.payroll where id = p1;
    res := res || format(E'Slip dibuka semula: status %s, %s item (jangka draf, 3)\n', s, n); if s <> 'draf' or n <> 3 then gagal := gagal + 1; end if;
    reset role;

    -- ===== Manager: boleh simpan draf dengan item, tak boleh bayar =====
    perform set_config('request.jwt.claims', json_build_object('sub', uM, 'role', 'authenticated')::text, true);
    set local role authenticated;
    insert into public.payroll (employee_id, period_start, period_end, pay_type, rate, base_amount, allowance, items, open_days)
      values (eH, '2026-11-07', '2026-11-08', 'harian', 80, 0, 40, '[{"label":"Komisen","kind":"add","amount":40}]'::jsonb, 2) returning id into pM;
    res := res || E'Manager simpan draf dengan item: diterima (betul)\n';
    begin tx := public.pay_payroll(pM, 'Tunai', 40.00);
      res := res || E'Manager bayar gaji: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || format(E'Manager bayar gaji: ditolak (betul) — %s\n', sqlerrm); end;
    -- Nota: polisi "urus pekerja" (employees) bergantung pada baca staff_profiles sendiri, yang tiada dalam stub harness
    -- (jadual asas MVP di luar repo), jadi ubah pay_items oleh manager TIDAK boleh diuji di sini. Polisi itu tak diubah Fasa 44
    -- (lajur baharu ikut polisi sama dengan phone/rate). Yang diuji: manager layak urus pekerja ini.
    select public.can_manage_employee(eH) into ok;
    res := res || format(E'Manager layak urus pekerja biasa (can_manage_employee): %s (jangka true)\n', ok); if ok is distinct from true then gagal := gagal + 1; end if;
    reset role;

    -- ===== Staff: tiada akses =====
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.payroll;
    res := res || format(E'Staff nampak slip: %s (jangka 0)\n', n); if n <> 0 then gagal := gagal + 1; end if;
    begin insert into public.payroll (employee_id, period_start, period_end, pay_type, rate, base_amount, allowance, items, open_days)
        values (eH, '2026-11-09', '2026-11-10', 'harian', 80, 0, 10, '[{"label":"X","kind":"add","amount":10}]'::jsonb, 2);
      res := res || E'Staff tambah slip: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || format(E'Staff tambah slip: ditolak (betul) — %s\n', sqlerrm); end;
    update public.employees set pay_items = '[{"label":"Jahat","kind":"add","amount":999}]'::jsonb where id = eH;
    get diagnostics n = row_count;
    res := res || format(E'Staff ubah item tetap: %s baris (jangka 0)\n', n); if n <> 0 then gagal := gagal + 1; end if;
    reset role;

    -- ===== Owner syarikat B: tak boleh sentuh data syarikat A =====
    perform set_config('request.jwt.claims', json_build_object('sub', uB, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.payroll;
    res := res || format(E'Owner B nampak slip A: %s (jangka 0)\n', n); if n <> 0 then gagal := gagal + 1; end if;
    update public.payroll set items = '[]'::jsonb, allowance = 0, deduction = 0 where id = p1;
    get diagnostics n = row_count;
    res := res || format(E'Owner B ubah item slip A: %s baris (jangka 0)\n', n); if n <> 0 then gagal := gagal + 1; end if;
    update public.employees set pay_items = '[{"label":"Jahat","kind":"add","amount":999}]'::jsonb where id = eH;
    get diagnostics n = row_count;
    res := res || format(E'Owner B ubah item tetap pekerja A: %s baris (jangka 0)\n', n); if n <> 0 then gagal := gagal + 1; end if;
    begin insert into public.payroll (employee_id, period_start, period_end, pay_type, rate, base_amount, allowance, items, open_days)
        values (eH, '2026-11-11', '2026-11-12', 'harian', 80, 0, 10, '[{"label":"X","kind":"add","amount":10}]'::jsonb, 2);
      res := res || E'Owner B tambah slip untuk pekerja A: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || format(E'Owner B tambah slip untuk pekerja A: ditolak (betul) — %s\n', sqlerrm); end;
    -- Slip syarikat B sendiri dengan item berfungsi
    insert into public.payroll (employee_id, period_start, period_end, pay_type, rate, base_amount, allowance, items, open_days)
      values (eB, '2026-11-01', '2026-11-02', 'harian', 50, 0, 25, '[{"label":"Bonus","kind":"add","amount":25}]'::jsonb, 2);
    res := res || E'Owner B simpan slip B dengan item: diterima (betul)\n';
    reset role;

    -- ===== Pakej Percuma: tak boleh ubah slip (polisi Pro sedia ada kekal) =====
    update public.businesses set plan = 'free', trial_ends_at = null where id = bizA;
    perform set_config('request.jwt.claims', json_build_object('sub', uO, 'role', 'authenticated')::text, true);
    set local role authenticated;
    update public.payroll set items = '[{"label":"Bonus","kind":"add","amount":1}]'::jsonb, allowance = 1, deduction = 0 where id = p1;
    get diagnostics n = row_count;
    res := res || format(E'Percuma: ubah item slip: %s baris (jangka 0)\n', n); if n <> 0 then gagal := gagal + 1; end if;
    reset role;

    raise exception 'UNDO_UJIAN';
  exception when raise_exception then if sqlerrm <> 'UNDO_UJIAN' then raise; end if; end;
  raise exception E'\n===== HASIL UJIAN FASA 44 (semua dibatalkan) =====\n%\nGAGAL: % ujian', res, gagal;
end $$;
