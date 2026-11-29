-- Ujian Fasa 28: pilihan menu harga penuh + add-on milik menu (semua dibatalkan). Hasil keluar sebagai ralat "HASIL UJIAN".
-- Syarikat A: owner, admin outlet 1, admin outlet 2, manager outlet 1, staff outlet 1. Syarikat B: owner.
do $$
declare res text := ''; gagal int := 0; n int; s text; num numeric; j jsonb;
  uO uuid := gen_random_uuid(); uAd uuid := gen_random_uuid(); uAd2 uuid := gen_random_uuid();
  uM uuid := gen_random_uuid(); uS uuid := gen_random_uuid(); uB uuid := gen_random_uuid();
  bizA uuid; bizB uuid; out1 uuid; out2 uuid; outB uuid;
  mNasi uuid; mMee uuid; mTeh uuid; mOut2 uuid; mB uuid;
  vTelur uuid; vAyam uuid; vHabis uuid; vMee uuid; vB uuid;
  gAdd uuid; gAddMee uuid; oParu uuid; oTelurAdd uuid; gOut2 uuid;
  ord uuid := gen_random_uuid(); it1 uuid := gen_random_uuid(); sh uuid;
begin
  begin
    insert into auth.users (id, email, aud, role) values
      (uO, 'uji-f28-owner@example.com', 'authenticated', 'authenticated'), (uAd, 'uji-f28-admin@example.com', 'authenticated', 'authenticated'),
      (uAd2, 'uji-f28-admin2@example.com', 'authenticated', 'authenticated'), (uM, 'uji-f28-mgr@example.com', 'authenticated', 'authenticated'),
      (uS, 'uji-f28-staff@example.com', 'authenticated', 'authenticated'), (uB, 'uji-f28-b@example.com', 'authenticated', 'authenticated');
    insert into public.businesses (name, plan, trial_ends_at) values ('UJI F28 A', 'business', null) returning id into bizA;
    insert into public.businesses (name, plan, trial_ends_at) values ('UJI F28 B', 'business', null) returning id into bizB;
    insert into public.outlets (business_id, name) values (bizA, 'UJI F28 A1') returning id into out1;
    insert into public.outlets (business_id, name) values (bizA, 'UJI F28 A2') returning id into out2;
    insert into public.outlets (business_id, name) values (bizB, 'UJI F28 B1') returning id into outB;
    insert into public.staff_profiles (user_id, business_id, outlet_id, role) values
      (uO, bizA, out1, 'owner'), (uAd, bizA, out1, 'admin'), (uAd2, bizA, out2, 'admin'),
      (uM, bizA, out1, 'manager'), (uS, bizA, out1, 'staff'), (uB, bizB, outB, 'owner');
    insert into public.payment_methods (business_id, name) values (bizA, 'Tunai');
    insert into public.menu_items (business_id, outlet_id, name, selling_price) values (bizA, out1, 'Nasi Lemak', 3) returning id into mNasi;
    insert into public.menu_items (business_id, outlet_id, name, selling_price) values (bizA, out1, 'Mee Goreng', 6) returning id into mMee;
    insert into public.menu_items (business_id, outlet_id, name, selling_price) values (bizA, out1, 'Teh', 2.5) returning id into mTeh;
    insert into public.menu_items (business_id, outlet_id, name, selling_price) values (bizA, out2, 'Menu A2', 4) returning id into mOut2;
    insert into public.menu_items (business_id, outlet_id, name, selling_price) values (bizB, outB, 'Menu B', 4) returning id into mB;

    -- ===== Owner: pilihan + add-on milik menu =====
    perform set_config('request.jwt.claims', json_build_object('sub', uO, 'role', 'authenticated')::text, true);
    set local role authenticated;
    insert into public.menu_variants (menu_item_id, name, price, sort_order) values (mNasi, 'Telur', 3, 1) returning id into vTelur;
    insert into public.menu_variants (menu_item_id, name, price, sort_order) values (mNasi, 'Ayam', 8, 2) returning id into vAyam;
    insert into public.menu_variants (menu_item_id, name, price, available) values (mNasi, 'Sotong', 9, false) returning id into vHabis;
    insert into public.menu_variants (menu_item_id, name, price) values (mMee, 'Biasa', 6) returning id into vMee;
    begin insert into public.menu_variants (menu_item_id, name, price) values (mNasi, 'Percuma', 0);
      res := res || E'Pilihan harga RM0: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Pilihan harga RM0: ditolak (betul)\n'; end;
    begin insert into public.menu_variants (menu_item_id, name, price) values (mNasi, 'Telur', 4);
      res := res || E'Nama pilihan berulang dalam menu sama: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Nama pilihan berulang dalam menu sama: ditolak (betul)\n'; end;
    -- Kumpulan add-on milik menu: nama "Add-on" boleh sama untuk menu berlainan
    insert into public.menu_modifier_groups (outlet_id, name, multi, menu_item_id) values (out1, 'Add-on', true, mNasi) returning id into gAdd;
    insert into public.menu_modifier_groups (outlet_id, name, multi, menu_item_id) values (out1, 'Add-on', true, mMee) returning id into gAddMee;
    insert into public.menu_modifier_options (group_id, name, price, sort_order) values (gAdd, 'Telur', 1.5, 1) returning id into oTelurAdd;
    insert into public.menu_modifier_options (group_id, name, price, sort_order) values (gAdd, 'Paru', 5, 2) returning id into oParu;
    insert into public.menu_modifier_links (menu_item_id, group_id) values (mNasi, gAdd), (mMee, gAddMee);
    res := res || E'Owner cipta pilihan & add-on (nama kumpulan "Add-on" untuk dua menu): OK\n';
    begin insert into public.menu_modifier_groups (outlet_id, name) values (out1, 'Ais'), (out1, 'Ais');
      res := res || E'Nama kumpulan kongsi berulang: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Nama kumpulan kongsi berulang: ditolak (betul)\n'; end;
    begin insert into public.menu_modifier_groups (outlet_id, name, menu_item_id) values (out2, 'Add-on', mNasi);
      res := res || E'Kumpulan add-on outlet lain dari menunya: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || format(E'Kumpulan add-on outlet lain dari menunya: ditolak (betul) — %s\n', sqlerrm); end;
    reset role;

    -- ===== Siapa boleh urus pilihan =====
    perform set_config('request.jwt.claims', json_build_object('sub', uAd, 'role', 'authenticated')::text, true);
    set local role authenticated;
    update public.menu_variants set price = 3.5 where id = vTelur; get diagnostics n = row_count;
    update public.menu_variants set price = 3 where id = vTelur;
    res := res || format(E'Admin outlet 1 ubah harga pilihan: %s baris (jangka 1)\n', n); if n <> 1 then gagal := gagal + 1; end if;
    reset role;
    foreach s in array array['manager', 'staff', 'admin2', 'ownerB'] loop
      perform set_config('request.jwt.claims', json_build_object('sub', case s when 'manager' then uM when 'staff' then uS when 'admin2' then uAd2 else uB end, 'role', 'authenticated')::text, true);
      set local role authenticated;
      begin insert into public.menu_variants (business_id, menu_item_id, name, price) values (bizA, mNasi, 'Jahat ' || s, 1);
        res := res || format(E'%s tambah pilihan: DITERIMA (SALAH)\n', s); gagal := gagal + 1;
      exception when others then res := res || format(E'%s tambah pilihan: ditolak (betul)\n', s); end;
      update public.menu_variants set price = 0.5 where id = vAyam; get diagnostics n = row_count;
      res := res || format(E'%s ubah harga pilihan: %s baris (jangka 0)\n', s, n); if n <> 0 then gagal := gagal + 1; end if;
      select count(*) into n from public.menu_variants where menu_item_id = mNasi;
      res := res || format(E'%s nampak pilihan Nasi Lemak: %s (jangka %s)\n', s, n, case when s in ('manager','staff') then 3 else 0 end);
      if n <> (case when s in ('manager','staff') then 3 else 0 end) then gagal := gagal + 1; end if;
      reset role;
    end loop;

    -- ===== Staff order =====
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    insert into public.pos_orders (id, outlet_id) values (ord, out1);
    insert into public.pos_order_items (id, order_id, menu_item_id, qty, variant_id, modifier_ids) values (it1, ord, mNasi, 2, vTelur, array[oParu, oTelurAdd]);
    select name || ' ' || unit_price || '+' || mod_price || '=' || line_total into s from public.pos_order_items where id = it1;
    res := res || format(E'Nasi Lemak Telur x2 + Paru + Telur add-on: %s (jangka Nasi Lemak Telur 3.00+6.50=19.00)\n', s);
    if s is distinct from 'Nasi Lemak Telur 3.00+6.50=19.00' then gagal := gagal + 1; end if;
    insert into public.pos_order_items (order_id, menu_item_id, qty, variant_id) values (ord, mNasi, 1, vAyam);
    begin insert into public.pos_order_items (order_id, menu_item_id, qty) values (ord, mNasi, 1);
      res := res || E'Menu berpilihan tanpa pilih: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || format(E'Menu berpilihan tanpa pilih: ditolak (betul) — %s\n', sqlerrm); end;
    begin insert into public.pos_order_items (order_id, menu_item_id, qty, variant_id) values (ord, mNasi, 1, vHabis);
      res := res || E'Pilihan yang habis: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Pilihan yang habis: ditolak (betul)\n'; end;
    begin insert into public.pos_order_items (order_id, menu_item_id, qty, variant_id) values (ord, mNasi, 1, vMee);
      res := res || E'Pilihan menu lain: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Pilihan menu lain: ditolak (betul)\n'; end;
    begin insert into public.pos_order_items (order_id, menu_item_id, qty, variant_id, modifier_ids) values (ord, mMee, 1, vMee, array[oParu]);
      res := res || E'Add-on Nasi Lemak pada Mee Goreng: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Add-on Nasi Lemak pada Mee Goreng: ditolak (betul)\n'; end;
    insert into public.pos_order_items (order_id, menu_item_id, qty) values (ord, mTeh, 1);
    res := res || E'Menu tanpa pilihan masih biasa: OK\n';
    sh := public.pos_open_shift(out1, 0);
    j := public.pos_pay_order(ord, 'Tunai', 100);
    res := res || format(E'Jumlah bil: %s (jangka 19 + 8 + 2.5 = 29.50)\n', j->>'total'); if (j->>'total')::numeric <> 29.5 then gagal := gagal + 1; end if;
    reset role;

    -- Ubah / padam pilihan kemudian: order lama kekal
    perform set_config('request.jwt.claims', json_build_object('sub', uO, 'role', 'authenticated')::text, true);
    set local role authenticated;
    update public.menu_variants set price = 4 where id = vTelur;
    delete from public.menu_variants where id = vAyam;
    select string_agg(name || '=' || line_total, ', ' order by line_total desc) into s from public.pos_order_items where order_id = ord;
    res := res || format(E'Selepas ubah/padam pilihan: %s (jangka Nasi Lemak Telur=19.00, Nasi Lemak Ayam=8.00, Teh=2.50)\n', s);
    if s is distinct from 'Nasi Lemak Telur=19.00, Nasi Lemak Ayam=8.00, Teh=2.50' then gagal := gagal + 1; end if;
    -- Semua pilihan habis: menu dijual dengan harga biasa
    update public.menu_variants set available = false where menu_item_id = mNasi;
    reset role;
    perform set_config('request.jwt.claims', json_build_object('sub', uS, 'role', 'authenticated')::text, true);
    set local role authenticated;
    insert into public.pos_orders (id, outlet_id) values (gen_random_uuid(), out1) returning id into ord;
    insert into public.pos_order_items (order_id, menu_item_id, qty) values (ord, mNasi, 1);
    select name || '=' || line_total into s from public.pos_order_items where order_id = ord;
    res := res || format(E'Semua pilihan habis, jual biasa: %s (jangka Nasi Lemak=3.00)\n', s); if s is distinct from 'Nasi Lemak=3.00' then gagal := gagal + 1; end if;
    reset role;

    -- ===== Pakej Free =====
    update public.businesses set plan = 'free' where id = bizA;
    perform set_config('request.jwt.claims', json_build_object('sub', uO, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin insert into public.menu_variants (menu_item_id, name, price) values (mTeh, 'Panas', 2.5);
      res := res || E'Free: tambah pilihan: DITERIMA (SALAH)\n'; gagal := gagal + 1;
    exception when others then res := res || E'Free: tambah pilihan: ditolak (betul)\n'; end;
    select count(*) into n from public.menu_variants where menu_item_id = mNasi;
    res := res || format(E'Free: pilihan masih boleh dibaca: %s (jangka 2)\n', n); if n <> 2 then gagal := gagal + 1; end if;
    reset role;

    raise exception 'UNDO_UJIAN';
  exception when raise_exception then if sqlerrm <> 'UNDO_UJIAN' then raise; end if; end;
  raise exception E'\n===== HASIL UJIAN FASA 28 (semua dibatalkan) =====\n%\nGAGAL: % ujian', res, gagal;
end $$;
