-- Ujian Fasa 44: PIN POS. Semua dibatalkan; hasil keluar sebagai ralat "HASIL UJIAN".
-- Syarikat A: owner, admin, staff. Syarikat B: owner.
do $$
declare res text := ''; gagal int := 0; j jsonb; n int; ok boolean; i int;
  uO uuid := gen_random_uuid(); uAd uuid := gen_random_uuid(); uS uuid := gen_random_uuid(); uB uuid := gen_random_uuid();
  bizA uuid; bizB uuid; out1 uuid; outB uuid; v1 int; salt1 text;
begin
  begin
    insert into auth.users (id, email, aud, role) values
      (uO, 'uji-f44-owner@example.com', 'authenticated', 'authenticated'), (uAd, 'uji-f44-admin@example.com', 'authenticated', 'authenticated'),
      (uS, 'uji-f44-staff@example.com', 'authenticated', 'authenticated'), (uB, 'uji-f44-b@example.com', 'authenticated', 'authenticated');
    insert into public.businesses (name, plan, trial_ends_at) values ('UJI F44 A', 'business', null) returning id into bizA;
    insert into public.businesses (name, plan, trial_ends_at) values ('UJI F44 B', 'business', null) returning id into bizB;
    insert into public.outlets (business_id, name) values (bizA, 'UJI F44 A1') returning id into out1;
    insert into public.outlets (business_id, name) values (bizB, 'UJI F44 B1') returning id into outB;
    insert into public.staff_profiles (user_id, business_id, outlet_id, role) values
      (uO, bizA, out1, 'owner'), (uAd, bizA, out1, 'admin'), (uS, bizA, out1, 'staff'), (uB, bizB, outB, 'owner');

    -- ===== Staff: lihat suis sahaja, tiada hash =====
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    j := public.get_pos_pin_config();
    res := res || format('%s | belum ada baris: semua mati%s', case when (j->>'has_pin')::boolean = false and (j->>'lock_enabled')::boolean = false then 'OK' else 'GAGAL' end, E'\n');
    if not (j->>'has_pin')::boolean = false then gagal := gagal + 1; end if;
    begin perform public.set_pos_pin_config('1234', true, true, 5); ok := false; exception when others then ok := true; end;
    res := res || format('%s | staff tak boleh tetapkan PIN%s', case when ok then 'OK' else 'GAGAL' end, E'\n'); if not ok then gagal := gagal + 1; end if;
    begin select count(*) into n from public.pos_pin_config; ok := false; exception when others then ok := true; end;
    res := res || format('%s | staff tak boleh baca jadual terus%s', case when ok then 'OK' else 'GAGAL' end, E'\n'); if not ok then gagal := gagal + 1; end if;
    reset role;

    -- ===== Admin pun tak boleh (owner sahaja) =====
    perform set_config('request.jwt.claims', json_build_object('sub', uAd, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin perform public.set_pos_pin_config('1234', true, true, 5); ok := false; exception when others then ok := true; end;
    res := res || format('%s | admin tak boleh tetapkan PIN%s', case when ok then 'OK' else 'GAGAL' end, E'\n'); if not ok then gagal := gagal + 1; end if;
    reset role;

    -- ===== Owner =====
    perform set_config('request.jwt.claims', json_build_object('sub', uO, 'role', 'authenticated')::text, true);
    set local role authenticated;
    foreach salt1 in array array['123', '12345', 'abcd', '12 4', ''] loop
      begin perform public.set_pos_pin_config(salt1, true, true, 5); ok := false; exception when others then ok := true; end;
      res := res || format('%s | PIN tak sah ditolak [%s]%s', case when ok then 'OK' else 'GAGAL' end, salt1, E'\n'); if not ok then gagal := gagal + 1; end if;
    end loop;
    begin perform public.set_pos_pin_config(null, true, false, 5); ok := false; exception when others then ok := true; end;
    res := res || format('%s | hidupkan suis tanpa PIN ditolak%s', case when ok then 'OK' else 'GAGAL' end, E'\n'); if not ok then gagal := gagal + 1; end if;
    begin perform public.set_pos_pin_config('1234', true, false, 7); ok := false; exception when others then ok := true; end;
    res := res || format('%s | minit tak sah ditolak%s', case when ok then 'OK' else 'GAGAL' end, E'\n'); if not ok then gagal := gagal + 1; end if;
    j := public.set_pos_pin_config('1234', true, false, 10);
    ok := (j->>'has_pin')::boolean and (j->>'lock_enabled')::boolean and not (j->>'manager_enabled')::boolean and (j->>'lock_minutes')::int = 10 and not (j::text like '%hash%');
    res := res || format('%s | owner tetapkan PIN, respons tiada hash%s', case when ok then 'OK' else 'GAGAL' end, E'\n'); if not ok then gagal := gagal + 1; end if;
    v1 := (j->>'version')::int;
    reset role;
    select (pin_hash is not null and pin_hash <> '1234' and pin_hash like '$2%') into ok from public.pos_pin_config where business_id = bizA;
    res := res || format('%s | PIN disimpan sebagai hash bcrypt%s', case when ok then 'OK' else 'GAGAL' end, E'\n'); if not ok then gagal := gagal + 1; end if;

    -- ===== Staff semak PIN =====
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    j := public.verify_pos_pin('1234');
    ok := (j->>'ok')::boolean and j->>'offline_salt' is not null and j->>'offline_hash' is not null;
    res := res || format('%s | PIN betul: ok + cache offline%s', case when ok then 'OK' else 'GAGAL' end, E'\n'); if not ok then gagal := gagal + 1; end if;
    reset role;
    select (encode(extensions.digest((j->>'offline_salt') || '1234', 'sha256'), 'hex') = (j->>'offline_hash')) into ok;
    res := res || format('%s | hash offline = sha256(salt||PIN)%s', case when ok then 'OK' else 'GAGAL' end, E'\n'); if not ok then gagal := gagal + 1; end if;
    set local role authenticated;
    j := public.verify_pos_pin('0000');
    ok := not (j->>'ok')::boolean and (j->>'left')::int = 4 and j->>'offline_hash' is null;
    res := res || format('%s | PIN salah: ditolak, tiada hash, baki 4%s', case when ok then 'OK' else 'GAGAL' end, E'\n'); if not ok then gagal := gagal + 1; end if;
    j := public.verify_pos_pin('1234');
    reset role;
    select fails into n from public.pos_pin_attempts where user_id = uS;
    res := res || format('%s | PIN betul menetapkan semula kiraan salah%s', case when n is null then 'OK' else 'GAGAL' end, E'\n'); if n is not null then gagal := gagal + 1; end if;

    -- ===== Lockout: 5 salah berturut =====
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    for i in 1..5 loop j := public.verify_pos_pin('9999'); end loop;
    ok := (j->>'locked_seconds')::int between 290 and 300;
    res := res || format('%s | 5 salah = dikunci 5 minit%s', case when ok then 'OK' else 'GAGAL' end, E'\n'); if not ok then gagal := gagal + 1; end if;
    j := public.verify_pos_pin('1234');
    ok := not (j->>'ok')::boolean and (j->>'locked_seconds')::int > 0;
    res := res || format('%s | semasa dikunci, PIN betul pun ditolak%s', case when ok then 'OK' else 'GAGAL' end, E'\n'); if not ok then gagal := gagal + 1; end if;
    reset role;

    -- Pengguna lain (owner) tak terkesan oleh kunci staf
    perform set_config('request.jwt.claims', json_build_object('sub', uO, 'role', 'authenticated')::text, true);
    set local role authenticated;
    j := public.verify_pos_pin('1234');
    ok := (j->>'ok')::boolean;
    res := res || format('%s | kunci staf tak menjejaskan owner%s', case when ok then 'OK' else 'GAGAL' end, E'\n'); if not ok then gagal := gagal + 1; end if;
    reset role;

    -- Kunci tamat -> boleh cuba semula
    update public.pos_pin_attempts set locked_until = now() - interval '1 second' where user_id = uS;
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    j := public.verify_pos_pin('1234');
    ok := (j->>'ok')::boolean;
    res := res || format('%s | selepas kunci tamat, PIN betul diterima%s', case when ok then 'OK' else 'GAGAL' end, E'\n'); if not ok then gagal := gagal + 1; end if;
    reset role;

    -- ===== Tukar PIN: versi naik, PIN lama tak sah, kiraan syarikat dikosongkan =====
    update public.pos_pin_attempts set fails = 3 where user_id = uS;
    perform set_config('request.jwt.claims', json_build_object('sub', uO, 'role', 'authenticated')::text, true);
    set local role authenticated;
    j := public.set_pos_pin_config('4321', true, true, 5);
    ok := (j->>'version')::int = v1 + 1 and (j->>'manager_enabled')::boolean;
    res := res || format('%s | tukar PIN: version naik%s', case when ok then 'OK' else 'GAGAL' end, E'\n'); if not ok then gagal := gagal + 1; end if;
    j := public.verify_pos_pin('1234');
    ok := not (j->>'ok')::boolean;
    res := res || format('%s | PIN lama tak sah lagi%s', case when ok then 'OK' else 'GAGAL' end, E'\n'); if not ok then gagal := gagal + 1; end if;
    j := public.verify_pos_pin('4321');
    ok := (j->>'ok')::boolean;
    res := res || format('%s | PIN baharu sah%s', case when ok then 'OK' else 'GAGAL' end, E'\n'); if not ok then gagal := gagal + 1; end if;
    -- p_pin null = kekalkan PIN, tukar suis sahaja
    j := public.set_pos_pin_config(null, false, false, 15);
    ok := not (j->>'lock_enabled')::boolean and (j->>'version')::int = v1 + 1 and (j->>'lock_minutes')::int = 15;
    res := res || format('%s | PIN null = kekal PIN (version tak naik), suis ditukar%s', case when ok then 'OK' else 'GAGAL' end, E'\n'); if not ok then gagal := gagal + 1; end if;
    j := public.verify_pos_pin('4321');
    ok := (j->>'ok')::boolean;
    res := res || format('%s | PIN masih sah selepas tukar suis sahaja%s', case when ok then 'OK' else 'GAGAL' end, E'\n'); if not ok then gagal := gagal + 1; end if;
    reset role;

    -- ===== Syarikat B terasing =====
    perform set_config('request.jwt.claims', json_build_object('sub', uB, 'role', 'authenticated')::text, true);
    set local role authenticated;
    j := public.get_pos_pin_config();
    ok := not (j->>'has_pin')::boolean;
    res := res || format('%s | syarikat B tak nampak PIN syarikat A%s', case when ok then 'OK' else 'GAGAL' end, E'\n'); if not ok then gagal := gagal + 1; end if;
    j := public.verify_pos_pin('4321');
    ok := not (j->>'ok')::boolean and (j->>'no_pin')::boolean;
    res := res || format('%s | PIN syarikat A tak sah di syarikat B%s', case when ok then 'OK' else 'GAGAL' end, E'\n'); if not ok then gagal := gagal + 1; end if;
    reset role;

    -- ===== anon tak boleh panggil =====
    set local role anon;
    begin perform public.verify_pos_pin('4321'); ok := false; exception when others then ok := true; end;
    res := res || format('%s | anon tak boleh verify_pos_pin%s', case when ok then 'OK' else 'GAGAL' end, E'\n'); if not ok then gagal := gagal + 1; end if;
    begin perform public.set_pos_pin_config('1111', true, true, 5); ok := false; exception when others then ok := true; end;
    res := res || format('%s | anon tak boleh set_pos_pin_config%s', case when ok then 'OK' else 'GAGAL' end, E'\n'); if not ok then gagal := gagal + 1; end if;
    reset role;
  end;
  raise exception E'HASIL UJIAN (% gagal)\n%', gagal, res;
end $$;
