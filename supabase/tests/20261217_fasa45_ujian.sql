-- Ujian Fasa 45: advance ansuran (semua dibatalkan). Hasil keluar sebagai ralat "HASIL UJIAN".
-- Syarikat A: owner, admin outlet 1, manager outlet 1, staff outlet 1. Syarikat B: owner.
do $$
declare res text := ''; gagal int := 0; n int; v numeric; tx bigint; c record; s text; s2 text; a numeric; bal numeric; dueV numeric; i int; d date;
  uO uuid := gen_random_uuid(); uAd uuid := gen_random_uuid(); uM uuid := gen_random_uuid(); uS uuid := gen_random_uuid(); uB uuid := gen_random_uuid();
  bizA uuid; bizB uuid; out1 uuid; outB uuid;
  e1 uuid; e2 uuid; e3 uuid; e4 uuid; e5 uuid; e6 uuid; eB uuid;
  a1 uuid; a2 uuid; a3 uuid; a4a uuid; a4b uuid; a5 uuid; a6 uuid; pX uuid; txa bigint; ded numeric[] := '{}';
begin
  begin
    -- ===== Data ujian (sebagai postgres) =====
    insert into auth.users (id, email, aud, role) values
      (uO, 'uji-f45-owner@example.com', 'authenticated', 'authenticated'), (uAd, 'uji-f45-admin@example.com', 'authenticated', 'authenticated'),
      (uM, 'uji-f45-mgr@example.com', 'authenticated', 'authenticated'), (uS, 'uji-f45-staff@example.com', 'authenticated', 'authenticated'),
      (uB, 'uji-f45-b@example.com', 'authenticated', 'authenticated');
    insert into public.businesses (name, plan, trial_ends_at) values ('UJI F45 A', 'business', null) returning id into bizA;
    insert into public.businesses (name, plan, trial_ends_at) values ('UJI F45 B', 'business', null) returning id into bizB;
    insert into public.outlets (business_id, name) values (bizA, 'UJI F45 A1') returning id into out1;
    insert into public.outlets (business_id, name) values (bizB, 'UJI F45 B1') returning id into outB;
    insert into public.categories (business_id, key, name, type, counts_in_profit) values
      (bizA, 'OUT06', 'Staff Wages', 'Out', true), (bizB, 'OUT06', 'Staff Wages', 'Out', true);
    insert into public.payment_methods (business_id, name) values (bizA, 'Tunai'), (bizB, 'Tunai');
    insert into public.staff_profiles (user_id, business_id, outlet_id, role) values
      (uO, bizA, out1, 'owner'), (uAd, bizA, out1, 'admin'), (uM, bizA, out1, 'manager'), (uS, bizA, out1, 'staff'), (uB, bizB, outB, 'owner');
    insert into public.employees (business_id, outlet_id, name, pay_type, rate) values (bizA, out1, 'UJI E1', 'harian', 80) returning id into e1;
    insert into public.employees (business_id, outlet_id, name, pay_type, rate) values (bizA, out1, 'UJI E2', 'harian', 80) returning id into e2;
    insert into public.employees (business_id, outlet_id, name, pay_type, rate) values (bizA, out1, 'UJI E3', 'harian', 80) returning id into e3;
    insert into public.employees (business_id, outlet_id, name, pay_type, rate) values (bizA, out1, 'UJI E4', 'harian', 80) returning id into e4;
    insert into public.employees (business_id, outlet_id, name, pay_type, rate) values (bizA, out1, 'UJI E5', 'harian', 80) returning id into e5;
    insert into public.employees (business_id, outlet_id, name, pay_type, rate) values (bizA, out1, 'UJI E6', 'harian', 80) returning id into e6;
    insert into public.employees (business_id, outlet_id, name, pay_type, rate) values (bizB, outB, 'UJI EB', 'harian', 50) returning id into eB;
    perform set_config('request.jwt.claims', json_build_object('sub', uO, 'role', 'authenticated')::text, true);   -- marked_by (trigger)
    for i in 0..5 loop
      insert into public.attendance (business_id, employee_id, work_date, status, ot_hours, marked_by)
        select bizA, x, date '2026-11-01' + i, 'hadir', 0, uO from unnest(array[e1, e2, e3, e4, e5, e6]) x;
    end loop;

    -- ===== Owner: advance 4 argumen (app lama) = 1 slip, macam dahulu =====
    set local role authenticated;
    a2 := public.give_advance(e2, 50, 'Tunai', 'lama');
    select installments, per_slip into n, v from public.salary_advances where id = a2;
    res := res || format(E'Advance 4 argumen: installments %s, per_slip %s (jangka 1, NULL)\n', n, coalesce(v::text, 'NULL')); if n <> 1 or v is not null then gagal := gagal + 1; end if;
    select due, balance into dueV, bal from public.advance_dues(array[e2]);
    res := res || format(E'E2 kena bayar %s, baki %s (jangka 50, 50)\n', dueV, bal); if dueV <> 50 or bal <> 50 then gagal := gagal + 1; end if;
    select * into c from public.payroll_calc(e2, '2026-11-01', '2026-11-01');
    insert into public.payroll (employee_id, period_start, period_end, pay_type, rate, days_worked, ot_hours, ot_rate, base_amount, ot_amount, open_days)
      values (e2, '2026-11-01', '2026-11-01', 'harian', c.rate, c.days_worked, c.ot_hours, c.ot_rate, c.base_sen / 100.0, 0, c.open_days) returning id into pX;
    txa := public.pay_payroll(pX, 'Tunai', 30.00);
    select advance_deduction, net_amount into a, v from public.payroll where id = pX;
    res := res || format(E'E2 slip RM80: tolak advance %s, bersih %s (jangka 50, 30)\n', a, v); if a <> 50 or v <> 30 then gagal := gagal + 1; end if;

    -- ===== Owner: advance RM100 dalam 3 slip =====
    a1 := public.give_advance(e1, 100, 'Tunai', 'tiga slip', 3);
    select installments, per_slip into n, v from public.salary_advances where id = a1;
    res := res || format(E'RM100 / 3: installments %s, per_slip %s (jangka 3, 33.34)\n', n, v); if n <> 3 or v <> 33.34 then gagal := gagal + 1; end if;
    for i in 0..3 loop
      d := date '2026-11-01' + i;
      select * into c from public.payroll_calc(e1, d, d);
      insert into public.payroll (employee_id, period_start, period_end, pay_type, rate, days_worked, ot_hours, ot_rate, base_amount, ot_amount, open_days)
        values (e1, d, d, 'harian', c.rate, c.days_worked, c.ot_hours, c.ot_rate, c.base_sen / 100.0, 0, c.open_days) returning id into pX;
      select due into dueV from public.advance_dues(array[e1]);
      txa := public.pay_payroll(pX, 'Tunai', 80.00 - least(dueV, 80.00));
      select advance_deduction into a from public.payroll where id = pX;
      ded := ded || a;
    end loop;
    res := res || format(E'Slip 1-4 tolak: %s (jangka {33.34,33.34,33.32,0})\n', ded);
    if ded <> array[33.34, 33.34, 33.32, 0]::numeric[] then gagal := gagal + 1; end if;
    select balance, due into bal, dueV from public.advance_dues(array[e1]);
    res := res || format(E'Selepas 4 slip: baki %s, kena bayar %s (jangka 0, 0)\n', bal, dueV); if bal <> 0 or dueV <> 0 then gagal := gagal + 1; end if;
    begin perform public.change_advance_plan(a1, 10);
      res := res || E'Ubah ansuran advance yang sudah selesai: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || format(E'Ubah ansuran advance selesai: ditolak (betul) — %s\n', sqlerrm); end;

    -- ===== Had gaji kasar: advance RM200 sekali gus, gaji RM80 =====
    a3 := public.give_advance(e3, 200, 'Tunai', null, 1);
    select due into dueV from public.advance_dues(array[e3]);
    res := res || format(E'E3 advance 200 N=1: kena bayar %s (jangka 200)\n', dueV); if dueV <> 200 then gagal := gagal + 1; end if;
    for i in 0..2 loop
      d := date '2026-11-01' + i;
      select * into c from public.payroll_calc(e3, d, d);
      insert into public.payroll (employee_id, period_start, period_end, pay_type, rate, days_worked, ot_hours, ot_rate, base_amount, ot_amount, open_days)
        values (e3, d, d, 'harian', c.rate, c.days_worked, c.ot_hours, c.ot_rate, c.base_sen / 100.0, 0, c.open_days) returning id into pX;
      select due into dueV from public.advance_dues(array[e3]);
      txa := public.pay_payroll(pX, 'Tunai', 80.00 - least(dueV, 80.00));
      select advance_deduction, net_amount into a, v from public.payroll where id = pX;
      res := res || format(E'E3 slip %s: tolak %s, bersih %s\n', i + 1, a, v);
    end loop;
    select balance into bal from public.advance_dues(array[e3]);
    res := res || format(E'E3 baki selepas 3 slip RM80: %s (jangka 0: 80 + 80 + 40)\n', bal); if bal <> 0 then gagal := gagal + 1; end if;

    -- ===== Beberapa advance (FIFO): A RM100 N=2, B RM60 N=1 =====
    a4a := public.give_advance(e4, 100, 'Tunai', 'A', 2);
    a4b := public.give_advance(e4, 60, 'Tunai', 'B', 1);
    -- Dalam satu transaksi created_at sama; di production setiap advance transaksi berasingan. Jadikan A lebih lama seminit.
    reset role;
    update public.salary_advances set created_at = created_at - interval '1 minute' where id = a4a;
    set local role authenticated;
    select due, balance into dueV, bal from public.advance_dues(array[e4]);
    res := res || format(E'E4 kena bayar %s, baki %s (jangka 110 = 50 + 60, 160)\n', dueV, bal); if dueV <> 110 or bal <> 160 then gagal := gagal + 1; end if;
    select * into c from public.payroll_calc(e4, '2026-11-01', '2026-11-01');
    insert into public.payroll (employee_id, period_start, period_end, pay_type, rate, days_worked, ot_hours, ot_rate, base_amount, ot_amount, open_days)
      values (e4, '2026-11-01', '2026-11-01', 'harian', c.rate, c.days_worked, c.ot_hours, c.ot_rate, c.base_sen / 100.0, 0, c.open_days) returning id into pX;
    txa := public.pay_payroll(pX, 'Tunai', 0.00);
    select advance_deduction into a from public.payroll where id = pX;
    res := res || format(E'E4 slip RM80: tolak %s (jangka 80, had gaji kasar)\n', a); if a <> 80 then gagal := gagal + 1; end if;
    select string_agg(left_amt::text, ',' order by left_amt) into s from public.advance_status(array[e4]);
    res := res || format(E'E4 baki ikut advance (FIFO): %s (jangka 20,60)\n', s); if s <> '20.00,60.00' then gagal := gagal + 1; end if;
    select due into dueV from public.advance_dues(array[e4]);
    res := res || format(E'E4 kena bayar seterusnya: %s (jangka 80 = 20 + 60)\n', dueV); if dueV <> 80 then gagal := gagal + 1; end if;

    -- ===== Ubah ansuran di tengah jalan =====
    a5 := public.give_advance(e5, 300, 'Tunai', null, 3);
    perform public.change_advance_plan(a5, 50);
    select due into dueV from public.advance_dues(array[e5]);
    res := res || format(E'Ubah ke RM50 setiap slip: kena bayar %s (jangka 50)\n', dueV); if dueV <> 50 then gagal := gagal + 1; end if;
    perform public.change_advance_plan(a5, null);
    select due into dueV from public.advance_dues(array[e5]);
    res := res || format(E'Ubah ke seluruh baki: kena bayar %s (jangka 300)\n', dueV); if dueV <> 300 then gagal := gagal + 1; end if;
    perform public.change_advance_plan(a5, 100);
    select jsonb_array_length(plan_log), plan_log->0->>'to', plan_log->2->>'to' into n, s, s2 from public.salary_advances where id = a5;
    res := res || format(E'plan_log: %s catatan, ke %s ... ke %s (jangka 3, 50, 100)\n', n, s, s2); if n <> 3 or s <> '50' or s2 <> '100' then gagal := gagal + 1; end if;
    foreach s in array array['0', '-5', '12.345'] loop
      begin perform public.change_advance_plan(a5, s::numeric);
        res := res || format(E'Ansuran %s: DITERIMA (SALAH)\n', s); gagal := gagal + 1;
      exception when others then res := res || format(E'Ansuran %s: ditolak (betul)\n', s); end;
    end loop;
    foreach i in array array[0, 61, -1] loop
      begin perform public.give_advance(e5, 10, 'Tunai', null, i);
        res := res || format(E'Bilangan slip %s: DITERIMA (SALAH)\n', i); gagal := gagal + 1;
      exception when others then res := res || format(E'Bilangan slip %s: ditolak (betul)\n', i); end;
    end loop;
    begin perform public.give_advance(e5, 0, 'Tunai', null, 2);
      res := res || E'Advance RM 0: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Advance RM 0: ditolak (betul)\n'; end;
    -- Tiada kemas kini terus pada jadual (hanya melalui fungsi)
    begin update public.salary_advances set per_slip = 0.01 where id = a5;
      get diagnostics n = row_count;
      res := res || format(E'Kemas kini terus per_slip: %s baris (SALAH, jangka ralat kebenaran)\n', n); gagal := gagal + 1;
    exception when others then res := res || E'Kemas kini terus per_slip: ditolak (betul)\n'; end;

    -- ===== Batal advance (padam transaksi) masih berfungsi =====
    a6 := public.give_advance(e6, 10, 'Tunai', 'batal', 2);
    select transaction_id into txa from public.salary_advances where id = a6;
    delete from public.transactions where id = txa;
    select count(*) into n from public.salary_advances where id = a6;
    res := res || format(E'Batal advance belum dibayar balik: %s baris tinggal (jangka 0)\n', n); if n <> 0 then gagal := gagal + 1; end if;
    reset role;

    -- ===== Admin outlet 1: boleh ubah ansuran, beri advance =====
    perform set_config('request.jwt.claims', json_build_object('sub', uAd, 'role', 'authenticated')::text, true);
    set local role authenticated;
    perform public.change_advance_plan(a5, 75);
    select due into dueV from public.advance_dues(array[e5]);
    res := res || format(E'Admin ubah ansuran: kena bayar %s (jangka 75)\n', dueV); if dueV <> 75 then gagal := gagal + 1; end if;
    reset role;

    -- ===== Manager: boleh baca, tak boleh beri / ubah =====
    perform set_config('request.jwt.claims', json_build_object('sub', uM, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select due into dueV from public.advance_dues(array[e5]);
    res := res || format(E'Manager baca kena bayar E5: %s (jangka 75)\n', dueV); if dueV <> 75 then gagal := gagal + 1; end if;
    begin perform public.change_advance_plan(a5, 10);
      res := res || E'Manager ubah ansuran: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || format(E'Manager ubah ansuran: ditolak (betul) — %s\n', sqlerrm); end;
    begin perform public.give_advance(e5, 10, 'Tunai', null, 2);
      res := res || E'Manager beri advance: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || format(E'Manager beri advance: ditolak (betul) — %s\n', sqlerrm); end;
    reset role;

    -- ===== Staff: tiada akses =====
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.advance_status(array[e5]);
    res := res || format(E'Staff nampak advance: %s (jangka 0)\n', n); if n <> 0 then gagal := gagal + 1; end if;
    begin perform public.change_advance_plan(a5, 10);
      res := res || E'Staff ubah ansuran: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Staff ubah ansuran: ditolak (betul)\n'; end;
    begin perform public.give_advance(e5, 10, 'Tunai', null, 1);
      res := res || E'Staff beri advance: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Staff beri advance: ditolak (betul)\n'; end;
    reset role;

    -- ===== Owner syarikat B: tak boleh nampak / ubah syarikat A =====
    perform set_config('request.jwt.claims', json_build_object('sub', uB, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.advance_status(array[e5, e1, e3]);
    res := res || format(E'Owner B nampak advance A: %s (jangka 0)\n', n); if n <> 0 then gagal := gagal + 1; end if;
    select due, balance into dueV, bal from public.advance_dues(array[e5]);
    res := res || format(E'Owner B kena bayar E5: %s, baki %s (jangka 0, 0)\n', dueV, bal); if dueV <> 0 or bal <> 0 then gagal := gagal + 1; end if;
    begin perform public.change_advance_plan(a5, 1);
      res := res || E'Owner B ubah ansuran A: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || format(E'Owner B ubah ansuran A: ditolak (betul) — %s\n', sqlerrm); end;
    begin perform public.give_advance(e5, 10, 'Tunai', null, 2);
      res := res || E'Owner B beri advance kepada pekerja A: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || format(E'Owner B beri advance kepada pekerja A: ditolak (betul) — %s\n', sqlerrm); end;
    perform public.give_advance(eB, 40, 'Tunai', null, 2);
    select due into dueV from public.advance_dues(array[eB]);
    res := res || format(E'Owner B advance sendiri 40 / 2: kena bayar %s (jangka 20)\n', dueV); if dueV <> 20 then gagal := gagal + 1; end if;
    reset role;
    select due into dueV from public.advance_dues(array[e5]);   -- postgres: A tak berubah
    if dueV <> 75 then res := res || E'Ansuran A berubah selepas cubaan B (SALAH)\n'; gagal := gagal + 1; end if;

    -- ===== Pakej Percuma =====
    update public.businesses set plan = 'free', trial_ends_at = null where id = bizA;
    perform set_config('request.jwt.claims', json_build_object('sub', uO, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin perform public.give_advance(e5, 10, 'Tunai', null, 2);
      res := res || E'Percuma beri advance: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Percuma beri advance: ditolak (betul)\n'; end;
    begin perform public.change_advance_plan(a5, 10);
      res := res || E'Percuma ubah ansuran: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Percuma ubah ansuran: ditolak (betul)\n'; end;
    reset role;

    raise exception 'UNDO_UJIAN';
  exception when raise_exception then if sqlerrm <> 'UNDO_UJIAN' then raise; end if; end;
  raise exception E'\n===== HASIL UJIAN FASA 45 (semua dibatalkan) =====\n%\nGAGAL: % ujian', res, gagal;
end $$;
