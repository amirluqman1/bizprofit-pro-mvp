-- Ujian Fasa 35: butang diskaun tetap (pos_settings.discount_presets). Semua dibatalkan; hasil keluar sebagai ralat "HASIL UJIAN".
-- Syarikat A: owner, admin, manager, staff (outlet 1). Syarikat B: owner.
do $$
declare res text := ''; gagal int := 0; n int; j jsonb; w uuid; lbl2 text;
  uO uuid := gen_random_uuid(); uAd uuid := gen_random_uuid(); uM uuid := gen_random_uuid();
  uS uuid := gen_random_uuid(); uB uuid := gen_random_uuid();
  bizA uuid; bizB uuid; out1 uuid; outB uuid;
  good jsonb := '[{"name":"Student","type":"rm","value":2},{"name":"Staff","type":"peratus","value":10}]';
begin
  begin
    insert into auth.users (id, email, aud, role) values
      (uO, 'uji-f35-owner@example.com', 'authenticated', 'authenticated'), (uAd, 'uji-f35-admin@example.com', 'authenticated', 'authenticated'),
      (uM, 'uji-f35-mgr@example.com', 'authenticated', 'authenticated'), (uS, 'uji-f35-staff@example.com', 'authenticated', 'authenticated'),
      (uB, 'uji-f35-b@example.com', 'authenticated', 'authenticated');
    insert into public.businesses (name, plan, trial_ends_at) values ('UJI F35 A', 'business', null) returning id into bizA;
    insert into public.businesses (name, plan, trial_ends_at) values ('UJI F35 B', 'business', null) returning id into bizB;
    insert into public.outlets (business_id, name) values (bizA, 'UJI F35 A1') returning id into out1;
    insert into public.outlets (business_id, name) values (bizB, 'UJI F35 B1') returning id into outB;
    insert into public.staff_profiles (user_id, business_id, outlet_id, role) values
      (uO, bizA, out1, 'owner'), (uAd, bizA, out1, 'admin'), (uM, bizA, out1, 'manager'), (uS, bizA, out1, 'staff'), (uB, bizB, outB, 'owner');

    -- ===== Admin: tetapkan butang =====
    perform set_config('request.jwt.claims', json_build_object('sub', uAd, 'role', 'authenticated')::text, true);
    set local role authenticated;
    insert into public.pos_settings (outlet_id) values (out1);
    select discount_presets into j from public.pos_settings where outlet_id = out1;
    res := res || format(E'Baris baru: butang lalai = %s (jangka [])\n', j); if j <> '[]'::jsonb then gagal := gagal + 1; end if;
    update public.pos_settings set discount_presets = good where outlet_id = out1;
    select discount_presets into j from public.pos_settings where outlet_id = out1;
    res := res || format(E'Admin simpan 2 butang: %s\n', jsonb_array_length(j)); if j <> good then gagal := gagal + 1; end if;

    -- ===== Data rosak ditolak oleh kekangan =====
    declare bad jsonb; lbl text; i int := 0;
    begin
      foreach lbl in array array['bukan senarai', 'lebih 10', 'nama kosong', 'nama >40', 'jenis salah', 'nilai 0', 'nilai negatif', 'peratus >100', 'nilai teks', 'tiada nama', 'bukan objek', 'null'] loop
        i := i + 1;
        bad := case lbl
          when 'bukan senarai' then '{"name":"A","type":"rm","value":2}'::jsonb
          when 'lebih 10' then (select jsonb_agg(jsonb_build_object('name', 'B' || g, 'type', 'rm', 'value', 1)) from generate_series(1, 11) g)
          when 'nama kosong' then '[{"name":"  ","type":"rm","value":2}]'::jsonb
          when 'nama >40' then jsonb_build_array(jsonb_build_object('name', repeat('x', 41), 'type', 'rm', 'value', 2))
          when 'jenis salah' then '[{"name":"A","type":"usd","value":2}]'::jsonb
          when 'nilai 0' then '[{"name":"A","type":"rm","value":0}]'::jsonb
          when 'nilai negatif' then '[{"name":"A","type":"rm","value":-1}]'::jsonb
          when 'peratus >100' then '[{"name":"A","type":"peratus","value":101}]'::jsonb
          when 'nilai teks' then '[{"name":"A","type":"rm","value":"2"}]'::jsonb
          when 'tiada nama' then '[{"type":"rm","value":2}]'::jsonb
          when 'bukan objek' then '[1,2]'::jsonb
          else null end;
        begin
          update public.pos_settings set discount_presets = bad where outlet_id = out1;
          res := res || format(E'Ditolak? %s: DITERIMA (SALAH)\n', lbl); gagal := gagal + 1;
        exception when check_violation or not_null_violation then res := res || format(E'Ditolak? %s: ditolak (betul)\n', lbl); end;
      end loop;
    end;
    -- sempadan sah: tepat 10 butang, 100% dan nama 40 aksara
    update public.pos_settings set discount_presets = (select jsonb_agg(jsonb_build_object('name', repeat('x', 40), 'type', 'peratus', 'value', 100)) from generate_series(1, 10)) where outlet_id = out1;
    select jsonb_array_length(discount_presets) into n from public.pos_settings where outlet_id = out1;
    res := res || format(E'Sempadan sah (10 butang, 100%%, nama 40 aksara): %s diterima (jangka 10)\n', n); if n <> 10 then gagal := gagal + 1; end if;
    update public.pos_settings set discount_presets = good where outlet_id = out1;
    reset role;

    -- ===== Staff / manager: baca boleh, ubah tak boleh =====
    foreach w in array array[uS, uM] loop
      perform set_config('request.jwt.claims', json_build_object('sub', w, 'role', 'authenticated')::text, true);
      set local role authenticated;
      lbl2 := case when w = uS then 'Staff' else 'Manager' end;
      select count(*) into n from public.pos_settings where outlet_id = out1 and discount_presets = good;
      res := res || format(E'%s baca butang: %s baris (jangka 1)\n', lbl2, n); if n <> 1 then gagal := gagal + 1; end if;
      update public.pos_settings set discount_presets = '[]'::jsonb where outlet_id = out1;
      get diagnostics n = row_count;
      res := res || format(E'%s ubah butang: %s baris terkesan (jangka 0)\n', lbl2, n); if n <> 0 then gagal := gagal + 1; end if;
      reset role;
    end loop;
    select count(*) into n from public.pos_settings where outlet_id = out1 and discount_presets = good;
    res := res || format(E'Selepas cubaan staf/manager, butang masih sama: %s (jangka 1)\n', n); if n <> 1 then gagal := gagal + 1; end if;

    -- ===== Pengasingan syarikat B =====
    perform set_config('request.jwt.claims', json_build_object('sub', uB, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.pos_settings where outlet_id = out1;
    res := res || format(E'Syarikat B nampak tetapan syarikat A: %s (jangka 0)\n', n); if n <> 0 then gagal := gagal + 1; end if;
    update public.pos_settings set discount_presets = '[]'::jsonb where outlet_id = out1;
    get diagnostics n = row_count;
    res := res || format(E'Syarikat B ubah tetapan syarikat A: %s baris (jangka 0)\n', n); if n <> 0 then gagal := gagal + 1; end if;
    begin insert into public.pos_settings (outlet_id, discount_presets) values (out1, good);
      res := res || E'Syarikat B cipta tetapan untuk outlet syarikat A: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Syarikat B cipta tetapan untuk outlet syarikat A: ditolak (betul)\n'; end;
    reset role;

    -- ===== anon tiada akses kepada pemeriksa =====
    set local role anon;
    begin perform public.pos_discount_presets_ok('[]'::jsonb);
      res := res || E'anon panggil pemeriksa: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when insufficient_privilege then res := res || E'anon panggil pemeriksa: ditolak (betul)\n'; end;
    reset role;
  end;
  raise exception E'HASIL UJIAN (% gagal)\n%', gagal, res;
end $$;
