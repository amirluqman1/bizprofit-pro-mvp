-- Ujian Fasa 44: PIN POS setiap orang. Semua dibatalkan; hasil keluar sebagai ralat "HASIL UJIAN".
-- Syarikat A: owner, admin outlet1, manager outlet1, manager outlet2, staf outlet1, staf outlet2. Syarikat B: owner, manager.
create function pg_temp.ln(lbl text, ok boolean) returns text language sql as $$ select case when ok then 'OK' else 'GAGAL' end || ' | ' || lbl || E'\n' $$;
create function pg_temp.as_(u uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); end $$;
create function pg_temp.fails(f text, variadic a text[] default '{}') returns boolean language plpgsql as $$ begin execute f; return false; exception when others then return true; end $$;
do $$
declare res text := ''; j jsonb; n int; ok boolean; i int;
  uO uuid := gen_random_uuid(); uAd uuid := gen_random_uuid(); uM uuid := gen_random_uuid(); uM2 uuid := gen_random_uuid();
  uS uuid := gen_random_uuid(); uS2 uuid := gen_random_uuid(); uB uuid := gen_random_uuid(); uBm uuid := gen_random_uuid();
  bizA uuid; bizB uuid; out1 uuid; out2 uuid; outB uuid; v1 int;
begin
  insert into auth.users (id, email, aud, role) select u, 'uji-f44-' || n_ || '@example.com', 'authenticated', 'authenticated'
    from (values (uO, 'o'), (uAd, 'ad'), (uM, 'm'), (uM2, 'm2'), (uS, 's'), (uS2, 's2'), (uB, 'b'), (uBm, 'bm')) v(u, n_);
  insert into public.businesses (name, plan, trial_ends_at) values ('UJI F44 A', 'business', null) returning id into bizA;
  insert into public.businesses (name, plan, trial_ends_at) values ('UJI F44 B', 'business', null) returning id into bizB;
  insert into public.outlets (business_id, name) values (bizA, 'A1') returning id into out1;
  insert into public.outlets (business_id, name) values (bizA, 'A2') returning id into out2;
  insert into public.outlets (business_id, name) values (bizB, 'B1') returning id into outB;
  insert into public.staff_profiles (user_id, business_id, outlet_id, role) values
    (uO, bizA, out1, 'owner'), (uAd, bizA, out1, 'admin'), (uM, bizA, out1, 'manager'), (uM2, bizA, out2, 'manager'),
    (uS, bizA, out1, 'staff'), (uS2, bizA, out2, 'staff'), (uB, bizB, outB, 'owner'), (uBm, bizB, outB, 'manager');

  -- ===== Tetapan: owner sahaja =====
  perform pg_temp.as_(uS); set local role authenticated;
  j := public.get_pos_pin_config();
  res := res || pg_temp.ln('tiada baris: semua suis mati, belum ada PIN sendiri', not (j->>'lock_enabled')::boolean and not (j->>'manager_enabled')::boolean and not (j->>'has_my_pin')::boolean);
  res := res || pg_temp.ln('staf tak boleh ubah tetapan', pg_temp.fails($f$select public.set_pos_pin_config(true, true, 5)$f$));
  res := res || pg_temp.ln('staf tak boleh baca jadual terus', pg_temp.fails($f$select count(*) from public.pos_user_pins$f$) and pg_temp.fails($f$select count(*) from public.pos_pin_log$f$));
  reset role;
  perform pg_temp.as_(uAd); set local role authenticated;
  res := res || pg_temp.ln('admin tak boleh ubah tetapan', pg_temp.fails($f$select public.set_pos_pin_config(true, true, 5)$f$));
  reset role;
  perform pg_temp.as_(uO); set local role authenticated;
  res := res || pg_temp.ln('minit tak sah ditolak', pg_temp.fails($f$select public.set_pos_pin_config(true, true, 7)$f$));
  j := public.set_pos_pin_config(true, true, 10);
  res := res || pg_temp.ln('owner ubah tetapan', (j->>'lock_enabled')::boolean and (j->>'manager_enabled')::boolean and (j->>'lock_minutes')::int = 10);
  reset role;

  -- ===== PIN sendiri =====
  perform pg_temp.as_(uS); set local role authenticated;
  res := res || pg_temp.ln('PIN tak sah ditolak', pg_temp.fails($f$select public.set_my_pin('123')$f$) and pg_temp.fails($f$select public.set_my_pin('12345')$f$)
    and pg_temp.fails($f$select public.set_my_pin('abcd')$f$) and pg_temp.fails($f$select public.set_my_pin(null)$f$));
  j := public.set_my_pin('1111');
  res := res || pg_temp.ln('staf tetap PIN sendiri', (j->>'has_my_pin')::boolean and (j->>'version')::int = 1 and not (j::text like '%hash%'));
  res := res || pg_temp.ln('tukar PIN tanpa PIN semasa ditolak', pg_temp.fails($f$select public.set_my_pin('2222')$f$));
  res := res || pg_temp.ln('tukar PIN dengan PIN semasa salah ditolak', pg_temp.fails($f$select public.set_my_pin('2222', '0000')$f$));
  j := public.set_my_pin('2222', '1111');
  res := res || pg_temp.ln('tukar PIN dengan PIN semasa betul: versi naik', (j->>'version')::int = 2);
  reset role;
  select (pin_hash like '$2%' and pin_hash <> '2222') into ok from public.pos_user_pins where user_id = uS;
  res := res || pg_temp.ln('PIN disimpan sebagai hash bcrypt', ok);
  -- PIN orang lain: uM, uM2, uAd, uO, uS2, syarikat B
  perform pg_temp.as_(uM); set local role authenticated; perform public.set_my_pin('3333'); reset role;
  perform pg_temp.as_(uM2); set local role authenticated; perform public.set_my_pin('4444'); reset role;
  perform pg_temp.as_(uAd); set local role authenticated; perform public.set_my_pin('5555'); reset role;
  perform pg_temp.as_(uO); set local role authenticated; perform public.set_my_pin('6666'); reset role;
  perform pg_temp.as_(uS2); set local role authenticated; perform public.set_my_pin('7777'); reset role;
  perform pg_temp.as_(uBm); set local role authenticated; perform public.set_my_pin('8888'); reset role;

  -- ===== Kunci skrin (PIN sendiri) =====
  perform pg_temp.as_(uS); set local role authenticated;
  j := public.verify_pos_pin('2222');
  ok := (j->>'ok')::boolean and j->>'offline_salt' is not null and j->>'offline_hash' is not null and (j->>'version')::int = 2;
  res := res || pg_temp.ln('PIN sendiri betul: ok + cache offline', ok);
  reset role;
  res := res || pg_temp.ln('hash offline = sha256(salt||PIN)', encode(extensions.digest((j->>'offline_salt') || '2222', 'sha256'), 'hex') = (j->>'offline_hash'));
  perform pg_temp.as_(uS); set local role authenticated;
  j := public.verify_pos_pin('3333');
  res := res || pg_temp.ln('PIN manager bukan PIN sendiri: ditolak untuk kunci skrin, tiada hash', not (j->>'ok')::boolean and j->>'offline_hash' is null);
  j := public.verify_pos_pin('1111');
  res := res || pg_temp.ln('PIN lama ditolak', not (j->>'ok')::boolean);
  reset role;

  -- ===== PIN manager =====
  -- (syarikat B: manager ada PIN; syarikat A diuji di bawah. Dahulu: tiada pelulus ber-PIN di outlet = no_approver)
  perform pg_temp.as_(uBm); set local role authenticated;
  j := public.verify_manager_pin('8888', 'x');
  res := res || pg_temp.ln('pemanggil manager sendiri: PIN sendiri sah sebagai pelulus', (j->>'ok')::boolean);
  reset role;
  perform pg_temp.as_(uS); set local role authenticated;
  j := public.verify_manager_pin('2222', 'Give a discount');
  res := res || pg_temp.ln('PIN staf sendiri BUKAN PIN manager', not (j->>'ok')::boolean);
  j := public.verify_manager_pin('3333', 'Give a discount');
  res := res || pg_temp.ln('PIN manager outlet sama diterima, tahu siapa', (j->>'ok')::boolean and j->>'approver' = 'uji-f44-m@example.com');
  j := public.verify_manager_pin('5555', 'Remove item');
  res := res || pg_temp.ln('PIN admin outlet sama diterima', (j->>'ok')::boolean and j->>'approver' = 'uji-f44-ad@example.com');
  j := public.verify_manager_pin('6666', 'x');
  res := res || pg_temp.ln('PIN owner diterima', (j->>'ok')::boolean and j->>'approver' = 'uji-f44-o@example.com');
  j := public.verify_manager_pin('4444', 'x');
  res := res || pg_temp.ln('PIN manager OUTLET LAIN ditolak', not (j->>'ok')::boolean);
  j := public.verify_manager_pin('8888', 'x');
  res := res || pg_temp.ln('PIN manager SYARIKAT LAIN ditolak', not (j->>'ok')::boolean);
  j := public.verify_manager_pin('7777', 'x');
  res := res || pg_temp.ln('PIN staf lain ditolak', not (j->>'ok')::boolean);
  j := public.verify_manager_pin('abc', 'x');
  res := res || pg_temp.ln('PIN rosak ditolak', not (j->>'ok')::boolean);
  reset role;
  select count(*) into n from public.pos_pin_log where requester = uS;
  res := res || pg_temp.ln('kelulusan direkod (3 berjaya, tiada rekod untuk yang gagal)', n = 3);
  select (approver = uM and action = 'Give a discount' and business_id = bizA) into ok from public.pos_pin_log where requester = uS order by id limit 1;
  res := res || pg_temp.ln('rekod: siapa luluskan + untuk apa', ok);
  res := res || pg_temp.ln('log tak boleh diubah', pg_temp.fails($f$update public.pos_pin_log set action = 'x'$f$));
  res := res || pg_temp.ln('log tak boleh dipadam', pg_temp.fails($f$delete from public.pos_pin_log$f$));
  -- owner outlet lain: owner diterima di semua outlet
  perform pg_temp.as_(uS2); set local role authenticated;
  j := public.verify_manager_pin('6666', 'x');
  res := res || pg_temp.ln('PIN owner diterima di outlet lain', (j->>'ok')::boolean);
  j := public.verify_manager_pin('4444', 'x');
  res := res || pg_temp.ln('PIN manager outlet sendiri (outlet 2) diterima', (j->>'ok')::boolean);
  j := public.verify_manager_pin('3333', 'x');
  res := res || pg_temp.ln('PIN manager outlet 1 ditolak di outlet 2', not (j->>'ok')::boolean);
  reset role;

  -- ===== Had cubaan =====
  perform pg_temp.as_(uS); set local role authenticated;
  for i in 1..5 loop j := public.verify_manager_pin('0000', 'x'); end loop;
  res := res || pg_temp.ln('5 salah = dikunci ~5 minit', (j->>'locked_seconds')::int between 290 and 300);
  j := public.verify_manager_pin('3333', 'x');
  res := res || pg_temp.ln('dikunci: PIN manager betul pun ditolak', not (j->>'ok')::boolean and (j->>'locked_seconds')::int > 0);
  j := public.verify_pos_pin('2222');
  res := res || pg_temp.ln('dikunci: kunci skrin sendiri pun ditolak (kiraan dikongsi)', not (j->>'ok')::boolean and (j->>'locked_seconds')::int > 0);
  reset role;
  perform pg_temp.as_(uS2); set local role authenticated;
  j := public.verify_manager_pin('4444', 'x');
  res := res || pg_temp.ln('kunci staf lain tak menjejaskan staf2', (j->>'ok')::boolean);
  reset role;
  update public.pos_pin_attempts set locked_until = now() - interval '1 second' where user_id = uS;
  perform pg_temp.as_(uS); set local role authenticated;
  j := public.verify_manager_pin('3333', 'x');
  res := res || pg_temp.ln('kunci tamat: boleh cuba semula', (j->>'ok')::boolean);
  reset role;

  -- ===== Reset PIN (lupa) =====
  perform pg_temp.as_(uS); set local role authenticated;
  res := res || pg_temp.ln('staf tak boleh reset PIN orang lain', pg_temp.fails(format($f$select public.reset_user_pin(%L)$f$, uS2)));
  reset role;
  perform pg_temp.as_(uAd); set local role authenticated;
  res := res || pg_temp.ln('admin tak boleh reset PIN owner', pg_temp.fails(format($f$select public.reset_user_pin(%L)$f$, uO)));
  res := res || pg_temp.ln('admin tak boleh reset PIN staf outlet lain', pg_temp.fails(format($f$select public.reset_user_pin(%L)$f$, uS2)));
  perform public.reset_user_pin(uS);
  reset role;
  select count(*) into n from public.pos_user_pins where user_id = uS;
  res := res || pg_temp.ln('admin reset PIN staf outletnya: PIN dibuang', n = 0);
  perform pg_temp.as_(uS); set local role authenticated;
  j := public.verify_pos_pin('2222');
  res := res || pg_temp.ln('selepas reset: tiada PIN', not (j->>'ok')::boolean and (j->>'no_pin')::boolean);
  j := public.set_my_pin('9999');
  res := res || pg_temp.ln('selepas reset: tetap PIN baharu tanpa PIN semasa', (j->>'has_my_pin')::boolean);
  reset role;
  perform pg_temp.as_(uO); set local role authenticated;
  perform public.reset_user_pin(uAd);
  reset role;
  select count(*) into n from public.pos_user_pins where user_id = uAd;
  res := res || pg_temp.ln('owner reset PIN admin', n = 0);
  perform pg_temp.as_(uB); set local role authenticated;
  res := res || pg_temp.ln('owner syarikat B tak boleh reset PIN syarikat A', pg_temp.fails(format($f$select public.reset_user_pin(%L)$f$, uM)));
  j := public.get_pos_pin_config();
  res := res || pg_temp.ln('syarikat B tak nampak tetapan syarikat A', not (j->>'lock_enabled')::boolean and not (j->>'has_my_pin')::boolean);
  reset role;

  -- ===== anon =====
  set local role anon;
  res := res || pg_temp.ln('anon tak boleh panggil fungsi PIN', pg_temp.fails($f$select public.verify_manager_pin('1234','x')$f$) and pg_temp.fails($f$select public.verify_pos_pin('1234')$f$)
    and pg_temp.fails($f$select public.set_my_pin('1234')$f$) and pg_temp.fails($f$select public.get_pos_pin_config()$f$));
  reset role;
  -- pos_pin_try tak boleh dipanggil terus oleh pengguna
  perform pg_temp.as_(uS); set local role authenticated;
  res := res || pg_temp.ln('pos_pin_try tak boleh dipanggil terus', pg_temp.fails(format($f$select public.pos_pin_try(%L, '1234', array['x'])$f$, uS)));
  reset role;

  raise exception E'HASIL UJIAN (% gagal)\n%', (length(res) - length(replace(res, 'GAGAL', ''))) / 5, res;
end $$;
