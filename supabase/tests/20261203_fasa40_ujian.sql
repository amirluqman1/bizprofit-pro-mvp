-- Ujian Fasa 40: gantung akaun lebihan bila pakej turun. Hasil keluar sebagai ralat "HASIL UJIAN".
-- Syarikat P (pro): owner + s1..s4 (s1 paling lama). Syarikat Q (pro) untuk pengasingan. Syarikat B (business).
do $$
declare res text := ''; gagal int := 0; n int; n2 int; ok boolean; txt text;
  bizP uuid; bizQ uuid; bizB uuid; oP uuid; oQ uuid; oB uuid;
  own uuid := gen_random_uuid(); s1 uuid := gen_random_uuid(); s2 uuid := gen_random_uuid(); s3 uuid := gen_random_uuid(); s4 uuid := gen_random_uuid();
  adm uuid := gen_random_uuid(); ownQ uuid := gen_random_uuid(); sQ uuid := gen_random_uuid(); ownB uuid := gen_random_uuid(); bB uuid := gen_random_uuid(); lone uuid := gen_random_uuid();
  today_kl timestamptz := date_trunc('day', now() at time zone 'Asia/Kuala_Lumpur') at time zone 'Asia/Kuala_Lumpur';
  u uuid;
begin
  insert into auth.users (id, email, aud, role)
    select x, 'uji-f40-' || substr(x::text, 1, 8) || '@example.com', 'authenticated', 'authenticated' from unnest(array[own, s1, s2, s3, s4, adm, ownQ, sQ, ownB, bB, lone]) x;
  insert into public.businesses (name, plan, plan_until, trial_ends_at) values ('UJI F40 P', 'pro', now() + interval '10 days', null) returning id into bizP;
  insert into public.businesses (name, plan, plan_until, trial_ends_at) values ('UJI F40 Q', 'pro', now() + interval '10 days', null) returning id into bizQ;
  insert into public.businesses (name, plan, trial_ends_at) values ('UJI F40 B', 'business', null) returning id into bizB;
  insert into public.outlets (business_id, name) values (bizP, 'F40 P1') returning id into oP;
  insert into public.outlets (business_id, name) values (bizQ, 'F40 Q1') returning id into oQ;
  insert into public.outlets (business_id, name) values (bizB, 'F40 B1') returning id into oB;
  -- owner didaftar PALING AKHIR (created_at terbaru) untuk uji owner tetap diutamakan
  insert into public.staff_profiles (user_id, business_id, outlet_id, role, created_at) values
    (s1, bizP, oP, 'staff', now() - interval '50 days'), (s2, bizP, oP, 'staff', now() - interval '40 days'),
    (s3, bizP, oP, 'staff', now() - interval '30 days'), (s4, bizP, oP, 'manager', now() - interval '20 days'),
    (own, bizP, oP, 'owner', now() - interval '1 day'),
    (ownQ, bizQ, oQ, 'owner', now() - interval '60 days'), (sQ, bizQ, oQ, 'staff', now() - interval '59 days'),
    (ownB, bizB, oB, 'owner', now() - interval '60 days'), (bB, bizB, oB, 'staff', now() - interval '59 days');

  -- ===== Pakej aktif: semua aktif =====
  select count(*) into n from public.staff_profiles s where s.business_id = bizP and public.account_active(s.user_id);
  res := res || format(E'Pro aktif, 5 akaun: %s aktif (jangka 5): %s\n', n, case when n = 5 then 'OK' else 'GAGAL' end); if n <> 5 then gagal := gagal + 1; end if;

  -- ===== Hari tamat (dalam tempoh tangguh): masih semua aktif =====
  update public.businesses set plan_until = today_kl + interval '1 second' where id = bizP;
  select count(*) into n from public.staff_profiles s where s.business_id = bizP and public.account_active(s.user_id);
  res := res || format(E'Tamat hari ini (waktu KL), belum lepas hari: %s aktif (jangka 5): %s\n', n, case when n = 5 then 'OK' else 'GAGAL' end); if n <> 5 then gagal := gagal + 1; end if;

  -- ===== Hari selepas tamat: Free (had 2) -> owner + akaun paling lama =====
  update public.businesses set plan_until = today_kl - interval '1 second' where id = bizP;
  select count(*) into n from public.staff_profiles s where s.business_id = bizP and public.account_active(s.user_id);
  res := res || format(E'Selepas hari tamat: %s aktif (jangka 2): %s\n', n, case when n = 2 then 'OK' else 'GAGAL' end); if n <> 2 then gagal := gagal + 1; end if;
  res := res || format(E'owner kekal aktif walau created_at terbaru: %s\n', case when public.account_active(own) then 'OK' else 'GAGAL' end); if not public.account_active(own) then gagal := gagal + 1; end if;
  res := res || format(E'akaun paling lama (s1) aktif: %s\n', case when public.account_active(s1) then 'OK' else 'GAGAL' end); if not public.account_active(s1) then gagal := gagal + 1; end if;
  foreach u in array array[s2, s3, s4] loop
    if public.account_active(u) then res := res || E'akaun lebihan masih aktif (SALAH)\n'; gagal := gagal + 1; end if;
  end loop;
  res := res || E's2, s3, s4 digantung: OK\n';
  select count(*) into n from public.staff_profiles where business_id = bizP;
  res := res || format(E'akaun TIDAK dipadam (%s kekal): %s\n', n, case when n = 5 then 'OK' else 'GAGAL' end); if n <> 5 then gagal := gagal + 1; end if;

  -- ===== device_gate: digantung ditolak; aktif lepas =====
  perform set_config('request.jwt.claims', json_build_object('sub', s2, 'role', 'authenticated')::text, true);
  set local role authenticated; perform set_config('request.headers', '{}', true);
  begin perform public.device_gate(); res := res || E'gate: akaun digantung LEPAS (SALAH)\n'; gagal := gagal + 1;
  exception when sqlstate 'PGRST' then
    res := res || format(E'gate: akaun digantung ditolak PGRST account_suspended (mod observe pun): %s\n', case when sqlerrm like '%account_suspended%' then 'OK' else 'GAGAL' end);
    if sqlerrm not like '%account_suspended%' then gagal := gagal + 1; end if;
  end;
  perform set_config('request.jwt.claims', json_build_object('sub', s1, 'role', 'authenticated')::text, true);
  perform public.device_gate(); res := res || E'gate: akaun aktif lepas: OK\n';
  perform set_config('request.jwt.claims', json_build_object('sub', own, 'role', 'authenticated')::text, true);
  perform public.device_gate(); res := res || E'gate: owner lepas: OK\n';
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true); perform public.device_gate();
  perform set_config('request.jwt.claims', json_build_object('sub', s2, 'role', 'service_role')::text, true); perform public.device_gate();
  perform set_config('request.jwt.claims', json_build_object('sub', lone, 'role', 'authenticated')::text, true); perform public.device_gate();
  res := res || E'gate: anon, service_role, akaun tanpa profil: lepas: OK\n';
  reset role;

  -- ===== Owner tukar siapa kekal aktif =====
  perform set_config('request.jwt.claims', json_build_object('sub', own, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.set_account_kept(s4, true);
  reset role;
  res := res || format(E'owner tanda s4 kekal aktif -> s4 aktif: %s\n', case when public.account_active(s4) then 'OK' else 'GAGAL' end); if not public.account_active(s4) then gagal := gagal + 1; end if;
  res := res || format(E'  dan s1 (paling lama) kini digantung: %s\n', case when not public.account_active(s1) then 'OK' else 'GAGAL' end); if public.account_active(s1) then gagal := gagal + 1; end if;
  res := res || format(E'  owner masih aktif: %s\n', case when public.account_active(own) then 'OK' else 'GAGAL' end); if not public.account_active(own) then gagal := gagal + 1; end if;
  set local role authenticated;
  select count(*) filter (where active), count(*) into n, n2 from (select * from public.account_status()) x;
  if n2 <> 5 then gagal := gagal + 1; res := res || E'account_status bukan 5 baris (GAGAL)\n'; end if;
  res := res || format(E'account_status owner: 5 baris, 2 aktif (n aktif=%s): %s\n', n, case when n = 2 then 'OK' else 'GAGAL' end); if n <> 2 then gagal := gagal + 1; end if;
  perform public.set_account_kept(s4, false);
  reset role;
  res := res || format(E'nyahtanda s4 -> s1 aktif semula: %s\n', case when public.account_active(s1) and not public.account_active(s4) then 'OK' else 'GAGAL' end); if not (public.account_active(s1) and not public.account_active(s4)) then gagal := gagal + 1; end if;

  -- ===== Sekatan siapa boleh tukar =====
  perform set_config('request.jwt.claims', json_build_object('sub', s1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform public.set_account_kept(s3, true); res := res || E'staf tanda kekal aktif (SALAH)\n'; gagal := gagal + 1;
  exception when others then res := res || E'staf tak boleh tanda kekal aktif: OK\n'; end;
  select count(*) into n from public.account_status();
  res := res || format(E'staf tak nampak account_status (%s baris): %s\n', n, case when n = 0 then 'OK' else 'GAGAL' end); if n <> 0 then gagal := gagal + 1; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ownQ, 'role', 'authenticated')::text, true);
  begin perform public.set_account_kept(s3, true); res := res || E'owner syarikat Q tanda akaun syarikat P (SALAH)\n'; gagal := gagal + 1;
  exception when others then res := res || E'owner syarikat Q tak boleh tanda akaun syarikat P: OK\n'; end;
  select count(*) into n from public.account_status() where user_id in (own, s1, s2, s3, s4);
  res := res || format(E'owner Q tak nampak status akaun P (%s): %s\n', n, case when n = 0 then 'OK' else 'GAGAL' end); if n <> 0 then gagal := gagal + 1; end if;
  begin perform count(*) from public.account_keep; res := res || E'jadual account_keep boleh dibaca terus (SALAH)\n'; gagal := gagal + 1;
  exception when insufficient_privilege then res := res || E'account_keep tak boleh dibaca terus: OK\n'; end;
  begin perform public.account_active(s1); res := res || E'account_active boleh dipanggil pengguna (SALAH)\n'; gagal := gagal + 1;
  exception when insufficient_privilege then res := res || E'account_active tak boleh dipanggil pengguna: OK\n'; end;
  reset role;

  -- ===== Pengasingan: syarikat Q (Pro aktif) dan B (Business) tak terjejas =====
  res := res || format(E'syarikat Q (Pro aktif, 2 akaun) semua aktif: %s\n', case when public.account_active(ownQ) and public.account_active(sQ) then 'OK' else 'GAGAL' end); if not (public.account_active(ownQ) and public.account_active(sQ)) then gagal := gagal + 1; end if;
  res := res || format(E'syarikat B (Business) semua aktif: %s\n', case when public.account_active(ownB) and public.account_active(bB) then 'OK' else 'GAGAL' end); if not (public.account_active(ownB) and public.account_active(bB)) then gagal := gagal + 1; end if;

  -- ===== Bayar -> buka semula automatik =====
  update public.businesses set plan_until = now() + interval '30 days' where id = bizP;
  select count(*) into n from public.staff_profiles s where s.business_id = bizP and public.account_active(s.user_id);
  res := res || format(E'Selepas bayar (plan_until dilanjut): %s aktif (jangka 5): %s\n', n, case when n = 5 then 'OK' else 'GAGAL' end); if n <> 5 then gagal := gagal + 1; end if;
  update public.businesses set plan = 'free', plan_until = null where id = bizP;
  select count(*) into n from public.staff_profiles s where s.business_id = bizP and public.account_active(s.user_id);
  res := res || format(E'Turun terus ke Free (plan=free, tiada percubaan): %s aktif (jangka 2): %s\n', n, case when n = 2 then 'OK' else 'GAGAL' end); if n <> 2 then gagal := gagal + 1; end if;
  update public.businesses set plan = 'business' where id = bizP;
  select count(*) into n from public.staff_profiles s where s.business_id = bizP and public.account_active(s.user_id);
  res := res || format(E'Naik ke Business: %s aktif (jangka 5): %s\n', n, case when n = 5 then 'OK' else 'GAGAL' end); if n <> 5 then gagal := gagal + 1; end if;

  -- ===== Percubaan 30 hari =====
  update public.businesses set plan = 'free', plan_until = null, trial_ends_at = today_kl + interval '1 second' where id = bizP;
  select count(*) into n from public.staff_profiles s where s.business_id = bizP and public.account_active(s.user_id);
  res := res || format(E'Percubaan tamat hari ini (tangguh): %s aktif (jangka 5): %s\n', n, case when n = 5 then 'OK' else 'GAGAL' end); if n <> 5 then gagal := gagal + 1; end if;
  update public.businesses set trial_ends_at = today_kl - interval '1 second' where id = bizP;
  select count(*) into n from public.staff_profiles s where s.business_id = bizP and public.account_active(s.user_id);
  res := res || format(E'Percubaan tamat semalam: %s aktif (jangka 2): %s\n', n, case when n = 2 then 'OK' else 'GAGAL' end); if n <> 2 then gagal := gagal + 1; end if;

  -- ===== Dua owner melebihi had: dihad ikut created_at =====
  update public.businesses set plan_until = null, trial_ends_at = null where id = bizP;
  update public.staff_profiles set role = 'owner' where user_id in (s1, s2, s3);
  select count(*) into n from public.staff_profiles s where s.business_id = bizP and public.account_active(s.user_id);
  res := res || format(E'4 owner di Free (had 2): %s aktif (jangka 2): %s\n', n, case when n = 2 then 'OK' else 'GAGAL' end); if n <> 2 then gagal := gagal + 1; end if;

  raise exception E'HASIL UJIAN (% gagal)\n%', gagal, res;
end $$;
