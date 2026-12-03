-- Ujian Fasa 37: had akaun pakej kira owner sekali (semua dibatalkan). Hasil keluar sebagai ralat "HASIL UJIAN".
-- Syarikat F (free, had 2), P (pro, had 5 sejak Fasa 38), B (business, tanpa had), G (free, untuk uji pengasingan).
do $$
declare res text := ''; gagal int := 0; n int; got text; r text; i int;
  bizT uuid; oT uuid; bizF uuid; bizP uuid; bizB uuid; bizG uuid; oF uuid; oP uuid; oB uuid; oG uuid;
  u uuid[] := array(select gen_random_uuid() from generate_series(1, 60));
begin
  begin
    for i in 1 .. 60 loop
      insert into auth.users (id, email, aud, role) values (u[i], format('uji-f37-%s@example.com', i), 'authenticated', 'authenticated');
    end loop;
    insert into public.businesses (name, plan, trial_ends_at) values ('UJI F37 F', 'free', null) returning id into bizF;
    insert into public.businesses (name, plan) values ('UJI F37 P', 'pro') returning id into bizP;
    insert into public.businesses (name, plan, trial_ends_at) values ('UJI F37 B', 'business', null) returning id into bizB;
    insert into public.businesses (name, plan, trial_ends_at) values ('UJI F37 G', 'free', null) returning id into bizG;
    insert into public.outlets (business_id, name) values (bizF, 'UJI F37 F1') returning id into oF;
    insert into public.outlets (business_id, name) values (bizP, 'UJI F37 P1') returning id into oP;
    insert into public.outlets (business_id, name) values (bizB, 'UJI F37 B1') returning id into oB;
    insert into public.outlets (business_id, name) values (bizG, 'UJI F37 G1') returning id into oG;

    -- ===== Free (had 2 termasuk owner) =====
    insert into public.staff_profiles (user_id, business_id, outlet_id, role) values (u[1], bizF, oF, 'owner');
    res := res || E'Free: owner pertama lepas: OK\n';
    insert into public.staff_profiles (user_id, business_id, outlet_id, role) values (u[2], bizF, oF, 'staff');
    res := res || E'Free: owner + 1 staf (jumlah 2) lepas: OK\n';
    foreach r in array array['staff', 'manager', 'admin', 'owner'] loop
      begin insert into public.staff_profiles (user_id, business_id, outlet_id, role) values (u[3], bizF, oF, r);
        res := res || format(E'Free: akaun ke-3 (%s) DITERIMA (SALAH)\n', r); gagal := gagal + 1;
        delete from public.staff_profiles where user_id = u[3];
      exception when others then res := res || format(E'Free: akaun ke-3 (%s) ditolak (betul)\n', r); end;
    end loop;
    begin insert into public.staff_profiles (user_id, business_id, outlet_id, role) values (u[3], bizF, oF, 'staff');
    exception when others then
      res := res || format(E'Free: mesej ralat sebut had 2 + termasuk owner: %s\n', case when sqlerrm like '%2%termasuk owner%' then 'OK' else 'GAGAL: ' || sqlerrm end);
      if sqlerrm not like '%2%termasuk owner%' then gagal := gagal + 1; end if;
    end;
    -- tukar peranan dalam syarikat penuh tetap dibenarkan (tak menambah akaun)
    update public.staff_profiles set role = 'admin' where user_id = u[2];
    update public.staff_profiles set role = 'owner' where user_id = u[2];
    update public.staff_profiles set role = 'manager' where user_id = u[2];
    res := res || E'Free penuh: tukar peranan (admin/owner/manager) dalam syarikat sama dibenarkan: OK\n';
    update public.staff_profiles set role = 'staff' where user_id = u[1];
    update public.staff_profiles set role = 'owner' where user_id = u[1];
    res := res || E'Free penuh: owner turun staf lalu naik semula dibenarkan: OK\n';

    -- ===== Pengasingan antara syarikat =====
    insert into public.staff_profiles (user_id, business_id, outlet_id, role) values (u[10], bizG, oG, 'owner'), (u[11], bizG, oG, 'staff');
    res := res || E'Free G: owner + 1 staf lepas walau Free F penuh: OK\n';
    begin insert into public.staff_profiles (user_id, business_id, outlet_id, role) values (u[12], bizG, oG, 'staff');
      res := res || E'Free G: akaun ke-3 DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Free G: akaun ke-3 ditolak (betul)\n'; end;
    insert into public.staff_profiles (user_id, business_id, outlet_id, role) values (u[13], bizB, oB, 'staff');
    begin update public.staff_profiles set business_id = bizF, outlet_id = oF where user_id = u[13];
      res := res || E'pindah akaun ke syarikat Free penuh: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'pindah akaun ke syarikat Free penuh: ditolak (betul)\n'; end;

    -- ===== Pro (had 5 termasuk owner) =====
    insert into public.staff_profiles (user_id, business_id, outlet_id, role) values (u[20], bizP, oP, 'owner');
    for i in 21 .. 24 loop
      insert into public.staff_profiles (user_id, business_id, outlet_id, role) values (u[i], bizP, oP, 'staff');
    end loop;
    select count(*) into n from public.staff_profiles where business_id = bizP;
    res := res || format(E'Pro: owner + 4 staf = %s akaun lepas (jangka 5): %s\n', n, case when n = 5 then 'OK' else 'GAGAL' end);
    if n <> 5 then gagal := gagal + 1; end if;
    begin insert into public.staff_profiles (user_id, business_id, outlet_id, role) values (u[30], bizP, oP, 'staff');
      res := res || E'Pro: akaun ke-6 DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Pro: akaun ke-6 ditolak (betul)\n'; end;

    -- ===== Percubaan 30 hari (syarikat baru: plan free tapi trial aktif = had Pro, 5) =====
    insert into public.businesses (name, plan) values ('UJI F37 T', 'free') returning id into bizT;
    insert into public.outlets (business_id, name) values (bizT, 'UJI F37 T1') returning id into oT;
    insert into public.staff_profiles (user_id, business_id, outlet_id, role) values (u[32], bizT, oT, 'owner'), (u[33], bizT, oT, 'staff'), (u[34], bizT, oT, 'staff');
    res := res || E'Percubaan 30 hari: owner + 2 staf lepas (had Pro 5 semasa percubaan): OK\n';
    update public.businesses set trial_ends_at = now() - interval '1 day' where id = bizT;
    begin insert into public.staff_profiles (user_id, business_id, outlet_id, role) values (u[35], bizT, oT, 'staff');
      res := res || E'Percubaan tamat (Free, sudah 3 akaun): tambah DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Percubaan tamat (Free, sudah 3 akaun): tambah ditolak (betul)\n'; end;

    -- ===== Business (tanpa had) =====
    insert into public.staff_profiles (user_id, business_id, outlet_id, role) values (u[41], bizB, oB, 'owner');
    for i in 42 .. 55 loop
      insert into public.staff_profiles (user_id, business_id, outlet_id, role) values (u[i], bizB, oB, 'staff');
    end loop;
    select count(*) into n from public.staff_profiles where business_id = bizB;
    res := res || format(E'Business: %s akaun (melebihi 10) lepas: %s\n', n, case when n > 10 then 'OK' else 'GAGAL' end);
    if n <= 10 then gagal := gagal + 1; end if;

    -- ===== Turun pakej: akaun lama kekal, tambah baharu disekat, urus peranan masih boleh =====
    update public.businesses set plan = 'free' where id = bizB;
    select count(*) into n from public.staff_profiles where business_id = bizB;
    res := res || format(E'Turun Business -> Free: %s akaun lama tak dipadam: %s\n', n, case when n > 10 then 'OK' else 'GAGAL' end);
    if n <= 10 then gagal := gagal + 1; end if;
    begin insert into public.staff_profiles (user_id, business_id, outlet_id, role) values (u[31], bizB, oB, 'staff');
      res := res || E'selepas turun Free: tambah akaun DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'selepas turun Free: tambah akaun ditolak (betul)\n'; end;
    update public.staff_profiles set role = 'manager' where user_id = u[42];
    res := res || E'selepas turun Free: ubah peranan akaun lama dibenarkan: OK\n';
    update public.businesses set plan = 'business' where id = bizB;
    insert into public.staff_profiles (user_id, business_id, outlet_id, role) values (u[31], bizB, oB, 'staff');
    res := res || E'naik semula ke Business: tambah akaun dibenarkan: OK\n';

    -- ===== Daftar syarikat baharu (setup_business) tak tersekat =====
    perform set_config('request.jwt.claims', json_build_object('sub', u[60], 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin perform public.setup_business('UJI F37 BARU', 'UJI F37 BARU 1');
      res := res || E'daftar syarikat baharu (owner pertama): OK\n';
    exception when others then res := res || format(E'daftar syarikat baharu: DITOLAK (SALAH): %s\n', left(sqlerrm, 80)); gagal := gagal + 1; end;
    reset role;
    select count(*) into n from public.staff_profiles s join public.businesses b on b.id = s.business_id where b.name = 'UJI F37 BARU' and s.role = 'owner';
    res := res || format(E'syarikat baharu ada tepat 1 owner: %s\n', case when n = 1 then 'OK' else 'GAGAL' end);
    if n <> 1 then gagal := gagal + 1; end if;

    raise exception E'HASIL UJIAN (% gagal)\n%', gagal, res;
  end;
end $$;
