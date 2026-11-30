-- Ujian Fasa 31: urus kategori (semua dibatalkan). Hasil keluar sebagai ralat "HASIL UJIAN".
-- Syarikat A: owner, admin outlet 1, admin outlet 2, manager outlet 1, staff outlet 1. Syarikat B: owner.
-- Memerlukan Fasa 30 (tutup shift memasukkan cash out ke Rekod) untuk ujian cash out menunggu.
do $$
declare res text := ''; gagal int := 0; n int; s text; got text; j jsonb; k text; k2 text; sh uuid; tx_ids bigint[];
  uO uuid := gen_random_uuid(); uAd uuid := gen_random_uuid(); uAd2 uuid := gen_random_uuid();
  uM uuid := gen_random_uuid(); uS uuid := gen_random_uuid(); uB uuid := gen_random_uuid();
  bizA uuid; bizB uuid; out1 uuid; out2 uuid; outB uuid;
begin
  begin
    insert into auth.users (id, email, aud, role) values
      (uO, 'uji-f31-owner@example.com', 'authenticated', 'authenticated'), (uAd, 'uji-f31-admin@example.com', 'authenticated', 'authenticated'),
      (uAd2, 'uji-f31-admin2@example.com', 'authenticated', 'authenticated'), (uM, 'uji-f31-mgr@example.com', 'authenticated', 'authenticated'),
      (uS, 'uji-f31-staff@example.com', 'authenticated', 'authenticated'), (uB, 'uji-f31-b@example.com', 'authenticated', 'authenticated');
    insert into public.businesses (name, plan, trial_ends_at) values ('UJI F31 A', 'business', null) returning id into bizA;
    insert into public.businesses (name, plan, trial_ends_at) values ('UJI F31 B', 'business', null) returning id into bizB;
    insert into public.outlets (business_id, name) values (bizA, 'UJI F31 A1') returning id into out1;
    insert into public.outlets (business_id, name) values (bizA, 'UJI F31 A2') returning id into out2;
    insert into public.outlets (business_id, name) values (bizB, 'UJI F31 B1') returning id into outB;
    insert into public.staff_profiles (user_id, business_id, outlet_id, role) values
      (uO, bizA, out1, 'owner'), (uAd, bizA, out1, 'admin'), (uAd2, bizA, out2, 'admin'),
      (uM, bizA, out1, 'manager'), (uS, bizA, out1, 'staff'), (uB, bizB, outB, 'owner');
    insert into public.payment_methods (business_id, name) values (bizA, 'Tunai'), (bizB, 'Tunai');
    insert into public.categories (business_id, key, name, type, counts_in_profit, is_sales) values
      (bizA, 'IN01', 'Shop Sales', 'In', true, true), (bizA, 'IN05', 'Owner Money Added', 'In', false, false),
      (bizA, 'OUT01', 'Ingredients', 'Out', true, false), (bizA, 'OUT06', 'Staff Wages', 'Out', true, false),
      (bizA, 'INPOS', 'Jualan POS', 'In', true, true), (bizA, 'OUTREFUNDPOS', 'Refund POS', 'Out', true, false),
      (bizB, 'IN01', 'Shop Sales', 'In', true, true), (bizB, 'OUT01', 'Ingredients', 'Out', true, false);
    insert into public.transactions (business_id, transaction_date, type, category, amount, description, payment_method, outlet_id, created_by) values
      (bizA, current_date, 'Out', 'Ingredients', 10, 'a', 'Tunai', out1, uS), (bizA, current_date, 'Out', 'Ingredients', 20, 'b', 'Tunai', out1, uS),
      (bizA, current_date, 'Out', 'Ingredients', 30, 'c', 'Tunai', out2, uS), (bizA, current_date, 'In', 'Shop Sales', 50, 'd', 'Tunai', out1, uS),
      (bizA, current_date, 'Out', 'Staff Wages', 40, 'e', 'Tunai', out1, uS), (bizB, current_date, 'In', 'Shop Sales', 99, 'f', 'Tunai', outB, uB);

    -- ===== Siapa tak boleh urus =====
    foreach s in array array['staff', 'manager'] loop
      perform set_config('request.jwt.claims', json_build_object('sub', case s when 'staff' then uS else uM end, 'role', 'authenticated')::text, true);
      set local role authenticated;
      begin perform public.category_add('Kopi', 'expense');
        res := res || format(E'%s tambah kategori: DITERIMA (SALAH)\n', s); gagal := gagal + 1;
      exception when others then res := res || format(E'%s tambah kategori: ditolak (betul)\n', s); end;
      begin perform public.category_update('OUT01', 'Bahan', null);
        res := res || format(E'%s tukar nama: DITERIMA (SALAH)\n', s); gagal := gagal + 1;
      exception when others then res := res || format(E'%s tukar nama: ditolak (betul)\n', s); end;
      begin perform public.category_delete('IN05');
        res := res || format(E'%s padam: DITERIMA (SALAH)\n', s); gagal := gagal + 1;
      exception when others then res := res || format(E'%s padam: ditolak (betul)\n', s); end;
      begin perform public.category_set_active('IN05', false);
        res := res || format(E'%s sembunyi: DITERIMA (SALAH)\n', s); gagal := gagal + 1;
      exception when others then res := res || format(E'%s sembunyi: ditolak (betul)\n', s); end;
      reset role;
    end loop;

    -- ===== Tulis terus pada jadual disekat =====
    perform set_config('request.jwt.claims', json_build_object('sub', uO, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin insert into public.categories (business_id, key, name, type, counts_in_profit) values (bizA, 'OUT99', 'Hack', 'Out', true);
      res := res || E'Owner insert terus pada categories: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Owner insert terus pada categories: ditolak (betul)\n'; end;
    begin update public.categories set name = 'Hack' where business_id = bizA and key = 'OUT01';
      res := res || E'Owner update terus pada categories: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Owner update terus pada categories: ditolak (betul)\n'; end;
    begin delete from public.categories where business_id = bizA and key = 'IN05';
      res := res || E'Owner delete terus pada categories: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Owner delete terus pada categories: ditolak (betul)\n'; end;
    reset role;

    -- ===== Tambah (owner & admin outlet lain) =====
    perform set_config('request.jwt.claims', json_build_object('sub', uO, 'role', 'authenticated')::text, true);
    set local role authenticated;
    k := public.category_add('Kopi', 'expense');
    res := res || format(E'Owner tambah "Kopi" (belanja): kunci %s (jangka OUT07, sebab OUT06 sudah ada)\n', k); if k <> 'OUT07' then gagal := gagal + 1; end if;
    reset role;
    select count(*) into n from public.categories where business_id = bizA and key = 'OUT07' and name = 'Kopi' and type = 'Out' and counts_in_profit and not is_sales and active;
    res := res || format(E'"Kopi" = Keluar, kira untung, bukan jualan, aktif: %s (jangka 1)\n', n); if n <> 1 then gagal := gagal + 1; end if;
    perform set_config('request.jwt.claims', json_build_object('sub', uAd2, 'role', 'authenticated')::text, true);
    set local role authenticated;
    k2 := public.category_add('Pinjaman Bank', 'non_profit_in');
    res := res || format(E'Admin outlet 2 tambah "Pinjaman Bank" (masuk, bukan untung): kunci %s (jangka IN06)\n', k2); if k2 <> 'IN06' then gagal := gagal + 1; end if;
    perform public.category_add('Jualan Online', 'sales');
    perform public.category_add('Ambil Owner', 'non_profit_out');
    reset role;
    select count(*) into n from public.categories where business_id = bizA and
      ((name = 'Pinjaman Bank' and type = 'In' and not counts_in_profit and not is_sales)
       or (name = 'Jualan Online' and type = 'In' and counts_in_profit and is_sales)
       or (name = 'Ambil Owner' and type = 'Out' and not counts_in_profit and not is_sales));
    res := res || format(E'Tiga jenis lain ditetapkan betul: %s (jangka 3)\n', n); if n <> 3 then gagal := gagal + 1; end if;

    perform set_config('request.jwt.claims', json_build_object('sub', uO, 'role', 'authenticated')::text, true);
    set local role authenticated;
    foreach s in array array['Kopi', 'Ingredients', 'Jualan POS', '', '   ', repeat('x', 41)] loop
      begin perform public.category_add(s, 'expense');
        res := res || format(E'Tambah nama "%s": DITERIMA (SALAH)\n', left(s, 12)); gagal := gagal + 1;
      exception when others then res := res || format(E'Tambah nama "%s": ditolak (betul)\n', left(s, 12)); end;
    end loop;
    begin perform public.category_add('Pelik', 'xyz');
      res := res || E'Tambah jenis tak sah: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Tambah jenis tak sah: ditolak (betul)\n'; end;
    -- nama sama dengan kategori Keluar tetapi untuk jenis Masuk juga ditolak (unik merentas jenis)
    begin perform public.category_add('Kopi', 'sales');
      res := res || E'Nama sama merentas jenis: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Nama sama merentas jenis: ditolak (betul)\n'; end;
    reset role;
    -- Syarikat B boleh guna nama yang sama
    perform set_config('request.jwt.claims', json_build_object('sub', uB, 'role', 'authenticated')::text, true);
    set local role authenticated;
    k := public.category_add('Kopi', 'expense');
    res := res || format(E'Syarikat B tambah "Kopi" sendiri: kunci %s (jangka OUT02)\n', k); if k <> 'OUT02' then gagal := gagal + 1; end if;
    reset role;

    -- ===== Kategori sistem dikunci =====
    perform set_config('request.jwt.claims', json_build_object('sub', uO, 'role', 'authenticated')::text, true);
    set local role authenticated;
    foreach s in array array['OUT06', 'INPOS', 'OUTREFUNDPOS'] loop
      begin perform public.category_update(s, 'Nama Baru', null);
        res := res || format(E'Tukar nama kategori sistem %s: DITERIMA (SALAH)\n', s); gagal := gagal + 1;
      exception when others then res := res || format(E'Tukar nama kategori sistem %s: ditolak (betul)\n', s); end;
      begin perform public.category_delete(s);
        res := res || format(E'Padam kategori sistem %s: DITERIMA (SALAH)\n', s); gagal := gagal + 1;
      exception when others then res := res || format(E'Padam kategori sistem %s: ditolak (betul)\n', s); end;
      begin perform public.category_set_active(s, false);
        res := res || format(E'Sembunyi kategori sistem %s: DITERIMA (SALAH)\n', s); gagal := gagal + 1;
      exception when others then res := res || format(E'Sembunyi kategori sistem %s: ditolak (betul)\n', s); end;
    end loop;
    reset role;

    -- ===== Cash out menunggu tutup shift guna nama lama =====
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    sh := public.pos_open_shift(out1, 100);
    perform public.pos_cash_move(sh, 'keluar', 5, 'Beli bahan', 'Ingredients');
    reset role;

    -- ===== Tukar nama kategori yang dipakai (admin outlet 1) =====
    perform set_config('request.jwt.claims', json_build_object('sub', uAd, 'role', 'authenticated')::text, true);
    set local role authenticated;
    perform public.category_update('OUT01', 'Bahan Mentah', null);
    reset role;
    select count(*) into n from public.transactions where business_id = bizA and category = 'Bahan Mentah';
    res := res || format(E'Transaksi lama ikut nama baru: %s (jangka 3)\n', n); if n <> 3 then gagal := gagal + 1; end if;
    select count(*) into n from public.transactions where business_id = bizA and category = 'Ingredients';
    res := res || format(E'Transaksi masih nama lama: %s (jangka 0)\n', n); if n <> 0 then gagal := gagal + 1; end if;
    select count(*) into n from public.transaction_audit where business_id = bizA and action = 'ubah' and new_data->>'category' = 'Bahan Mentah' and old_data->>'category' = 'Ingredients';
    res := res || format(E'Audit transaksi untuk tukar nama: %s baris (jangka 3)\n', n); if n <> 3 then gagal := gagal + 1; end if;
    select count(*) into n from public.pos_shift_moves where shift_id = sh and category = 'Bahan Mentah';
    res := res || format(E'Cash out menunggu ikut nama baru: %s (jangka 1)\n', n); if n <> 1 then gagal := gagal + 1; end if;
    select count(*) into n from public.categories where business_id = bizB and name = 'Ingredients';
    res := res || format(E'Kategori syarikat B tidak terjejas: %s (jangka 1)\n', n); if n <> 1 then gagal := gagal + 1; end if;
    select count(*) into n from public.category_audit where business_id = bizA and action = 'ubah' and category_key = 'OUT01' and old_data->>'name' = 'Ingredients' and new_data->>'name' = 'Bahan Mentah';
    res := res || format(E'Log audit kategori untuk tukar nama: %s (jangka 1)\n', n); if n <> 1 then gagal := gagal + 1; end if;

    -- ===== Padam: dipakai ditolak; cash out menunggu ditolak; tidak dipakai berjaya =====
    perform set_config('request.jwt.claims', json_build_object('sub', uO, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin perform public.category_delete('OUT01');
      res := res || E'Padam kategori yang ada transaksi: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || format(E'Padam kategori yang ada transaksi: ditolak (betul) — %s\n', sqlerrm); end;
    perform public.category_add('Parkir', 'expense');
    reset role;
    select key into k from public.categories where business_id = bizA and name = 'Parkir';
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    perform public.pos_cash_move(sh, 'keluar', 2, 'Parkir', 'Parkir');
    reset role;
    perform set_config('request.jwt.claims', json_build_object('sub', uO, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin perform public.category_delete(k);
      res := res || E'Padam kategori dengan cash out menunggu: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Padam kategori dengan cash out menunggu: ditolak (betul)\n'; end;
    perform public.category_delete('OUT07');   -- "Kopi" tak dipakai
    reset role;
    select count(*) into n from public.categories where business_id = bizA and key = 'OUT07';
    res := res || format(E'Padam kategori tak dipakai: tinggal %s (jangka 0)\n', n); if n <> 0 then gagal := gagal + 1; end if;
    select count(*) into n from public.category_audit where business_id = bizA and action = 'padam' and category_key = 'OUT07' and old_data->>'name' = 'Kopi';
    res := res || format(E'Log audit padam: %s (jangka 1)\n', n); if n <> 1 then gagal := gagal + 1; end if;

    -- ===== Tutup shift selepas tukar nama: cash out masuk Rekod guna nama baru (tiada ralat FK) =====
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    perform public.pos_close_shift(sh, 93);
    reset role;
    select count(*) into n from public.transactions where business_id = bizA and category = 'Bahan Mentah' and amount = 5 and reference_no like 'SHIFT-%';
    res := res || format(E'Tutup shift: cash out masuk Rekod dengan nama baru: %s (jangka 1)\n', n); if n <> 1 then gagal := gagal + 1; end if;
    select count(*) into n from public.transactions where business_id = bizA and category = 'Parkir' and amount = 2;
    res := res || format(E'Tutup shift: cash out Parkir masuk Rekod: %s (jangka 1)\n', n); if n <> 1 then gagal := gagal + 1; end if;

    -- ===== Tukar jenis =====
    perform set_config('request.jwt.claims', json_build_object('sub', uO, 'role', 'authenticated')::text, true);
    set local role authenticated;
    perform public.category_update('IN01', 'Shop Sales', 'income');
    begin perform public.category_update('IN01', 'Shop Sales', 'expense');
      res := res || E'Tukar Masuk jadi Keluar: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Tukar Masuk jadi Keluar: ditolak (betul)\n'; end;
    begin perform public.category_update('IN01', 'Owner Money Added', null);
      res := res || E'Tukar nama jadi nama sedia ada: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Tukar nama jadi nama sedia ada: ditolak (betul)\n'; end;
    reset role;
    select count(*) into n from public.categories where business_id = bizA and key = 'IN01' and counts_in_profit and not is_sales and type = 'In';
    res := res || format(E'"Shop Sales" ditukar jadi pendapatan lain: %s (jangka 1)\n', n); if n <> 1 then gagal := gagal + 1; end if;

    -- ===== Sembunyi / tunjuk =====
    perform set_config('request.jwt.claims', json_build_object('sub', uAd, 'role', 'authenticated')::text, true);
    set local role authenticated;
    perform public.category_set_active('IN05', false);
    reset role;
    select count(*) into n from public.categories where business_id = bizA and key = 'IN05' and not active;
    res := res || format(E'Sembunyi kategori: %s (jangka 1, data lama kekal)\n', n); if n <> 1 then gagal := gagal + 1; end if;
    set local role authenticated;
    perform public.category_set_active('IN05', true);
    reset role;
    select count(*) into n from public.category_audit where business_id = bizA and category_key = 'IN05' and action in ('sembunyi', 'tunjuk');
    res := res || format(E'Log audit sembunyi + tunjuk: %s (jangka 2)\n', n); if n <> 2 then gagal := gagal + 1; end if;

    -- ===== Pengasingan syarikat =====
    perform set_config('request.jwt.claims', json_build_object('sub', uB, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin perform public.category_update('IN05', 'Cuba', null);       -- IN05 hanya wujud dalam syarikat A
      res := res || E'Owner B tukar kategori syarikat A: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Owner B tukar kategori syarikat A: ditolak (betul)\n'; end;
    begin perform public.category_delete('IN05');
      res := res || E'Owner B padam kategori syarikat A: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Owner B padam kategori syarikat A: ditolak (betul)\n'; end;
    select count(*) into n from public.category_audit where category_key in ('OUT01', 'IN05', 'OUT07');
    res := res || format(E'Owner B nampak log audit syarikat A: %s baris (jangka 0)\n', n); if n <> 0 then gagal := gagal + 1; end if;
    select count(*) into n from public.categories where name = 'Pinjaman Bank';
    res := res || format(E'Owner B nampak kategori syarikat A: %s (jangka 0)\n', n); if n <> 0 then gagal := gagal + 1; end if;
    reset role;
    select count(*) into n from public.categories where business_id = bizA and key = 'IN05' and name = 'Owner Money Added';
    res := res || format(E'Kategori syarikat A utuh: %s (jangka 1)\n', n); if n <> 1 then gagal := gagal + 1; end if;

    -- ===== Log audit: siapa boleh baca =====
    foreach s in array array['owner', 'admin', 'manager', 'staff'] loop
      perform set_config('request.jwt.claims', json_build_object('sub', case s when 'owner' then uO when 'admin' then uAd when 'manager' then uM else uS end, 'role', 'authenticated')::text, true);
      set local role authenticated;
      select count(*) into n from public.category_audit;
      res := res || format(E'%s baca log audit kategori: %s baris (jangka %s)\n', s, n, case when s in ('owner', 'admin') then '> 0' else '0' end);
      if (s in ('owner', 'admin') and n = 0) or (s in ('manager', 'staff') and n <> 0) then gagal := gagal + 1; end if;
      reset role;
    end loop;
    -- Log audit tak boleh diubah atau dipadam (walau oleh pemilik jadual)
    begin update public.category_audit set action = 'padam' where business_id = bizA;
      res := res || E'Ubah log audit: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Ubah log audit: ditolak (betul)\n'; end;
    begin delete from public.category_audit where business_id = bizA;
      res := res || E'Padam log audit: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Padam log audit: ditolak (betul)\n'; end;

    -- ===== FK masih melindungi: kategori yang ada transaksi tak boleh dipadam terus =====
    begin delete from public.categories where business_id = bizA and key = 'OUT01';
      res := res || E'Padam terus kategori yang ada transaksi (pemilik jadual): DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Padam terus kategori yang ada transaksi (pemilik jadual): ditolak oleh FK (betul)\n'; end;

    -- ===== anon =====
    set local role anon;
    begin perform public.category_add('Anon', 'expense');
      res := res || E'anon panggil category_add: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'anon panggil category_add: ditolak (betul)\n'; end;
    reset role;
  end;
  raise exception E'HASIL UJIAN (% gagal)\n%', gagal, res;
end $$;
