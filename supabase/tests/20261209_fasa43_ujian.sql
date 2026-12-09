-- Ujian Fasa 43: pecah bil POS ikut item (pos_split_order). Semua dibatalkan; hasil keluar sebagai ralat "HASIL UJIAN".
-- Syarikat A: owner, admin outlet 2, staff outlet 1. Syarikat B: owner.
do $$
declare res text := ''; gagal int := 0; n int; s text; num numeric; j jsonb; lbl text;
  uO uuid := gen_random_uuid(); uAd2 uuid := gen_random_uuid(); uS uuid := gen_random_uuid(); uB uuid := gen_random_uuid();
  bizA uuid; bizB uuid; out1 uuid; out2 uuid; outB uuid;
  mNasi uuid; mAyam uuid; mTelur uuid; mTeh uuid; mMee uuid;
  ord uuid := gen_random_uuid(); nw uuid := gen_random_uuid(); nw2 uuid := gen_random_uuid(); lain uuid := gen_random_uuid();
  itN uuid := gen_random_uuid(); itA uuid := gen_random_uuid(); itT uuid := gen_random_uuid();
  itTeh uuid := gen_random_uuid(); itMee uuid := gen_random_uuid(); itBuang uuid := gen_random_uuid(); itLain uuid := gen_random_uuid(); itLain2 uuid := gen_random_uuid();
  sumBefore numeric; sumAfter numeric;
begin
  begin
    insert into auth.users (id, email, aud, role) values
      (uO, 'uji-f43-owner@example.com', 'authenticated', 'authenticated'), (uAd2, 'uji-f43-admin2@example.com', 'authenticated', 'authenticated'),
      (uS, 'uji-f43-staff@example.com', 'authenticated', 'authenticated'), (uB, 'uji-f43-b@example.com', 'authenticated', 'authenticated');
    insert into public.businesses (name, plan, trial_ends_at) values ('UJI F43 A', 'business', null) returning id into bizA;
    insert into public.businesses (name, plan, trial_ends_at) values ('UJI F43 B', 'business', null) returning id into bizB;
    insert into public.outlets (business_id, name) values (bizA, 'UJI F43 A1') returning id into out1;
    insert into public.outlets (business_id, name) values (bizA, 'UJI F43 A2') returning id into out2;
    insert into public.outlets (business_id, name) values (bizB, 'UJI F43 B1') returning id into outB;
    insert into public.staff_profiles (user_id, business_id, outlet_id, role) values
      (uO, bizA, out1, 'owner'), (uAd2, bizA, out2, 'admin'), (uS, bizA, out1, 'staff'), (uB, bizB, outB, 'owner');
    insert into public.menu_items (business_id, outlet_id, name, selling_price) values (bizA, out1, 'Nasi Lemak', 8) returning id into mNasi;
    insert into public.menu_items (business_id, outlet_id, name, selling_price) values (bizA, out1, 'Ayam Goreng', 5) returning id into mAyam;
    insert into public.menu_items (business_id, outlet_id, name, selling_price) values (bizA, out1, 'Telur Mata', 1.5) returning id into mTelur;
    insert into public.menu_items (business_id, outlet_id, name, selling_price) values (bizA, out1, 'Teh', 2.5) returning id into mTeh;
    insert into public.menu_items (business_id, outlet_id, name, selling_price) values (bizA, out1, 'Mee Goreng', 6) returning id into mMee;
    insert into public.menu_addons (business_id, menu_item_id, addon_item_id, sort_order) values (bizA, mNasi, mAyam, 1), (bizA, mNasi, mTelur, 2);

    -- ===== Staff buat bil: Nasi x2 (+Ayam x2, +Telur x2), Teh x3 (nota), Mee x1, satu item dibuang =====
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    insert into public.pos_orders (id, outlet_id, table_no, label) values (ord, out1, '5', 'Meja Ali');
    insert into public.pos_order_items (id, order_id, menu_item_id, qty) values (itN, ord, mNasi, 2);
    insert into public.pos_order_items (id, order_id, menu_item_id, qty, parent_item_id) values (itA, ord, mAyam, 2, itN), (itT, ord, mTelur, 2, itN);
    insert into public.pos_order_items (id, order_id, menu_item_id, qty, note) values (itTeh, ord, mTeh, 3, 'Kurang manis');
    insert into public.pos_order_items (id, order_id, menu_item_id, qty) values (itMee, ord, mMee, 1), (itBuang, ord, mMee, 1);
    update public.pos_order_items set removed_at = now() where id = itBuang;
    insert into public.pos_orders (id, outlet_id) values (lain, out1);
    insert into public.pos_order_items (id, order_id, menu_item_id, qty) values (itLain, lain, mTeh, 1), (gen_random_uuid(), lain, mMee, 1);
    select sum(line_total) into sumBefore from public.pos_order_items where order_id = ord and removed_at is null;
    reset role;

    -- Harga menu berubah dan Teh habis SELEPAS order: pecahan mesti kekal harga asal.
    update public.menu_items set selling_price = 9, available = false where id = mTeh;
    update public.menu_items set selling_price = 20 where id = mNasi;

    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;

    -- ===== Ditolak =====
    foreach lbl in array array['semua item', 'add-on', 'kuantiti lebih', 'berulang', 'item dibuang', 'item bil lain', 'kosong', 'qty 0', 'bukan senarai', 'id sama'] loop
      begin
        perform public.pos_split_order(ord, case lbl when 'id sama' then ord else gen_random_uuid() end, case lbl
          when 'semua item' then jsonb_build_array(jsonb_build_object('id', itN, 'qty', 2), jsonb_build_object('id', itTeh, 'qty', 3), jsonb_build_object('id', itMee, 'qty', 1))
          when 'add-on' then jsonb_build_array(jsonb_build_object('id', itA, 'qty', 1))
          when 'kuantiti lebih' then jsonb_build_array(jsonb_build_object('id', itTeh, 'qty', 4))
          when 'berulang' then jsonb_build_array(jsonb_build_object('id', itTeh, 'qty', 1), jsonb_build_object('id', itTeh, 'qty', 1))
          when 'item dibuang' then jsonb_build_array(jsonb_build_object('id', itBuang, 'qty', 1))
          when 'item bil lain' then jsonb_build_array(jsonb_build_object('id', itLain, 'qty', 1))
          when 'kosong' then '[]'::jsonb
          when 'qty 0' then jsonb_build_array(jsonb_build_object('id', itTeh, 'qty', 0))
          when 'bukan senarai' then jsonb_build_object('id', itTeh, 'qty', 1)
          else jsonb_build_array(jsonb_build_object('id', itTeh, 'qty', 1)) end);
        res := res || format(E'Ditolak? %s: DITERIMA (SALAH)\n', lbl); gagal := gagal + 1;
      exception when others then res := res || format(E'Ditolak? %s: ditolak (betul: %s)\n', lbl, sqlerrm); end;
    end loop;
    select count(*) into n from public.pos_orders where outlet_id = out1;
    res := res || format(E'Selepas semua penolakan, bil di outlet: %s (jangka 2, tiada bil baru tertinggal)\n', n); if n <> 2 then gagal := gagal + 1; end if;

    -- ===== Staff pecah: Nasi 1 daripada 2 (dengan add-on), Teh 3 (penuh) =====
    j := public.pos_split_order(ord, nw, jsonb_build_array(jsonb_build_object('id', itN, 'qty', 1), jsonb_build_object('id', itTeh, 'qty', 3)), '  Abu  ');
    res := res || format(E'Pecah berjaya: already=%s, order_id betul=%s\n', j->>'already', (j->>'order_id')::uuid = nw);
    if (j->>'already')::boolean or (j->>'order_id')::uuid <> nw then gagal := gagal + 1; end if;

    select string_agg(name || ':' || qty || ':' || line_total, ', ' order by name) into s from public.pos_order_items where order_id = nw and removed_at is null;
    res := res || format(E'Bil baru: %s\n', s);
    if s is distinct from 'Ayam Goreng:1:5.00, Nasi Lemak:1:8.00, Teh:3:7.50, Telur Mata:1:1.50' then gagal := gagal + 1; res := res || E'  ^ SALAH (jangka Ayam Goreng:1:5.00, Nasi Lemak:1:8.00, Teh:3:7.50, Telur Mata:1:1.50)\n'; end if;
    select string_agg(name || ':' || qty || ':' || line_total, ', ' order by name) into s from public.pos_order_items where order_id = ord and removed_at is null;
    res := res || format(E'Bil asal: %s\n', s);
    if s is distinct from 'Ayam Goreng:1:5.00, Mee Goreng:1:6.00, Nasi Lemak:1:8.00, Telur Mata:1:1.50' then gagal := gagal + 1; res := res || E'  ^ SALAH\n'; end if;
    select coalesce(sum(line_total), 0) into sumAfter from public.pos_order_items where order_id in (ord, nw) and removed_at is null;
    res := res || format(E'Jumlah sebelum %s = selepas %s\n', sumBefore, sumAfter); if sumBefore <> sumAfter then gagal := gagal + 1; end if;

    select count(*) into n from public.pos_order_items c join public.pos_order_items p on p.id = c.parent_item_id
     where c.order_id = nw and p.order_id = nw;
    res := res || format(E'Add-on bil baru menunjuk induk dalam bil baru: %s (jangka 2)\n', n); if n <> 2 then gagal := gagal + 1; end if;
    select count(*) into n from public.pos_order_items where id = itTeh and order_id = nw and note = 'Kurang manis';
    res := res || format(E'Teh (penuh) dipindah baris asal + nota kekal: %s (jangka 1)\n', n); if n <> 1 then gagal := gagal + 1; end if;
    select count(*) into n from public.pos_order_items where order_id in (ord, nw) and removed_at is not null;
    res := res || format(E'Baris ditanda dibuang: %s (jangka 1, hanya yang memang dibuang)\n', n); if n <> 1 then gagal := gagal + 1; end if;
    select count(*) into n from public.pos_order_items where order_id = nw and created_by <> uS;
    res := res || format(E'Pencipta item asal kekal: %s baris lain (jangka 0)\n', n); if n <> 0 then gagal := gagal + 1; end if;

    select count(*) into n from public.pos_orders where id = nw and status = 'terbuka' and table_no = '5' and label = 'Abu' and outlet_id = out1 and created_by = uS;
    res := res || format(E'Bil baru terbuka, meja 5, nama "Abu": %s (jangka 1)\n', n); if n <> 1 then gagal := gagal + 1; end if;

    -- Bendera dimatikan: tambah item biasa masih ikut harga menu semasa (trigger aktif).
    insert into public.pos_order_items (id, order_id, menu_item_id, qty) values (itLain2, nw, mNasi, 1);
    select unit_price into num from public.pos_order_items where id = itLain2;
    res := res || format(E'Tambah selepas pecah ikut harga menu semasa: %s (jangka 20.00)\n', num); if num <> 20 then gagal := gagal + 1; end if;
    begin insert into public.pos_order_items (order_id, menu_item_id, qty) values (nw, mTeh, 1);
      res := res || E'Tambah menu habis selepas pecah: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Tambah menu habis selepas pecah: ditolak (betul)\n'; end;

    -- Panggil semula (internet putus): hasil sama, tiada pindah dua kali.
    j := public.pos_split_order(ord, nw, jsonb_build_array(jsonb_build_object('id', itN, 'qty', 1)), 'Abu');
    select count(*) into n from public.pos_order_items where order_id = ord and removed_at is null;
    res := res || format(E'Panggil semula: already=%s, item bil asal %s (jangka true, 4)\n', j->>'already', n);
    if not (j->>'already')::boolean or n <> 4 then gagal := gagal + 1; end if;
    begin perform public.pos_split_order(lain, nw, jsonb_build_array(jsonb_build_object('id', itLain, 'qty', 1)));
      res := res || E'Guna semula ID bil baru untuk bil lain: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Guna semula ID bil baru untuk bil lain: ditolak (betul)\n'; end;

    -- Log
    select count(*) into n from public.pos_order_splits where from_order = ord and to_order = nw;
    res := res || format(E'Staff baca log pecahan: %s (jangka 1)\n', n); if n <> 1 then gagal := gagal + 1; end if;
    begin insert into public.pos_order_splits (business_id, outlet_id, from_order, to_order, items, created_by) values (bizA, out1, ord, gen_random_uuid(), '[]', uS);
      res := res || E'Staff tulis log sendiri: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Staff tulis log sendiri: ditolak (betul)\n'; end;
    begin update public.pos_order_splits set items = '[]' where to_order = nw;
      res := res || E'Staff ubah log: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Staff ubah log: ditolak (betul)\n'; end;
    reset role;

    -- ===== Bil dibatalkan tak boleh dipecah =====
    update public.pos_orders set status = 'batal' where id = lain;
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin perform public.pos_split_order(lain, nw2, jsonb_build_array(jsonb_build_object('id', itLain, 'qty', 1)));
      res := res || E'Pecah bil dibatalkan: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || format(E'Pecah bil dibatalkan: ditolak (betul: %s)\n', sqlerrm); end;
    reset role;

    -- ===== Admin outlet lain & syarikat B =====
    foreach lbl in array array['admin outlet 2', 'owner syarikat B'] loop
      perform set_config('request.jwt.claims', json_build_object('sub', case lbl when 'admin outlet 2' then uAd2 else uB end, 'role', 'authenticated')::text, true);
      set local role authenticated;
      begin perform public.pos_split_order(ord, gen_random_uuid(), jsonb_build_array(jsonb_build_object('id', itMee, 'qty', 1)));
        res := res || format(E'%s pecah bil A1: DITERIMA (SALAH)\n', lbl); gagal := gagal + 1;
      exception when others then res := res || format(E'%s pecah bil A1: ditolak (betul: %s)\n', lbl, sqlerrm); end;
      select count(*) into n from public.pos_order_splits;
      res := res || format(E'%s nampak log pecahan: %s (jangka 0)\n', lbl, n); if n <> 0 then gagal := gagal + 1; end if;
      reset role;
    end loop;

    -- ===== Owner: pecah sebahagian lagi =====
    perform set_config('request.jwt.claims', json_build_object('sub', uO, 'role', 'authenticated')::text, true);
    set local role authenticated;
    j := public.pos_split_order(nw, nw2, jsonb_build_array(jsonb_build_object('id', itTeh, 'qty', 1)));
    select string_agg(name || ':' || qty || ':' || line_total, ', ') into s from public.pos_order_items where order_id = nw2;
    res := res || format(E'Owner pecah bil baru sekali lagi: %s (jangka Teh:1:2.50)\n', s); if s is distinct from 'Teh:1:2.50' then gagal := gagal + 1; end if;
    reset role;

    select has_function_privilege('anon', 'public.pos_split_order(uuid, uuid, jsonb, text)', 'execute')::int into n;
    res := res || format(E'anon boleh panggil: %s (jangka 0)\n', n); if n <> 0 then gagal := gagal + 1; end if;

    raise exception 'UNDO_UJIAN';
  exception when raise_exception then if sqlerrm <> 'UNDO_UJIAN' then raise; end if; end;
  raise exception E'\n===== HASIL UJIAN FASA 43 (semua dibatalkan) =====\n%\nHASIL UJIAN (% gagal)', res, gagal;
end $$;
