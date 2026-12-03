-- Ujian Fasa 36: asingkan outlet menjadi syarikat sendiri (semua dibatalkan). Hasil keluar sebagai ralat "HASIL UJIAN".
-- Syarikat A (business): outlet A1 (kekal), A2 (dipindah), A3 (kekal). Owner A di A1; admin A1; admin + manager A2.
-- Syarikat C: owner sahaja (untuk uji pengasingan). Memerlukan Fasa 36 (fungsi asingkan_outlet).
do $$
declare res text := ''; gagal int := 0; n int; n2 int; got text; newb uuid; newb2 uuid; bizA uuid; bizC uuid; nama text;
  uOwner uuid := gen_random_uuid(); uAd1 uuid := gen_random_uuid(); uAd2 uuid := gen_random_uuid();
  uMgr2 uuid := gen_random_uuid(); uOwner2 uuid := gen_random_uuid(); uC uuid := gen_random_uuid();
  a1 uuid; a2 uuid; a3 uuid; c1 uuid;
  v2 uuid; e1 uuid; e2 uuid; i1 uuid; i2 uuid; m1 uuid; m2 uuid; g2 uuid; sh2 uuid; sh1 uuid; o2 uuid; o1 uuid; oi2 uuid; rf2 uuid; pr2 uuid;
  t1 bigint; t2 bigint; t2b bigint; tags text;
  tbl text; ncnt_old int; ncnt_new int;
begin
  begin
    -- Polisi baca permissive production yang tiada dalam harness (tiru production; dibatalkan bersama rollback).
    -- tenant_isolation (restrictive, sebenar dalam repo) tetap memagari ketiga-tiganya.
    if not exists (select 1 from pg_policies where tablename = 'categories' and cmd = 'SELECT' and permissive = 'PERMISSIVE') then
      create policy "uji login baca kategori" on public.categories for select to authenticated using (true);
    end if;
    if not exists (select 1 from pg_policies where tablename = 'payment_methods' and cmd = 'SELECT' and permissive = 'PERMISSIVE') then
      create policy "uji login baca payment method" on public.payment_methods for select to authenticated using (true);
    end if;
    if not exists (select 1 from pg_policies where tablename = 'outlets' and cmd = 'SELECT' and permissive = 'PERMISSIVE') then
      create policy "uji baca outlet sendiri" on public.outlets for select to authenticated
        using (id in (select outlet_id from public.staff_profiles where user_id = (select auth.uid())));
    end if;
    insert into auth.users (id, email, aud, role) values
      (uOwner, 'uji-f36-owner@example.com', 'authenticated', 'authenticated'), (uAd1, 'uji-f36-ad1@example.com', 'authenticated', 'authenticated'),
      (uAd2, 'uji-f36-ad2@example.com', 'authenticated', 'authenticated'), (uMgr2, 'uji-f36-mgr2@example.com', 'authenticated', 'authenticated'),
      (uOwner2, 'uji-f36-owner2@example.com', 'authenticated', 'authenticated'), (uC, 'uji-f36-c@example.com', 'authenticated', 'authenticated');
    insert into public.businesses (name, plan) values ('UJI F36 A', 'business') returning id into bizA;
    insert into public.businesses (name, plan) values ('UJI F36 C', 'business') returning id into bizC;
    insert into public.outlets (business_id, name) values (bizA, 'UJI F36 A1') returning id into a1;
    insert into public.outlets (business_id, name) values (bizA, 'UJI F36 A2') returning id into a2;
    insert into public.outlets (business_id, name) values (bizA, 'UJI F36 A3') returning id into a3;
    insert into public.outlets (business_id, name) values (bizC, 'UJI F36 C1') returning id into c1;
    insert into public.staff_profiles (user_id, business_id, outlet_id, role) values
      (uOwner, bizA, a1, 'owner'), (uAd1, bizA, a1, 'admin'), (uAd2, bizA, a2, 'admin'), (uMgr2, bizA, a2, 'manager'), (uC, bizC, c1, 'owner');
    insert into public.payment_methods (business_id, name) values (bizA, 'Tunai'), (bizA, 'QR'), (bizC, 'Tunai');
    insert into public.categories (business_id, key, name, type, counts_in_profit, is_sales) values
      (bizA, 'IN01', 'Shop Sales', 'In', true, true), (bizA, 'OUT06', 'Staff Wages', 'Out', true, false),
      (bizA, 'OUT01', 'Ingredients', 'Out', true, false), (bizC, 'IN01', 'Shop Sales', 'In', true, true);
    insert into public.category_audit (business_id, action, category_key, old_data, new_data) values (bizA, 'tambah', 'X', null, '{}'::jsonb);

    -- Data di A1 (kekal) dan A2 (dipindah)
    insert into public.transactions (business_id, transaction_date, type, category, amount, description, payment_method, outlet_id, created_by) values
      (bizA, current_date, 'In', 'Shop Sales', 100, 'a1', 'Tunai', a1, uOwner) returning id into t1;
    insert into public.transactions (business_id, transaction_date, type, category, amount, description, payment_method, outlet_id, created_by) values
      (bizA, current_date, 'In', 'Shop Sales', 200, 'a2', 'QR', a2, uAd2) returning id into t2;
    insert into public.transactions (business_id, transaction_date, type, category, amount, description, payment_method, outlet_id, created_by) values
      (bizA, current_date, 'Out', 'Ingredients', 30, 'a2b', 'Tunai', a2, uAd2) returning id into t2b;
    insert into public.transaction_audit (business_id, outlet_id, transaction_id, action, old_data, note) values
      (bizA, a1, t1, 'ubah', '{"x":1}'::jsonb, 'audit a1'), (bizA, a2, t2, 'ubah', '{"x":2}'::jsonb, 'audit a2');
    insert into public.inventory_items (business_id, outlet_id, name) values (bizA, a1, 'Beras A1') returning id into i1;
    insert into public.inventory_items (business_id, outlet_id, name) values (bizA, a2, 'Beras A2') returning id into i2;
    insert into public.ingredient_costs (business_id, inventory_item_id, outlet_id, unit_price) values (bizA, i2, a2, 3);
    insert into public.employees (business_id, outlet_id, name, pay_type, rate) values (bizA, a1, 'Pekerja A1', 'harian', 50) returning id into e1;
    insert into public.employees (business_id, outlet_id, name, pay_type, rate) values (bizA, a2, 'Pekerja A2', 'harian', 50) returning id into e2;
    perform set_config('request.jwt.claims', json_build_object('sub', uAd2, 'role', 'authenticated')::text, true);
    insert into public.attendance (business_id, employee_id, work_date, status, marked_by) values (bizA, e2, current_date - 3, 'hadir', uAd2), (bizA, e1, current_date - 3, 'hadir', uAd1);
    insert into public.attendance_audit (business_id, outlet_id, employee_id, work_date, action, reason) values
      (bizA, a2, e2, current_date - 3, 'ubah', 'audit a2'), (bizA, a1, e1, current_date - 3, 'ubah', 'audit a1');
    insert into public.payroll (business_id, employee_id, period_start, period_end, pay_type, rate, base_amount, status, transaction_id)
      values (bizA, e2, current_date - 7, current_date - 1, 'harian', 50, 150, 'dibayar', t2b) returning id into pr2;
    insert into public.payroll_days (business_id, employee_id, work_date, payroll_id) values (bizA, e2, current_date - 3, pr2);
    insert into public.salary_advances (business_id, employee_id, amount) values (bizA, e2, 20);
    insert into public.menu_categories (business_id, outlet_id, name) values (bizA, a1, 'Kategori A1'), (bizA, a2, 'Kategori A2');
    insert into public.menu_items (business_id, outlet_id, name) values (bizA, a1, 'Nasi A1') returning id into m1;
    insert into public.menu_items (business_id, outlet_id, name) values (bizA, a2, 'Nasi A2') returning id into m2;
    insert into public.menu_variants (business_id, menu_item_id, name, price) values (bizA, m2, 'Besar', 8) returning id into v2;
    insert into public.menu_ingredients (business_id, menu_item_id, inventory_item_id, outlet_id, qty) values (bizA, m2, i2, a2, 1);
    insert into public.menu_modifier_groups (business_id, outlet_id, name) values (bizA, a2, 'Tahap pedas') returning id into g2;
    insert into public.menu_modifier_options (business_id, group_id, name) values (bizA, g2, 'Pedas');
    insert into public.menu_modifier_links (business_id, group_id, menu_item_id) values (bizA, g2, m2);
    insert into public.pos_settings (business_id, outlet_id) values (bizA, a1), (bizA, a2);
    insert into public.pos_shifts (business_id, outlet_id, opened_by, opening_float) values (bizA, a1, uOwner, 50) returning id into sh1;
    insert into public.pos_shifts (business_id, outlet_id, opened_by, opening_float) values (bizA, a2, uAd2, 50) returning id into sh2;
    insert into public.pos_shift_moves (business_id, shift_id, outlet_id, kind, amount, reason, created_by) values (bizA, sh2, a2, 'keluar', 5, 'ais', uAd2);
    insert into public.pos_orders (business_id, outlet_id, status, total, subtotal, shift_id, created_by) values (bizA, a1, 'dibayar', 10, 10, sh1, uOwner) returning id into o1;
    insert into public.pos_orders (business_id, outlet_id, status, total, subtotal, shift_id, created_by, transaction_id) values (bizA, a2, 'dibayar', 8, 8, sh2, uAd2, t2) returning id into o2;
    insert into public.pos_order_items (business_id, order_id, menu_item_id, variant_id, name, unit_price, qty, created_by) values (bizA, o2, m2, v2, 'Nasi A2', 8, 1, uAd2) returning id into oi2;
    insert into public.pos_refunds (id, business_id, order_id, outlet_id, amount, payment_method, reason, created_by) values (gen_random_uuid(), bizA, o2, a2, 8, 'Tunai', 'uji', uAd2) returning id into rf2;
    insert into public.pos_refund_items (business_id, refund_id, order_item_id, qty, amount) values (bizA, rf2, oi2, 1, 8);
    insert into public.staff_invites (business_id, outlet_id, role, token, created_by, expires_at) values (bizA, a2, 'admin', 'uji-f36-token', uAd2, now() + interval '5 days');

    -- ===== Siapa tak boleh panggil =====
    foreach tags in array array['owner', 'admin'] loop
      perform set_config('request.jwt.claims', json_build_object('sub', case tags when 'owner' then uOwner else uAd2 end, 'role', 'authenticated')::text, true);
      set local role authenticated;
      begin perform public.asingkan_outlet(a2, 'Hack', uAd2);
        res := res || format(E'%s panggil asingkan_outlet: DITERIMA (SALAH)\n', tags); gagal := gagal + 1;
      exception when others then res := res || format(E'%s panggil asingkan_outlet: ditolak (betul)\n', tags); end;
      reset role;
    end loop;
    set local role anon;
    begin perform public.asingkan_outlet(a2, 'Hack', uAd2);
      res := res || E'anon panggil asingkan_outlet: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'anon panggil asingkan_outlet: ditolak (betul)\n'; end;
    reset role;
    begin select count(*) into n from public.business_split_log; reset role;
      set local role authenticated; begin perform 1 from public.business_split_log;
        res := res || E'authenticated baca business_split_log: DITERIMA (SALAH)\n'; gagal := gagal + 1;
      exception when others then res := res || E'authenticated baca business_split_log: ditolak (betul)\n'; end; reset role;
    end;

    -- ===== Kes ditolak sebelum sebarang perubahan =====
    begin perform public.asingkan_outlet(gen_random_uuid(), 'X', uAd2);
      res := res || E'outlet tak wujud: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'outlet tak wujud: ditolak (betul)\n'; end;
    begin perform public.asingkan_outlet(c1, 'X', uC);
      res := res || E'satu-satunya outlet syarikat: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'satu-satunya outlet syarikat: ditolak (betul)\n'; end;
    begin perform public.asingkan_outlet(a2, '   ', uAd2);
      res := res || E'nama kosong: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'nama kosong: ditolak (betul)\n'; end;
    begin perform public.asingkan_outlet(a2, 'X', uAd1);
      res := res || E'pemilik akaun outlet lain: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'pemilik akaun outlet lain: ditolak (betul)\n'; end;
    begin
      insert into public.staff_profiles (user_id, business_id, outlet_id, role) values (uOwner2, bizA, a2, 'owner');
      perform public.asingkan_outlet(a2, 'X', uAd2);
      res := res || E'ada owner lain di outlet: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'ada owner lain di outlet: ditolak (betul)\n'; end;
    delete from public.staff_profiles where user_id = uOwner2;
    select count(*) into n from public.businesses where name like 'UJI F36%';
    res := res || format(E'selepas semua penolakan, syarikat masih 2: %s\n', case when n = 2 then 'OK' else 'GAGAL' end);
    if n <> 2 then gagal := gagal + 1; end if;

    -- ===== Gagal separuh jalan = rollback penuh (gaji A2 dibayar guna transaksi A1) =====
    update public.payroll set transaction_id = t1 where id = pr2;
    set local session_replication_role = replica;
    begin perform public.asingkan_outlet(a2, 'UJI F36 B', uAd2);
      res := res || E'rujukan silang syarikat: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then got := sqlerrm; res := res || format(E'rujukan silang syarikat: ditolak (betul): %s\n', left(got, 60)); end;
    set local session_replication_role = origin;
    select count(*) into n from public.businesses where name = 'UJI F36 B';
    select count(*) into n2 from public.outlets where id = a2 and business_id = bizA;
    res := res || format(E'rollback penuh (tiada syarikat baru, A2 masih di A): %s\n', case when n = 0 and n2 = 1 then 'OK' else 'GAGAL' end);
    if not (n = 0 and n2 = 1) then gagal := gagal + 1; end if;
    update public.payroll set transaction_id = t2b where id = pr2;

    -- ===== Tanpa replica: ditolak sebelum mengubah apa-apa =====
    begin perform public.asingkan_outlet(a2, 'UJI F36 B', uAd2);
      res := res || E'tanpa session_replication_role=replica: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || format(E'tanpa session_replication_role=replica: ditolak (betul): %s\n', left(sqlerrm, 40)); end;
    select count(*) into n from public.outlets where id = a2 and business_id = bizA;
    res := res || format(E'tanpa replica: tiada apa berubah: %s\n', case when n = 1 then 'OK' else 'GAGAL' end);
    if n <> 1 then gagal := gagal + 1; end if;

    -- ===== Pindah sebenar =====
    set local session_replication_role = replica;
    newb := public.asingkan_outlet(a2, 'UJI F36 B', uAd2);
    set local session_replication_role = origin;
    res := res || format(E'asingkan_outlet berjaya: %s\n', case when newb is not null and newb <> bizA then 'OK' else 'GAGAL' end);
    if newb is null or newb = bizA then gagal := gagal + 1; end if;

    -- syarikat baru: pakej disalin
    select count(*) into n from public.businesses where id = newb and name = 'UJI F36 B' and plan = 'business';
    res := res || format(E'syarikat baru nama + pakej disalin: %s\n', case when n = 1 then 'OK' else 'GAGAL' end);
    if n <> 1 then gagal := gagal + 1; end if;

    -- kategori & kaedah bayar disalin, asal tak berubah
    select count(*) into n from public.categories where business_id = newb;
    select count(*) into n2 from public.categories where business_id = bizA;
    res := res || format(E'kategori disalin (baru 3, asal kekal 3): %s\n', case when n = 3 and n2 = 3 then 'OK' else 'GAGAL' end);
    if not (n = 3 and n2 = 3) then gagal := gagal + 1; end if;
    select count(*) into n from public.payment_methods where business_id = newb;
    select count(*) into n2 from public.payment_methods where business_id = bizA;
    res := res || format(E'kaedah bayar disalin (baru 2, asal kekal 2): %s\n', case when n = 2 and n2 = 2 then 'OK' else 'GAGAL' end);
    if not (n = 2 and n2 = 2) then gagal := gagal + 1; end if;

    -- outlet & akaun
    select count(*) into n from public.outlets where id = a2 and business_id = newb;
    select count(*) into n2 from public.outlets where business_id = bizA and id in (a1, a3);
    res := res || format(E'A2 di syarikat baru, A1+A3 kekal: %s\n', case when n = 1 and n2 = 2 then 'OK' else 'GAGAL' end);
    if not (n = 1 and n2 = 2) then gagal := gagal + 1; end if;
    select count(*) into n from public.staff_profiles where user_id = uAd2 and business_id = newb and role = 'owner';
    res := res || format(E'pemilik dinaikkan owner di syarikat baru: %s\n', case when n = 1 then 'OK' else 'GAGAL' end);
    if n <> 1 then gagal := gagal + 1; end if;
    select count(*) into n from public.staff_profiles where user_id = uMgr2 and business_id = newb and role = 'manager';
    res := res || format(E'manager A2 ikut pindah, kekal manager: %s\n', case when n = 1 then 'OK' else 'GAGAL' end);
    if n <> 1 then gagal := gagal + 1; end if;
    select count(*) into n from public.staff_profiles where user_id in (uOwner, uAd1) and business_id = bizA;
    res := res || format(E'owner + admin A1 kekal di syarikat asal: %s\n', case when n = 2 then 'OK' else 'GAGAL' end);
    if n <> 2 then gagal := gagal + 1; end if;

    -- baris data A2 semua di syarikat baru; baris A1 semua kekal
    foreach tbl in array array['transactions','transaction_audit','inventory_items','inventory_stock_logs','ingredient_costs','employees','attendance_audit','menu_categories','menu_items','menu_modifier_groups','pos_settings','pos_shifts','pos_shift_moves','pos_orders','staff_invites'] loop
      execute format('select count(*) from public.%I where outlet_id = $1 and business_id <> $2', tbl) into n using a2, newb;
      execute format('select count(*) from public.%I where outlet_id = $1 and business_id = $2', tbl) into n2 using a2, newb;
      execute format('select count(*) from public.%I where outlet_id = $1 and business_id <> $2', tbl) into ncnt_old using a1, bizA;
      res := res || format(E'%s: A2 semua baru (%s baris), A1 tak terusik: %s\n', tbl, n2, case when n = 0 and ncnt_old = 0 then 'OK' else 'GAGAL' end);
      if not (n = 0 and ncnt_old = 0) then gagal := gagal + 1; end if;
    end loop;
    foreach tbl in array array['transactions','transaction_audit','inventory_items','employees','pos_orders','pos_shifts','menu_items','menu_modifier_groups','staff_invites'] loop
      execute format('select count(*) from public.%I where outlet_id = $1', tbl) into n using a2;
      res := res || format(E'%s: A2 ada data untuk dipindah (n>0): %s\n', tbl, case when n > 0 then 'OK' else 'GAGAL' end);
      if n = 0 then gagal := gagal + 1; end if;
    end loop;
    -- jadual anak (tiada outlet_id)
    select count(*) into n from public.attendance where employee_id = e2 and business_id = newb;
    select count(*) into n2 from public.attendance where employee_id = e1 and business_id = bizA;
    res := res || format(E'attendance: A2 pindah, A1 kekal: %s\n', case when n = 1 and n2 = 1 then 'OK' else 'GAGAL' end);
    if not (n = 1 and n2 = 1) then gagal := gagal + 1; end if;
    select count(*) into n from public.payroll where id = pr2 and business_id = newb;
    select count(*) into n2 from public.payroll_days where payroll_id = pr2 and business_id = newb;
    res := res || format(E'payroll + payroll_days pindah: %s\n', case when n = 1 and n2 = 1 then 'OK' else 'GAGAL' end);
    if not (n = 1 and n2 = 1) then gagal := gagal + 1; end if;
    select count(*) into n from public.salary_advances where employee_id = e2 and business_id = newb;
    res := res || format(E'salary_advances pindah: %s\n', case when n = 1 then 'OK' else 'GAGAL' end);
    if n <> 1 then gagal := gagal + 1; end if;
    select count(*) into n from public.menu_variants where menu_item_id = m2 and business_id = newb;
    select count(*) into n2 from public.menu_ingredients where menu_item_id = m2 and business_id = newb;
    res := res || format(E'menu_variants + menu_ingredients pindah: %s\n', case when n = 1 and n2 = 1 then 'OK' else 'GAGAL' end);
    if not (n = 1 and n2 = 1) then gagal := gagal + 1; end if;
    select count(*) into n from public.menu_modifier_options where group_id = g2 and business_id = newb;
    select count(*) into n2 from public.menu_modifier_links where group_id = g2 and business_id = newb;
    res := res || format(E'modifier options + links pindah: %s\n', case when n = 1 and n2 = 1 then 'OK' else 'GAGAL' end);
    if not (n = 1 and n2 = 1) then gagal := gagal + 1; end if;
    select count(*) into n from public.pos_order_items where order_id = o2 and business_id = newb;
    select count(*) into n2 from public.pos_refunds where order_id = o2 and business_id = newb;
    res := res || format(E'pos_order_items + pos_refunds pindah: %s\n', case when n = 1 and n2 = 1 then 'OK' else 'GAGAL' end);
    if not (n = 1 and n2 = 1) then gagal := gagal + 1; end if;
    select count(*) into n from public.pos_refund_items where refund_id = rf2 and business_id = newb;
    res := res || format(E'pos_refund_items pindah: %s\n', case when n = 1 then 'OK' else 'GAGAL' end);
    if n <> 1 then gagal := gagal + 1; end if;
    select count(*) into n from public.pos_order_items i join public.pos_orders o on o.id = i.order_id where o.outlet_id = a1 and i.business_id = bizA;
    res := res || format(E'pos_order_items A1 kekal: %s\n', case when n = 0 then 'OK (tiada item A1 dalam fixture)' else 'OK' end);

    -- category_audit kekal pada syarikat asal
    select count(*) into n from public.category_audit where business_id = newb;
    res := res || format(E'category_audit tak ikut pindah: %s\n', case when n = 0 then 'OK' else 'GAGAL' end);
    if n <> 0 then gagal := gagal + 1; end if;

    -- kandungan audit tak berubah
    select count(*) into n from public.transaction_audit where transaction_id = t2 and old_data = '{"x":2}'::jsonb and note = 'audit a2' and business_id = newb;
    res := res || format(E'kandungan audit tak berubah (hanya business_id): %s\n', case when n = 1 then 'OK' else 'GAGAL' end);
    if n <> 1 then gagal := gagal + 1; end if;

    -- log
    select count(*) into n from public.business_split_log where old_business = bizA and new_business = newb and outlet_id = a2 and owner_user = uAd2 and (moved->>'transactions')::int = 2;
    res := res || format(E'business_split_log direkod (transaksi dipindah = 2): %s\n', case when n = 1 then 'OK' else 'GAGAL' end);
    if n <> 1 then gagal := gagal + 1; end if;

    -- ===== RLS: pengasingan selepas pindah =====
    -- owner syarikat asal: tak nampak apa-apa milik A2
    perform set_config('request.jwt.claims', json_build_object('sub', uOwner, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.transactions where outlet_id = a2;
    select count(*) into n2 from public.transactions where outlet_id = a1;
    res := res || format(E'owner lama: nampak transaksi A2 = %s (jangka 0), A1 = %s (jangka 1): %s\n', n, n2, case when n = 0 and n2 = 1 then 'OK' else 'GAGAL' end);
    if not (n = 0 and n2 = 1) then gagal := gagal + 1; end if;
    select count(*) into n from public.transaction_audit where outlet_id = a2;
    res := res || format(E'owner lama: nampak audit A2 = %s (jangka 0): %s\n', n, case when n = 0 then 'OK' else 'GAGAL' end);
    if n <> 0 then gagal := gagal + 1; end if;
    select count(*) into n from public.employees where outlet_id = a2;
    select count(*) into n2 from public.outlets where id = a2;
    res := res || format(E'owner lama: nampak pekerja A2 = %s, outlet A2 = %s (jangka 0,0): %s\n', n, n2, case when n = 0 and n2 = 0 then 'OK' else 'GAGAL' end);
    if not (n = 0 and n2 = 0) then gagal := gagal + 1; end if;
    select count(*) into n from public.menu_items where outlet_id = a2;
    select count(*) into n2 from public.pos_orders where outlet_id = a2;
    res := res || format(E'owner lama: nampak menu A2 = %s, order POS A2 = %s (jangka 0,0): %s\n', n, n2, case when n = 0 and n2 = 0 then 'OK' else 'GAGAL' end);
    if not (n = 0 and n2 = 0) then gagal := gagal + 1; end if;
    select count(*) into n from public.staff_profiles where outlet_id = a2;
    res := res || format(E'owner lama: nampak akaun staf A2 = %s (jangka 0): %s\n', n, case when n = 0 then 'OK' else 'GAGAL' end);
    if n <> 0 then gagal := gagal + 1; end if;
    -- owner lama cuba tulis ke outlet A2
    begin insert into public.transactions (business_id, transaction_date, type, category, amount, description, payment_method, outlet_id, created_by)
      values (bizA, current_date, 'In', 'Shop Sales', 1, 'hack', 'Tunai', a2, uOwner);
      res := res || E'owner lama tulis ke A2 (business lama): DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'owner lama tulis ke A2 (business lama): ditolak (betul)\n'; end;
    reset role;

    -- owner baru (dahulu admin A2): nampak A2 sahaja
    perform set_config('request.jwt.claims', json_build_object('sub', uAd2, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.transactions where outlet_id = a2;
    select count(*) into n2 from public.transactions where outlet_id in (a1, a3);
    res := res || format(E'owner baru: transaksi A2 = %s (jangka 2), transaksi A1/A3 = %s (jangka 0): %s\n', n, n2, case when n = 2 and n2 = 0 then 'OK' else 'GAGAL' end);
    if not (n = 2 and n2 = 0) then gagal := gagal + 1; end if;
    select count(*) into n from public.transaction_audit;
    res := res || format(E'owner baru: audit nampak = %s (jangka 1, milik A2): %s\n', n, case when n = 1 then 'OK' else 'GAGAL' end);
    if n <> 1 then gagal := gagal + 1; end if;
    select count(*) into n from public.outlets;
    select count(*) into n2 from public.staff_profiles;
    res := res || format(E'owner baru: outlet nampak = %s (jangka 1), akaun nampak = %s (jangka 2): %s\n', n, n2, case when n = 1 and n2 = 2 then 'OK' else 'GAGAL' end);
    if not (n = 1 and n2 = 2) then gagal := gagal + 1; end if;
    select count(*) into n from public.employees;
    select count(*) into n2 from public.menu_items;
    res := res || format(E'owner baru: pekerja = %s, menu = %s (jangka 1,1): %s\n', n, n2, case when n = 1 and n2 = 1 then 'OK' else 'GAGAL' end);
    if not (n = 1 and n2 = 1) then gagal := gagal + 1; end if;
    select count(*) into n from public.categories;
    select count(*) into n2 from public.payment_methods;
    res := res || format(E'owner baru: kategori = %s (jangka 3), kaedah bayar = %s (jangka 2): %s\n', n, n2, case when n = 3 and n2 = 2 then 'OK' else 'GAGAL' end);
    if not (n = 3 and n2 = 2) then gagal := gagal + 1; end if;
    select public.current_plan() into got;
    res := res || format(E'owner baru: current_plan = %s (jangka business): %s\n', got, case when got = 'business' then 'OK' else 'GAGAL' end);
    if got is distinct from 'business' then gagal := gagal + 1; end if;
    -- owner baru boleh tambah transaksi di A2 (guna kategori + kaedah bayar yang disalin)
    begin insert into public.transactions (business_id, transaction_date, type, category, amount, description, payment_method, outlet_id, created_by)
      values (newb, current_date, 'In', 'Shop Sales', 5, 'selepas pindah', 'Tunai', a2, uAd2);
      res := res || E'owner baru tambah transaksi (kategori disalin): OK\n';
    exception when others then res := res || format(E'owner baru tambah transaksi: DITOLAK (SALAH): %s\n', left(sqlerrm, 80)); gagal := gagal + 1; end;
    -- owner baru tak boleh tulis ke business lama
    begin insert into public.transactions (business_id, transaction_date, type, category, amount, description, payment_method, outlet_id, created_by)
      values (bizA, current_date, 'In', 'Shop Sales', 1, 'hack', 'Tunai', a1, uAd2);
      res := res || E'owner baru tulis ke A1 (business lama): DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'owner baru tulis ke A1 (business lama): ditolak (betul)\n'; end;
    reset role;

    -- manager yang ikut pindah: nampak A2 sahaja
    perform set_config('request.jwt.claims', json_build_object('sub', uMgr2, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.transactions where outlet_id in (a1, a3);
    res := res || format(E'manager A2 (dalam syarikat baru): nampak transaksi A1 = %s (jangka 0): %s\n', n, case when n = 0 then 'OK' else 'GAGAL' end);
    if n <> 0 then gagal := gagal + 1; end if;
    reset role;

    -- syarikat C tak terusik
    select count(*) into n from public.outlets where business_id = bizC and id = c1;
    select count(*) into n2 from public.categories where business_id = bizC;
    res := res || format(E'syarikat C tak terusik: %s\n', case when n = 1 and n2 = 1 then 'OK' else 'GAGAL' end);
    if not (n = 1 and n2 = 1) then gagal := gagal + 1; end if;

    -- ===== Pindah kali kedua: A3 pula (membuktikan ia boleh diulang; A1 kekal) =====
    insert into auth.users (id, email, aud, role) values (uOwner2, 'uji-f36-owner2@example.com', 'authenticated', 'authenticated') on conflict do nothing;
    insert into public.staff_profiles (user_id, business_id, outlet_id, role) values (uOwner2, bizA, a3, 'admin');
    set local session_replication_role = replica;
    newb2 := public.asingkan_outlet(a3, 'UJI F36 D', uOwner2);
    set local session_replication_role = origin;
    select count(*) into n from public.outlets where business_id = bizA;
    res := res || format(E'pindah A3 pula: A1 sahaja kekal di asal, syarikat baru berbeza: %s\n', case when n = 1 and newb2 <> newb and newb2 <> bizA then 'OK' else 'GAGAL' end);
    if not (n = 1 and newb2 <> newb and newb2 <> bizA) then gagal := gagal + 1; end if;
    begin perform public.asingkan_outlet(a1, 'UJI F36 E', uOwner);
      res := res || E'asingkan outlet terakhir: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'asingkan outlet terakhir: ditolak (betul)\n'; end;

    raise exception E'HASIL UJIAN (% gagal)\n%', gagal, res;
  end;
end $$;
