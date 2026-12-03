-- Ujian Fasa 41: satu peranti aktif pada satu masa (log masuk baru ambil alih). Hasil keluar sebagai ralat "HASIL UJIAN".
do $$
declare res text := ''; gagal int := 0; n int; r text; ok boolean;
  biz uuid; o1 uuid; u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); u3 uuid := gen_random_uuid();
  A text := 'aaaaaaaaaaaaaaaa-devA'; B text := 'bbbbbbbbbbbbbbbb-devB'; C text := 'cccccccccccccccc-devC';
  i int;
begin
  insert into auth.users (id, email, aud, role) select x, 'uji-f41-' || substr(x::text, 1, 8) || '@example.com', 'authenticated', 'authenticated' from unnest(array[u1, u2, u3]) x;
  insert into public.businesses (name, plan) values ('UJI F41', 'business') returning id into biz;
  insert into public.outlets (business_id, name) values (biz, 'F41 1') returning id into o1;
  insert into public.staff_profiles (user_id, business_id, outlet_id, role) values (u1, biz, o1, 'owner'), (u2, biz, o1, 'staff'), (u3, biz, o1, 'staff');
  update public.device_lock_config set mode = 'enforce', max_devices = 1, allow_takeover = true;   -- Fasa 42 mematikan takeover secara asal; ujian ini menguji ciri itu

  -- 1. akaun sedia ada tanpa rekod: app dibuka (tiada takeover) -> peranti pertama jadi aktif
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.register_device(A, 'Fon A');
  res := res || format(E'akaun tanpa peranti aktif: buka app (tiada takeover) = %s (jangka ok): %s\n', r, case when r = 'ok' then 'OK' else 'GAGAL' end); if r <> 'ok' then gagal := gagal + 1; end if;
  -- 2. peranti B buka app tanpa log masuk -> disekat; A kekal sah; TIDAK ambil alih
  r := public.register_device(B, 'Fon B');
  res := res || format(E'peranti B buka app (tiada takeover) = %s (jangka blocked): %s\n', r, case when r = 'blocked' then 'OK' else 'GAGAL' end); if r <> 'blocked' then gagal := gagal + 1; end if;
  reset role;
  select public.device_allowed(u2, A) into ok; res := res || format(E'A masih aktif: %s\n', case when ok then 'OK' else 'GAGAL' end); if not ok then gagal := gagal + 1; end if;
  select public.device_allowed(u2, B) into ok; res := res || format(E'B tak aktif: %s\n', case when not ok then 'OK' else 'GAGAL' end); if ok then gagal := gagal + 1; end if;
  select count(*) into n from public.account_devices where user_id = u2;
  res := res || format(E'B direkod sebagai tak aktif (2 baris) = %s: %s\n', n, case when n = 2 then 'OK' else 'GAGAL' end); if n <> 2 then gagal := gagal + 1; end if;

  -- 3. B log masuk (takeover) -> B aktif, A disekat
  set local role authenticated;
  r := public.register_device(B, 'Fon B', true);
  res := res || format(E'B log masuk (takeover) = %s (jangka ok): %s\n', r, case when r = 'ok' then 'OK' else 'GAGAL' end); if r <> 'ok' then gagal := gagal + 1; end if;
  perform set_config('request.headers', json_build_object('x-device-id', B)::text, true);
  perform public.device_gate();
  res := res || E'gate: B lepas: OK\n';
  perform set_config('request.headers', json_build_object('x-device-id', A)::text, true);
  begin perform public.device_gate(); res := res || E'gate: A (lama) LEPAS (SALAH)\n'; gagal := gagal + 1;
  exception when sqlstate 'PGRST' then res := res || format(E'gate: A (lama) ditolak device_locked: %s\n', case when sqlerrm like '%device_locked%' then 'OK' else 'GAGAL' end); if sqlerrm not like '%device_locked%' then gagal := gagal + 1; end if; end;
  -- 4. A buka app semula (tiada takeover) -> TIDAK mencuri semula
  r := public.register_device(A, 'Fon A');
  res := res || format(E'A buka app semula (tiada takeover) = %s (jangka blocked): %s\n', r, case when r = 'blocked' then 'OK' else 'GAGAL' end); if r <> 'blocked' then gagal := gagal + 1; end if;
  -- 5. A log masuk semula (takeover) -> A aktif, B disekat
  r := public.register_device(A, 'Fon A', true);
  res := res || format(E'A log masuk semula = %s (jangka ok): %s\n', r, case when r = 'ok' then 'OK' else 'GAGAL' end); if r <> 'ok' then gagal := gagal + 1; end if;
  r := public.register_device(B, 'Fon B');
  res := res || format(E'B kini disekat = %s (jangka blocked): %s\n', r, case when r = 'blocked' then 'OK' else 'GAGAL' end); if r <> 'blocked' then gagal := gagal + 1; end if;
  -- tanpa header bila ada peranti aktif -> ditolak
  perform set_config('request.headers', '{}', true);
  begin perform public.device_gate(); res := res || E'gate: tanpa header bila ada peranti aktif LEPAS (SALAH)\n'; gagal := gagal + 1;
  exception when sqlstate 'PGRST' then res := res || E'gate: tanpa header bila ada peranti aktif ditolak: OK\n'; end;
  reset role;

  -- 6. pengasingan akaun: u3 guna ID peranti sama (A); takeover u3 tak ganggu u2
  perform set_config('request.jwt.claims', json_build_object('sub', u3, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.register_device(A, 'Fon A', true);
  reset role;
  res := res || format(E'u3 daftar ID sama = %s; u2 masih aktif di A: %s\n', r, case when r = 'ok' and public.device_allowed(u2, A) then 'OK' else 'GAGAL' end); if not (r = 'ok' and public.device_allowed(u2, A)) then gagal := gagal + 1; end if;

  -- 7. owner reset -> tiada peranti aktif -> sesiapa yang buka app dulu jadi aktif
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true);
  set local role authenticated; n := public.reset_devices(u2); reset role;
  res := res || format(E'owner reset: %s baris dipadam (jangka 2): %s\n', n, case when n = 2 then 'OK' else 'GAGAL' end); if n <> 2 then gagal := gagal + 1; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true);
  set local role authenticated; r := public.register_device(C, 'Fon C'); reset role;
  res := res || format(E'selepas reset: peranti C (tiada takeover) = %s (jangka ok): %s\n', r, case when r = 'ok' then 'OK' else 'GAGAL' end); if r <> 'ok' then gagal := gagal + 1; end if;

  -- 8. mod observe: takeover tetap tukar peranti aktif tapi tiada sekatan
  update public.device_lock_config set mode = 'observe';
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := public.register_device(A, 'Fon A', true);
  res := res || format(E'observe: A ambil alih = %s: %s\n', r, case when r = 'ok' then 'OK' else 'GAGAL' end); if r <> 'ok' then gagal := gagal + 1; end if;
  perform set_config('request.headers', json_build_object('x-device-id', C)::text, true);
  perform public.device_gate();
  reset role;
  res := res || E'observe: gate tak menyekat peranti C (tak aktif): OK\n';
  update public.device_lock_config set mode = 'enforce';

  -- 9. had 10 peranti tak aktif
  perform set_config('request.jwt.claims', json_build_object('sub', u3, 'role', 'authenticated')::text, true);
  set local role authenticated;
  for i in 1 .. 14 loop perform public.register_device('xxxxxxxxxxxxxxxx-' || lpad(i::text, 3, '0'), 'x'); end loop;
  reset role;
  select count(*) into n from public.account_devices where user_id = u3;
  res := res || format(E'14 peranti tak aktif: baris disimpan = %s (jangka <= 11): %s\n', n, case when n <= 11 then 'OK' else 'GAGAL' end); if n > 11 then gagal := gagal + 1; end if;
  select public.device_allowed(u3, A) into ok; res := res || format(E'peranti aktif (A) masih sah selepas banyak percubaan: %s\n', case when ok then 'OK' else 'GAGAL' end); if not ok then gagal := gagal + 1; end if;

  -- 10. had 2 peranti aktif: takeover ketiga menjatuhkan yang paling lama
  update public.device_lock_config set max_devices = 2;
  delete from public.account_devices where user_id = u1;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform public.register_device(A, 'a', true); perform public.register_device(B, 'b', true); perform public.register_device(C, 'c', true);
  reset role;
  res := res || format(E'had 2: A (paling lama) jatuh, B dan C aktif: %s\n', case when not public.device_allowed(u1, A) and public.device_allowed(u1, B) and public.device_allowed(u1, C) then 'OK' else 'GAGAL' end);
  if not (not public.device_allowed(u1, A) and public.device_allowed(u1, B) and public.device_allowed(u1, C)) then gagal := gagal + 1; end if;
  update public.device_lock_config set max_devices = 1;

  -- 11. data sedia ada (sebelum Fasa 41): peranti terakhir digunakan jadi aktif
  insert into public.account_devices (user_id, device_id, first_seen, last_seen, activated_at) values
    (u3, 'oooooooooooooooo-old1', now() - interval '9 days', now() - interval '8 days', null),
    (u3, 'oooooooooooooooo-old2', now() - interval '7 days', now() - interval '1 day', null);
  delete from public.account_devices where user_id = u3 and device_id not like 'oooooooooooooooo-old%';
  update public.account_devices d set activated_at = d.last_seen
   where (d.user_id, d.device_id) in (select distinct on (user_id) user_id, device_id from public.account_devices order by user_id, last_seen desc, device_id);
  res := res || format(E'backfill: old2 (guna terakhir) aktif, old1 tak aktif: %s\n', case when public.device_allowed(u3, 'oooooooooooooooo-old2') and not public.device_allowed(u3, 'oooooooooooooooo-old1') then 'OK' else 'GAGAL' end);
  if not (public.device_allowed(u3, 'oooooooooooooooo-old2') and not public.device_allowed(u3, 'oooooooooooooooo-old1')) then gagal := gagal + 1; end if;

  -- 12. sekatan akses jadual/fungsi kekal
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform count(*) from public.account_devices; res := res || E'account_devices boleh dibaca terus (SALAH)\n'; gagal := gagal + 1;
  exception when insufficient_privilege then res := res || E'account_devices tak boleh dibaca terus: OK\n'; end;
  reset role;

  raise exception E'HASIL UJIAN (% gagal)\n%', gagal, res;
end $$;
