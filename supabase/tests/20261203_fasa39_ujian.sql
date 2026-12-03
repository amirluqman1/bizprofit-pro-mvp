-- Ujian Fasa 39: kunci peranti. Hasil keluar sebagai ralat "HASIL UJIAN".
-- Syarikat A: owner oA, admin aA (outlet 1), manager mA, staff sA (outlet 1), staff sA2 (outlet 2). Syarikat B: owner oB, staff sB.
do $$
declare res text := ''; gagal int := 0; n int; r text; ok boolean;
  bizA uuid; bizB uuid; o1 uuid; o2 uuid; oB1 uuid;
  oA uuid := gen_random_uuid(); aA uuid := gen_random_uuid(); mA uuid := gen_random_uuid();
  sA uuid := gen_random_uuid(); sA2 uuid := gen_random_uuid(); oB uuid := gen_random_uuid(); sB uuid := gen_random_uuid();
  D1 text := 'aaaaaaaaaaaaaaaa-dev1'; D2 text := 'bbbbbbbbbbbbbbbb-dev2'; D3 text := 'cccccccccccccccc-dev3';
begin
  begin
    insert into auth.users (id, email, aud, role)
      select x, 'uji-f39-' || substr(x::text, 1, 8) || '@example.com', 'authenticated', 'authenticated' from unnest(array[oA, aA, mA, sA, sA2, oB, sB]) x;
    insert into public.businesses (name, plan) values ('UJI F39 A', 'business') returning id into bizA;
    insert into public.businesses (name, plan) values ('UJI F39 B', 'business') returning id into bizB;
    insert into public.outlets (business_id, name) values (bizA, 'F39 A1') returning id into o1;
    insert into public.outlets (business_id, name) values (bizA, 'F39 A2') returning id into o2;
    insert into public.outlets (business_id, name) values (bizB, 'F39 B1') returning id into oB1;
    insert into public.staff_profiles (user_id, business_id, outlet_id, role) values
      (oA, bizA, o1, 'owner'), (aA, bizA, o1, 'admin'), (mA, bizA, o1, 'manager'), (sA, bizA, o1, 'staff'),
      (sA2, bizA, o2, 'staff'), (oB, bizB, oB1, 'owner'), (sB, bizB, oB1, 'staff');
    reset role;
  end;

  -- ===== Mod observe: merekod tanpa menyekat =====
  perform set_config('request.jwt.claims', json_build_object('sub', sA, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.register_device(D1, 'Telefon A');
  res := res || format(E'observe: peranti pertama %s (jangka ok): %s\n', r, case when r = 'ok' then 'OK' else 'GAGAL' end);
  if r <> 'ok' then gagal := gagal + 1; end if;
  r := public.register_device(D2, 'Telefon B');
  res := res || format(E'observe: peranti kedua %s (jangka ok, direkod): %s\n', r, case when r = 'ok' then 'OK' else 'GAGAL' end);
  if r <> 'ok' then gagal := gagal + 1; end if;
  perform public.device_gate();
  res := res || E'observe: device_gate tak menolak: OK\n';
  reset role;
  select count(*) into n from public.account_devices where user_id = sA;
  res := res || format(E'observe: 2 peranti direkod = %s: %s\n', n, case when n = 2 then 'OK' else 'GAGAL' end);
  if n <> 2 then gagal := gagal + 1; end if;

  -- ===== Mod enforce =====
  update public.device_lock_config set mode = 'enforce';
  -- D1 (paling lama) dibenarkan, D2 disekat
  select public.device_allowed(sA, D1) into ok; res := res || format(E'enforce: peranti pertama dibenarkan: %s\n', case when ok then 'OK' else 'GAGAL' end); if not ok then gagal := gagal + 1; end if;
  select public.device_allowed(sA, D2) into ok; res := res || format(E'enforce: peranti kedua (lebihan masa observe) disekat: %s\n', case when not ok then 'OK' else 'GAGAL' end); if ok then gagal := gagal + 1; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', sA, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform set_config('request.headers', json_build_object('x-device-id', D1)::text, true);
  perform public.device_gate();
  res := res || E'gate: peranti dibenarkan lepas: OK\n';
  perform set_config('request.headers', json_build_object('x-device-id', D2)::text, true);
  begin perform public.device_gate(); res := res || E'gate: peranti disekat LEPAS (SALAH)\n'; gagal := gagal + 1;
  exception when sqlstate 'PGRST' then
    res := res || format(E'gate: peranti disekat ditolak dengan PGRST + device_locked: %s\n', case when sqlerrm like '%device_locked%' then 'OK' else 'GAGAL' end);
    if sqlerrm not like '%device_locked%' then gagal := gagal + 1; end if;
  end;
  perform set_config('request.headers', json_build_object('x-device-id', D3)::text, true);
  begin perform public.device_gate(); res := res || E'gate: peranti tak berdaftar bila penuh LEPAS (SALAH)\n'; gagal := gagal + 1;
  exception when sqlstate 'PGRST' then res := res || E'gate: peranti tak berdaftar bila slot penuh ditolak: OK\n'; end;
  perform set_config('request.headers', '{}', true);
  begin perform public.device_gate(); res := res || E'gate: tanpa header (akaun ada peranti) LEPAS (SALAH)\n'; gagal := gagal + 1;
  exception when sqlstate 'PGRST' then res := res || E'gate: tanpa header bila akaun ada peranti ditolak: OK\n'; end;
  r := public.register_device(D3, 'Telefon C');
  res := res || format(E'register: peranti ketiga bila penuh = %s (jangka blocked): %s\n', r, case when r = 'blocked' then 'OK' else 'GAGAL' end); if r <> 'blocked' then gagal := gagal + 1; end if;
  r := public.register_device(D2, 'Telefon B');
  res := res || format(E'register: peranti kedua (lebihan) = %s (jangka blocked): %s\n', r, case when r = 'blocked' then 'OK' else 'GAGAL' end); if r <> 'blocked' then gagal := gagal + 1; end if;
  r := public.register_device(D1, 'Telefon A');
  res := res || format(E'register: peranti sah daftar semula = %s: %s\n', r, case when r = 'ok' then 'OK' else 'GAGAL' end); if r <> 'ok' then gagal := gagal + 1; end if;
  begin perform public.register_device('pendek', null); res := res || E'register: ID terlalu pendek DITERIMA (SALAH)\n'; gagal := gagal + 1;
  exception when others then res := res || E'register: ID terlalu pendek ditolak: OK\n'; end;
  reset role;
  select count(*) into n from public.account_devices where user_id = sA;
  res := res || format(E'enforce: peranti disekat direkod sebagai tak aktif (jumlah 3, sejak Fasa 41) = %s: %s\n', n, case when n = 3 then 'OK' else 'GAGAL' end); if n <> 3 then gagal := gagal + 1; end if;

  -- akaun tanpa peranti + tanpa header: ada ruang, lepas
  perform set_config('request.jwt.claims', json_build_object('sub', mA, 'role', 'authenticated')::text, true);
  set local role authenticated; perform set_config('request.headers', '{}', true);
  perform public.device_gate();
  res := res || E'gate: akaun baru tanpa peranti & tanpa header lepas (ada ruang): OK\n';
  -- anon, service_role, sub tak sah (fail-open) lepas
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true); perform public.device_gate();
  perform set_config('request.jwt.claims', json_build_object('sub', sA, 'role', 'service_role')::text, true); perform public.device_gate();
  perform set_config('request.jwt.claims', json_build_object('sub', 'bukan-uuid', 'role', 'authenticated')::text, true); perform public.device_gate();
  perform set_config('request.jwt.claims', '', true); perform public.device_gate();
  res := res || E'gate: anon, service_role, sub rosak, tiada claim: lepas: OK\n';
  reset role;

  -- ===== Akses jadual langsung disekat =====
  perform set_config('request.jwt.claims', json_build_object('sub', oA, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform count(*) from public.account_devices; res := res || E'jadual account_devices boleh dibaca terus (SALAH)\n'; gagal := gagal + 1;
  exception when insufficient_privilege then res := res || E'owner tak boleh baca account_devices terus: OK\n'; end;
  begin update public.device_lock_config set mode = 'observe'; res := res || E'owner boleh ubah device_lock_config (SALAH)\n'; gagal := gagal + 1;
  exception when insufficient_privilege then res := res || E'owner tak boleh ubah device_lock_config: OK\n'; end;
  begin perform public.device_allowed(sA, D1); res := res || E'device_allowed boleh dipanggil terus (SALAH)\n'; gagal := gagal + 1;
  exception when insufficient_privilege then res := res || E'device_allowed tak boleh dipanggil pengguna: OK\n'; end;

  -- ===== list_devices ikut peranan =====
  select count(*) into n from public.list_devices();
  res := res || format(E'owner A nampak baris syarikatnya = %s (5 akaun + peranti sA 3 = jangka 7): %s\n', n, case when n = 7 then 'OK' else 'GAGAL' end); if n <> 7 then gagal := gagal + 1; end if;
  select count(*) into n from public.list_devices() where user_id in (oB, sB);
  res := res || format(E'owner A tak nampak syarikat B = %s: %s\n', n, case when n = 0 then 'OK' else 'GAGAL' end); if n <> 0 then gagal := gagal + 1; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', aA, 'role', 'authenticated')::text, true);
  select count(distinct user_id) into n from public.list_devices();
  res := res || format(E'admin outlet 1 nampak %s akaun (manager+staf outlet 1 = 2): %s\n', n, case when n = 2 then 'OK' else 'GAGAL' end); if n <> 2 then gagal := gagal + 1; end if;
  select count(*) into n from public.list_devices() where user_id in (oA, aA, sA2);
  res := res || format(E'admin tak nampak owner, diri sendiri, outlet lain = %s: %s\n', n, case when n = 0 then 'OK' else 'GAGAL' end); if n <> 0 then gagal := gagal + 1; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', mA, 'role', 'authenticated')::text, true);
  select count(*) into n from public.list_devices();
  res := res || format(E'manager nampak %s baris (jangka 0): %s\n', n, case when n = 0 then 'OK' else 'GAGAL' end); if n <> 0 then gagal := gagal + 1; end if;
  begin perform public.reset_devices(sA); res := res || E'manager boleh reset (SALAH)\n'; gagal := gagal + 1;
  exception when others then res := res || E'manager tak boleh reset: OK\n'; end;
  perform set_config('request.jwt.claims', json_build_object('sub', sA, 'role', 'authenticated')::text, true);
  begin perform public.reset_devices(sA); res := res || E'staf reset sendiri (SALAH)\n'; gagal := gagal + 1;
  exception when others then res := res || E'staf tak boleh reset peranti sendiri: OK\n'; end;

  -- ===== reset =====
  perform set_config('request.jwt.claims', json_build_object('sub', oB, 'role', 'authenticated')::text, true);
  begin perform public.reset_devices(sA); res := res || E'owner syarikat B reset staf syarikat A (SALAH)\n'; gagal := gagal + 1;
  exception when others then res := res || E'owner syarikat B tak boleh reset staf syarikat A: OK\n'; end;
  perform set_config('request.jwt.claims', json_build_object('sub', aA, 'role', 'authenticated')::text, true);
  begin perform public.reset_devices(sA2); res := res || E'admin reset staf outlet lain (SALAH)\n'; gagal := gagal + 1;
  exception when others then res := res || E'admin tak boleh reset staf outlet lain: OK\n'; end;
  begin perform public.reset_devices(aA); res := res || E'admin reset diri sendiri (SALAH)\n'; gagal := gagal + 1;
  exception when others then res := res || E'admin tak boleh reset diri sendiri: OK\n'; end;
  begin perform public.reset_devices(oA); res := res || E'admin reset owner (SALAH)\n'; gagal := gagal + 1;
  exception when others then res := res || E'admin tak boleh reset owner: OK\n'; end;
  n := public.reset_devices(sA, D1);
  res := res || format(E'admin reset satu peranti staf outlet sendiri = %s dipadam: %s\n', n, case when n = 1 then 'OK' else 'GAGAL' end); if n <> 1 then gagal := gagal + 1; end if;
  -- selepas D1 dipadam, D2 jadi yang paling lama -> dibenarkan; D3 baru disekat
  reset role;
  select public.device_allowed(sA, D2) into ok; res := res || format(E'selepas padam D1, D2 menjadi peranti sah: %s\n', case when ok then 'OK' else 'GAGAL' end); if not ok then gagal := gagal + 1; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', oA, 'role', 'authenticated')::text, true);
  set local role authenticated;
  n := public.reset_devices(sA);
  res := res || format(E'owner reset semua peranti staf = %s dipadam (jangka 2): %s\n', n, case when n = 2 then 'OK' else 'GAGAL' end); if n <> 2 then gagal := gagal + 1; end if;
  n := public.reset_devices(aA);
  res := res || E'owner reset admin: OK\n';
  perform public.reset_devices(oA);
  res := res || E'owner reset diri sendiri: OK\n';
  perform set_config('request.jwt.claims', json_build_object('sub', sA, 'role', 'authenticated')::text, true);
  r := public.register_device(D3, 'Telefon C');
  res := res || format(E'selepas reset, peranti baru dapat daftar = %s: %s\n', r, case when r = 'ok' then 'OK' else 'GAGAL' end); if r <> 'ok' then gagal := gagal + 1; end if;
  reset role;

  -- ===== had 2 peranti =====
  update public.device_lock_config set max_devices = 2;
  perform set_config('request.jwt.claims', json_build_object('sub', sA, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.register_device(D1, 'A'); res := res || format(E'had 2: peranti ke-2 = %s: %s\n', r, case when r = 'ok' then 'OK' else 'GAGAL' end); if r <> 'ok' then gagal := gagal + 1; end if;
  r := public.register_device(D2, 'B'); res := res || format(E'had 2: peranti ke-3 = %s (jangka blocked): %s\n', r, case when r = 'blocked' then 'OK' else 'GAGAL' end); if r <> 'blocked' then gagal := gagal + 1; end if;
  reset role;

  -- ===== pengasingan syarikat: peranti sama (D1) pada akaun syarikat lain tak berkaitan =====
  update public.device_lock_config set max_devices = 1;
  perform set_config('request.jwt.claims', json_build_object('sub', sB, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.register_device(D1, 'B'); res := res || format(E'akaun syarikat B boleh daftar ID peranti sama dengan akaun A = %s: %s\n', r, case when r = 'ok' then 'OK' else 'GAGAL' end); if r <> 'ok' then gagal := gagal + 1; end if;
  reset role;

  raise exception E'HASIL UJIAN (% gagal)\n%', gagal, res;
end $$;
