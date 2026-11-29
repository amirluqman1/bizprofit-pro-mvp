-- Ujian Fasa 27: add-on dari menu sedia ada (semua dibatalkan). Hasil keluar sebagai ralat "HASIL UJIAN".
-- Syarikat A: owner, admin outlet 1, admin outlet 2, manager outlet 1, staff outlet 1. Syarikat B: owner.
do $$
declare res text := ''; gagal int := 0; n int; s text; num numeric; j jsonb;
  uO uuid := gen_random_uuid(); uAd uuid := gen_random_uuid(); uAd2 uuid := gen_random_uuid();
  uM uuid := gen_random_uuid(); uS uuid := gen_random_uuid(); uB uuid := gen_random_uuid();
  bizA uuid; bizB uuid; out1 uuid; out2 uuid; outB uuid;
  mNasi uuid; mAyam uuid; mTelur uuid; mTeh uuid; mOut2 uuid; mB uuid;
  ord uuid := gen_random_uuid(); ord2 uuid := gen_random_uuid();
  itN uuid := gen_random_uuid(); itA uuid := gen_random_uuid(); itT uuid := gen_random_uuid();
  itN2 uuid := gen_random_uuid(); itA2 uuid := gen_random_uuid(); sh uuid;
begin
  begin
    insert into auth.users (id, email, aud, role) values
      (uO, 'uji-f27-owner@example.com', 'authenticated', 'authenticated'), (uAd, 'uji-f27-admin@example.com', 'authenticated', 'authenticated'),
      (uAd2, 'uji-f27-admin2@example.com', 'authenticated', 'authenticated'), (uM, 'uji-f27-mgr@example.com', 'authenticated', 'authenticated'),
      (uS, 'uji-f27-staff@example.com', 'authenticated', 'authenticated'), (uB, 'uji-f27-b@example.com', 'authenticated', 'authenticated');
    insert into public.businesses (name, plan, trial_ends_at) values ('UJI F27 A', 'business', null) returning id into bizA;
    insert into public.businesses (name, plan, trial_ends_at) values ('UJI F27 B', 'business', null) returning id into bizB;
    insert into public.outlets (business_id, name) values (bizA, 'UJI F27 A1') returning id into out1;
    insert into public.outlets (business_id, name) values (bizA, 'UJI F27 A2') returning id into out2;
    insert into public.outlets (business_id, name) values (bizB, 'UJI F27 B1') returning id into outB;
    insert into public.staff_profiles (user_id, business_id, outlet_id, role) values
      (uO, bizA, out1, 'owner'), (uAd, bizA, out1, 'admin'), (uAd2, bizA, out2, 'admin'),
      (uM, bizA, out1, 'manager'), (uS, bizA, out1, 'staff'), (uB, bizB, outB, 'owner');
    insert into public.payment_methods (business_id, name) values (bizA, 'Tunai');
    insert into public.menu_items (business_id, outlet_id, name, selling_price) values (bizA, out1, 'Nasi Lemak', 8) returning id into mNasi;
    insert into public.menu_items (business_id, outlet_id, name, selling_price) values (bizA, out1, 'Ayam Goreng', 5) returning id into mAyam;
    insert into public.menu_items (business_id, outlet_id, name, selling_price) values (bizA, out1, 'Telur Mata', 1.5) returning id into mTelur;
    insert into public.menu_items (business_id, outlet_id, name, selling_price) values (bizA, out1, 'Teh', 2.5) returning id into mTeh;
    insert into public.menu_items (business_id, outlet_id, name, selling_price) values (bizA, out2, 'Menu A2', 4) returning id into mOut2;
    insert into public.menu_items (business_id, outlet_id, name, selling_price) values (bizB, outB, 'Menu B', 4) returning id into mB;

    -- ===== Owner lekat add-on =====
    perform set_config('request.jwt.claims', json_build_object('sub', uO, 'role', 'authenticated')::text, true);
    set local role authenticated;
    insert into public.menu_addons (menu_item_id, addon_item_id, sort_order) values (mNasi, mAyam, 1), (mNasi, mTelur, 2);
    res := res || E'Owner lekat Ayam Goreng & Telur Mata pada Nasi Lemak: OK\n';
    begin insert into public.menu_addons (menu_item_id, addon_item_id) values (mNasi, mOut2);
      res := res || E'Add-on dari outlet lain: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || format(E'Add-on dari outlet lain: ditolak (betul) — %s\n', sqlerrm); end;
    begin insert into public.menu_addons (menu_item_id, addon_item_id) values (mNasi, mNasi);
      res := res || E'Menu jadi add-on dirinya: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Menu jadi add-on dirinya: ditolak (betul)\n'; end;
    reset role;

    perform set_config('request.jwt.claims', json_build_object('sub', uAd, 'role', 'authenticated')::text, true);
    set local role authenticated;
    insert into public.menu_addons (menu_item_id, addon_item_id) values (mTeh, mTelur);
    delete from public.menu_addons where menu_item_id = mTeh; get diagnostics n = row_count;
    res := res || format(E'Admin outlet 1 tambah & padam add-on: padam %s (jangka 1)\n', n); if n <> 1 then gagal := gagal + 1; end if;
    reset role;
    foreach s in array array['manager', 'staff', 'admin2'] loop
      perform set_config('request.jwt.claims', json_build_object('sub', case s when 'manager' then uM when 'staff' then uS else uAd2 end, 'role', 'authenticated')::text, true);
      set local role authenticated;
      begin insert into public.menu_addons (menu_item_id, addon_item_id) values (mTeh, mAyam);
        res := res || format(E'%s tambah add-on: DITERIMA (SALAH)\n', s); gagal := gagal + 1;
      exception when others then res := res || format(E'%s tambah add-on: ditolak (betul)\n', s); end;
      delete from public.menu_addons where menu_item_id = mNasi; get diagnostics n = row_count;
      res := res || format(E'%s padam add-on: %s baris (jangka 0)\n', s, n); if n <> 0 then gagal := gagal + 1; end if;
      reset role;
    end loop;

    -- ===== Staff order dengan add-on =====
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.menu_addons where menu_item_id = mNasi;
    res := res || format(E'Staff nampak add-on Nasi Lemak: %s (jangka 2)\n', n); if n <> 2 then gagal := gagal + 1; end if;
    insert into public.pos_orders (id, outlet_id) values (ord, out1);
    insert into public.pos_order_items (id, order_id, menu_item_id, qty) values (itN, ord, mNasi, 2);
    insert into public.pos_order_items (id, order_id, menu_item_id, qty, parent_item_id) values (itA, ord, mAyam, 2, itN), (itT, ord, mTelur, 2, itN);
    select string_agg(name || ':' || line_total, ', ' order by line_total desc) into s from public.pos_order_items where order_id = ord;
    res := res || format(E'Baris order: %s (jangka Nasi Lemak:16, Ayam Goreng:10, Telur Mata:3)\n', s);
    if s is distinct from 'Nasi Lemak:16.00, Ayam Goreng:10.00, Telur Mata:3.00' then gagal := gagal + 1; end if;
    begin insert into public.pos_order_items (order_id, menu_item_id, qty, parent_item_id) values (ord, mTeh, 1, itN);
      res := res || E'Add-on yang tak dilekat (Teh): DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || format(E'Add-on yang tak dilekat: ditolak (betul) — %s\n', sqlerrm); end;
    begin insert into public.pos_order_items (order_id, menu_item_id, qty, parent_item_id) values (ord, mTelur, 1, itA);
      res := res || E'Add-on pada add-on: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Add-on pada add-on: ditolak (betul)\n'; end;
    insert into public.pos_orders (id, outlet_id) values (ord2, out1);
    begin insert into public.pos_order_items (order_id, menu_item_id, qty, parent_item_id) values (ord2, mAyam, 1, itN);
      res := res || E'Add-on menunjuk item order lain: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Add-on menunjuk item order lain: ditolak (betul)\n'; end;
    -- Buang induk dalam bil terbuka -> add-on ikut dibuang
    insert into public.pos_order_items (id, order_id, menu_item_id, qty) values (itN2, ord2, mNasi, 1);
    insert into public.pos_order_items (id, order_id, menu_item_id, qty, parent_item_id) values (itA2, ord2, mAyam, 1, itN2);
    update public.pos_order_items set removed_at = now() where id = itN2;
    select count(*) into n from public.pos_order_items where order_id = ord2 and removed_at is not null and removed_by = uS;
    res := res || format(E'Buang induk: %s baris dibuang & direkod staff (jangka 2)\n', n); if n <> 2 then gagal := gagal + 1; end if;
    begin insert into public.pos_order_items (order_id, menu_item_id, qty, parent_item_id) values (ord2, mAyam, 1, itN2);
      res := res || E'Add-on pada induk yang dibuang: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Add-on pada induk yang dibuang: ditolak (betul)\n'; end;
    -- Bayar: jumlah termasuk add-on
    sh := public.pos_open_shift(out1, 0);
    j := public.pos_pay_order(ord, 'Tunai', 50);
    res := res || format(E'Jumlah bil: %s (jangka 29)\n', j->>'total'); if (j->>'total')::numeric <> 29 then gagal := gagal + 1; end if;
    reset role;

    -- Refund satu add-on
    perform set_config('request.jwt.claims', json_build_object('sub', uAd, 'role', 'authenticated')::text, true);
    set local role authenticated;
    j := public.pos_refund_order(gen_random_uuid(), ord, jsonb_build_array(jsonb_build_object('item_id', itA, 'qty', 1)), 'ayam habis');
    res := res || format(E'Refund 1 Ayam Goreng (add-on): %s (jangka 5)\n', j->>'amount'); if (j->>'amount')::numeric <> 5 then gagal := gagal + 1; end if;
    reset role;

    -- ===== Syarikat B =====
    perform set_config('request.jwt.claims', json_build_object('sub', uB, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.menu_addons;
    res := res || format(E'Owner B nampak add-on A: %s (jangka 0)\n', n); if n <> 0 then gagal := gagal + 1; end if;
    begin insert into public.menu_addons (business_id, menu_item_id, addon_item_id) values (bizB, mB, mAyam);
      res := res || E'Owner B lekat menu A sebagai add-on: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Owner B lekat menu A sebagai add-on: ditolak (betul)\n'; end;
    begin insert into public.menu_addons (business_id, menu_item_id, addon_item_id) values (bizA, mNasi, mTeh);
      res := res || E'Owner B tambah add-on pada menu A: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Owner B tambah add-on pada menu A: ditolak (betul)\n'; end;
    reset role;

    -- ===== Pakej Free =====
    update public.businesses set plan = 'free' where id = bizA;
    perform set_config('request.jwt.claims', json_build_object('sub', uO, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin insert into public.menu_addons (menu_item_id, addon_item_id) values (mTeh, mAyam);
      res := res || E'Free: tambah add-on: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Free: tambah add-on: ditolak (betul)\n'; end;
    select count(*) into n from public.menu_addons where menu_item_id = mNasi;
    res := res || format(E'Free: add-on masih boleh dibaca: %s (jangka 2)\n', n); if n <> 2 then gagal := gagal + 1; end if;
    reset role;

    raise exception 'UNDO_UJIAN';
  exception when raise_exception then if sqlerrm <> 'UNDO_UJIAN' then raise; end if; end;
  raise exception E'\n===== HASIL UJIAN FASA 27 (semua dibatalkan) =====\n%\nGAGAL: % ujian', res, gagal;
end $$;
