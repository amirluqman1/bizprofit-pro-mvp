-- Ujian Fasa 42: takeover dimatikan (ketat). Hasil keluar sebagai ralat "HASIL UJIAN".
do $$
declare res text := ''; gagal int := 0; r text; n int;
  biz uuid; o1 uuid; u1 uuid := gen_random_uuid(); uS uuid := gen_random_uuid();
  A text := 'aaaaaaaaaaaaaaaa-devA'; B text := 'bbbbbbbbbbbbbbbb-devB';
begin
  insert into auth.users (id, email, aud, role) select x, 'uji-f42-' || substr(x::text, 1, 8) || '@example.com', 'authenticated', 'authenticated' from unnest(array[u1, uS]) x;
  insert into public.businesses (name, plan) values ('UJI F42', 'business') returning id into biz;
  insert into public.outlets (business_id, name) values (biz, 'F42 1') returning id into o1;
  insert into public.staff_profiles (user_id, business_id, outlet_id, role) values (u1, biz, o1, 'owner'), (uS, biz, o1, 'staff');
  update public.device_lock_config set mode = 'enforce', max_devices = 1;
  select allow_takeover into strict n from (select case when allow_takeover then 1 else 0 end allow_takeover from public.device_lock_config) x;
  res := res || format(E'allow_takeover asal = false: %s\n', case when n = 0 then 'OK' else 'GAGAL' end); if n <> 0 then gagal := gagal + 1; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.register_device(A, 'Fon A', true);
  res := res || format(E'peranti pertama (takeover diminta) = %s (jangka ok, aktif sebab ada ruang): %s\n', r, case when r = 'ok' then 'OK' else 'GAGAL' end); if r <> 'ok' then gagal := gagal + 1; end if;
  r := public.register_device(B, 'Fon B', true);
  res := res || format(E'B log masuk dengan takeover = %s (jangka blocked): %s\n', r, case when r = 'blocked' then 'OK' else 'GAGAL' end); if r <> 'blocked' then gagal := gagal + 1; end if;
  r := public.register_device(B, 'Fon B', true);
  res := res || format(E'B cuba lagi = %s (jangka blocked): %s\n', r, case when r = 'blocked' then 'OK' else 'GAGAL' end); if r <> 'blocked' then gagal := gagal + 1; end if;
  perform set_config('request.headers', json_build_object('x-device-id', A)::text, true);
  perform public.device_gate();
  res := res || E'A masih sah (gate lepas): OK\n';
  perform set_config('request.headers', json_build_object('x-device-id', B)::text, true);
  begin perform public.device_gate(); res := res || E'B LEPAS (SALAH)\n'; gagal := gagal + 1;
  exception when sqlstate 'PGRST' then res := res || E'B ditolak gate device_locked: OK\n'; end;
  reset role;

  -- owner reset (staf tukar fon): peranti pertama yang buka app selepas itu jadi aktif
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true);
  set local role authenticated; n := public.reset_devices(uS); reset role;
  res := res || format(E'owner reset: %s baris dipadam (jangka 2: A + B): %s\n', n, case when n = 2 then 'OK' else 'GAGAL' end); if n <> 2 then gagal := gagal + 1; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.register_device(B, 'Fon B baru');
  res := res || format(E'selepas reset: B daftar = %s (jangka ok): %s\n', r, case when r = 'ok' then 'OK' else 'GAGAL' end); if r <> 'ok' then gagal := gagal + 1; end if;
  r := public.register_device(A, 'Fon A lama', true);
  res := res || format(E'A (lama) cuba ambil alih = %s (jangka blocked): %s\n', r, case when r = 'blocked' then 'OK' else 'GAGAL' end); if r <> 'blocked' then gagal := gagal + 1; end if;
  reset role;

  -- suis boleh dihidupkan semula tanpa migration
  update public.device_lock_config set allow_takeover = true;
  perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.register_device(A, 'Fon A lama', true);
  res := res || format(E'allow_takeover = true: A ambil alih = %s (jangka ok): %s\n', r, case when r = 'ok' then 'OK' else 'GAGAL' end); if r <> 'ok' then gagal := gagal + 1; end if;
  reset role;
  raise exception E'HASIL UJIAN (% gagal)\n%', gagal, res;
end $$;
