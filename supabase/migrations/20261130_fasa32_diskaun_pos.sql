-- =====================================================================
-- BizProfit Pro · Fasa 32: Diskaun POS (ikut bil)
--
-- Keputusan pengguna (30 Nov):
--   * Diskaun ikut BIL sahaja (bukan ikut item), dalam RM atau %.
--   * Semua staf POS boleh beri diskaun, tetapi SEBAB WAJIB. Siapa yang beri direkod.
--   * Rekod: kekal satu transaksi jumlah bersih (selepas diskaun). Nota diskaun masuk
--     keterangan transaksi supaya boleh dikesan.
--
-- Apa berubah:
--   1. pos_orders: lajur subtotal, discount_type ('rm'/'peratus'), discount_value,
--      discount_amount, discount_reason, discount_by. Tiada grant tulis pada lajur baru:
--      hanya pos_pay_order() (security definer) yang mengisinya.
--   2. pos_pay_order(): tambah 3 parameter pilihan (jenis, nilai, sebab). Jumlah dikira oleh
--      DATABASE: total = subtotal - diskaun. Diskaun mesti > RM 0 dan < subtotal (bil RM 0
--      tidak boleh dibayar, batalkan bil kalau percuma). Peratus 0.01 - 100, dibundar 2 tempat.
--      Panggilan lama (3 parameter) berfungsi seperti biasa. Bayar kali kedua = pulang data
--      sedia ada, parameter diskaun diabaikan (selamat dicuba semula).
--   3. pos_refund_order(): refund ikut KADAR diskaun. Pelanggan bayar RM 8 untuk bil RM 10, jadi
--      refund item bernilai RM 10 mesti pulang RM 8 sahaja. Refund terakhir (semua item
--      dipulangkan) tutup baki tepat supaya jumlah refund = jumlah dibayar (tiada sen
--      tertinggal / berlebih akibat pembundaran). Order tanpa diskaun: tiada perubahan.
--   4. pos_post_shift(): keterangan transaksi Rekod tambah " · Diskaun RM x" (jumlah sudah bersih).
--
-- Tidak berubah (sengaja): pos_shift_figures / jangkaan laci / pos_void_order guna orders.total
-- yang memang sudah selepas diskaun. Order lama (sebelum Fasa 32) tiada diskaun (0).
--
-- Seluruh skrip satu transaksi: kalau satu langkah gagal, tiada apa berubah.
-- =====================================================================
begin;

-- 1. Lajur diskaun ----------------------------------------------------------
alter table public.pos_orders
  add column subtotal numeric(12,2) check (subtotal >= 0),
  add column discount_type text check (discount_type in ('rm', 'peratus')),
  add column discount_value numeric(12,2) check (discount_value > 0),
  add column discount_amount numeric(12,2) not null default 0 check (discount_amount >= 0),
  add column discount_reason text check (length(discount_reason) <= 100),
  add column discount_by uuid references auth.users(id);

alter table public.pos_orders add constraint pos_orders_diskaun_lengkap_check
  check (discount_amount = 0
         or (discount_type is not null and discount_value is not null and discount_reason is not null
             and discount_by is not null and subtotal is not null and discount_amount < subtotal));
alter table public.pos_orders add constraint pos_orders_diskaun_jumlah_check
  check (subtotal is null or total = subtotal - discount_amount);

-- 2. Bayar order (ganti fungsi lama; tanda tangan baru dengan 3 parameter pilihan) ----------
drop function public.pos_pay_order(uuid, text, numeric);
create function public.pos_pay_order(p_order uuid, p_payment_method text, p_cash_received numeric default null,
                                     p_discount_type text default null, p_discount_value numeric default null,
                                     p_discount_reason text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  o public.pos_orders;
  v_sub numeric;
  v_disc numeric := 0;
  v_val numeric;
  v_reason text := nullif(btrim(coalesce(p_discount_reason, '')), '');
  v_total numeric;
  v_change numeric;
begin
  select * into o from public.pos_orders where id = p_order for update;
  if o.id is null or o.business_id is distinct from public.current_business_id() then
    raise exception 'Order tidak dijumpai';
  end if;
  if not public.can_keyin_outlet(o.outlet_id) then raise exception 'Tiada akses untuk outlet ini'; end if;
  if o.status = 'dibayar' then
    return jsonb_build_object('transaction_id', o.transaction_id, 'total', o.total, 'change', o.change_amount,
                              'order_no', o.order_no, 'already_paid', true,
                              'subtotal', coalesce(o.subtotal, o.total), 'discount', o.discount_amount);
  end if;
  if o.status <> 'terbuka' then raise exception 'Order ini sudah dibatalkan'; end if;
  if not exists (select 1 from public.payment_methods where business_id = o.business_id and name = p_payment_method) then
    raise exception 'Kaedah bayaran tidak sah';
  end if;
  select coalesce(sum(line_total), 0) into v_sub from public.pos_order_items where order_id = o.id and removed_at is null;
  if v_sub <= 0 then raise exception 'Bil kosong atau RM 0, tiada apa untuk dibayar'; end if;

  if p_discount_type is not null or p_discount_value is not null then
    if p_discount_type is null or p_discount_type not in ('rm', 'peratus') then raise exception 'Jenis diskaun tidak sah'; end if;
    v_val := round(p_discount_value, 2);
    if v_val is null or v_val <= 0 then raise exception 'Diskaun mesti lebih dari 0'; end if;
    if p_discount_type = 'peratus' and v_val > 100 then raise exception 'Diskaun tidak boleh lebih 100%%'; end if;
    if v_reason is null then raise exception 'Nyatakan sebab diskaun'; end if;
    if length(v_reason) > 100 then raise exception 'Sebab diskaun terlalu panjang (maksimum 100 aksara)'; end if;
    v_disc := case p_discount_type when 'rm' then v_val else round(v_sub * v_val / 100, 2) end;
    if v_disc <= 0 then raise exception 'Diskaun terlalu kecil'; end if;
    if v_disc >= v_sub then
      raise exception 'Diskaun mesti kurang daripada jumlah bil (RM %). Batalkan bil kalau percuma.', to_char(v_sub, 'FM999999990.00');
    end if;
  end if;
  v_total := v_sub - v_disc;

  if p_cash_received is not null then
    if p_cash_received < v_total then raise exception 'Duit diterima kurang daripada jumlah'; end if;
    v_change := p_cash_received - v_total;
  end if;
  -- Trigger pos_orders_shift_guard mengisi shift_id. Transaksi Rekod dicipta oleh pos_post_shift bila shift ditutup.
  update public.pos_orders
     set status = 'dibayar', subtotal = v_sub, total = v_total,
         discount_type = case when v_disc > 0 then p_discount_type end,
         discount_value = case when v_disc > 0 then v_val end,
         discount_amount = v_disc,
         discount_reason = case when v_disc > 0 then v_reason end,
         discount_by = case when v_disc > 0 then (select auth.uid()) end,
         payment_method = p_payment_method,
         cash_received = p_cash_received, change_amount = v_change,
         paid_at = now(), paid_by = (select auth.uid())
   where id = o.id;
  return jsonb_build_object('transaction_id', null, 'total', v_total, 'change', v_change, 'order_no', o.order_no,
                            'already_paid', false, 'subtotal', v_sub, 'discount', v_disc);
end $$;
revoke execute on function public.pos_pay_order(uuid, text, numeric, text, numeric, text) from public, anon;
grant execute on function public.pos_pay_order(uuid, text, numeric, text, numeric, text) to authenticated;

-- 3. Refund ikut kadar diskaun ---------------------------------------------------------------
create or replace function public.pos_refund_order(p_refund uuid, p_order uuid, p_items jsonb, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  o public.pos_orders; r public.pos_refunds; x record;
  v_ids uuid[] := '{}'; v_qtys int[] := '{}'; v_amts numeric[] := '{}';
  v_item public.pos_order_items; v_done int; v_line numeric; v_total numeric := 0;
  v_shift uuid; v_tx bigint; v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_prior numeric; v_left numeric; v_all_qty numeric; v_done_all numeric; v_pick numeric; k int; n int;
begin
  if p_refund is null then raise exception 'ID refund diperlukan'; end if;
  select * into o from public.pos_orders where id = p_order for update;
  if o.id is null or o.business_id is distinct from public.current_business_id() then
    raise exception 'Order tidak dijumpai';
  end if;
  if not public.can_admin_outlet(o.outlet_id) then
    raise exception 'Hanya owner atau admin boleh buat refund';
  end if;

  select * into r from public.pos_refunds where id = p_refund;
  if r.id is not null then
    if r.order_id is distinct from o.id then raise exception 'ID refund sudah digunakan'; end if;
    return jsonb_build_object('refund_id', r.id, 'amount', r.amount, 'payment_method', r.payment_method,
                              'transaction_id', r.transaction_id, 'already', true);
  end if;

  if o.status <> 'dibayar' then raise exception 'Hanya order yang sudah dibayar boleh di-refund'; end if;
  if v_reason is null then raise exception 'Nyatakan sebab refund'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Pilih item untuk di-refund';
  end if;

  for x in
    select (e->>'item_id')::uuid as item_id, sum((e->>'qty')::int) as qty
      from jsonb_array_elements(p_items) e group by 1
  loop
    select * into v_item from public.pos_order_items where id = x.item_id and order_id = o.id and removed_at is null;
    if v_item.id is null then raise exception 'Item bukan dalam order ini'; end if;
    if x.qty is null or x.qty <= 0 then raise exception 'Kuantiti refund mesti lebih dari 0'; end if;
    select coalesce(sum(qty), 0) into v_done from public.pos_refund_items where order_item_id = v_item.id;
    if v_done + x.qty > v_item.qty then
      raise exception 'Kuantiti refund melebihi baki untuk "%" (dibeli %, sudah di-refund %)', v_item.name, v_item.qty, v_done;
    end if;
    v_line := round((v_item.unit_price + v_item.mod_price) * x.qty, 2);
    v_ids := v_ids || v_item.id; v_qtys := v_qtys || x.qty::int; v_amts := v_amts || v_line;
    v_total := v_total + v_line;
  end loop;

  -- Fasa 32: order berdiskaun = pulang ikut kadar (jumlah dibayar / subtotal), bukan harga penuh item.
  -- Refund yang menghabiskan semua item menutup baki tepat (jumlah dibayar - refund terdahulu).
  if o.discount_amount > 0 then
    n := coalesce(array_length(v_amts, 1), 0);
    for k in 1 .. n loop
      v_amts[k] := round(v_amts[k] * o.total / o.subtotal, 2);
    end loop;
    select coalesce(sum(a), 0) into v_total from unnest(v_amts) a;
    select coalesce(sum(amount), 0) into v_prior from public.pos_refunds where order_id = o.id;
    v_left := o.total - v_prior;
    select coalesce(sum(qty), 0) into v_all_qty from public.pos_order_items where order_id = o.id and removed_at is null;
    select coalesce(sum(ri.qty), 0) into v_done_all from public.pos_refund_items ri
      join public.pos_order_items i on i.id = ri.order_item_id where i.order_id = o.id;
    select coalesce(sum(q), 0) into v_pick from unnest(v_qtys) q;
    if v_done_all + v_pick = v_all_qty or v_total > v_left then
      v_amts[n] := v_amts[n] + (v_left - v_total);        -- pelarasan beberapa sen akibat pembundaran
      v_total := v_left;
      if v_amts[n] < 0 then raise exception 'Jumlah refund tidak sah'; end if;
    end if;
  end if;
  if v_total <= 0 then raise exception 'Jumlah refund RM 0, tiada apa untuk dipulangkan'; end if;

  select id into v_shift from public.pos_shifts where outlet_id = o.outlet_id and closed_at is null;
  if v_shift is null and public.pos_is_cash(o.payment_method) then
    raise exception 'Buka shift dahulu: refund tunai ditolak daripada duit laci.';
  end if;

  -- Jualan belum masuk Rekod (shift belum ditutup): jangan cipta transaksi Out, jumlah bersih dimasukkan bila tutup.
  if o.transaction_id is not null then
    insert into public.categories (business_id, key, name, type, counts_in_profit, is_sales)
    values (o.business_id, 'OUTREFUNDPOS', 'Refund POS', 'Out', true, false)
    on conflict do nothing;

    insert into public.transactions (business_id, transaction_date, type, category, amount, description, payment_method,
                                     reference_no, outlet_id, created_by)
    values (o.business_id, (now() at time zone 'Asia/Kuala_Lumpur')::date, 'Out', 'Refund POS', v_total,
            'Refund POS' || coalesce(' #' || o.order_no, '') || ' · ' || v_reason, o.payment_method,
            'REF-' || left(p_refund::text, 8), o.outlet_id, (select auth.uid()))
    returning id into v_tx;
  end if;

  insert into public.pos_refunds (id, business_id, order_id, outlet_id, shift_id, amount, payment_method, reason, transaction_id, created_by)
  values (p_refund, o.business_id, o.id, o.outlet_id, v_shift, v_total, o.payment_method, v_reason, v_tx, (select auth.uid()));
  insert into public.pos_refund_items (refund_id, business_id, order_item_id, qty, amount)
  select p_refund, o.business_id, i, q, a from unnest(v_ids, v_qtys, v_amts) as u(i, q, a);

  return jsonb_build_object('refund_id', p_refund, 'amount', v_total, 'payment_method', o.payment_method,
                            'transaction_id', v_tx, 'already', false);
end $$;

-- 4. DALAMAN: keterangan transaksi Rekod tambah nota diskaun (jumlah sudah bersih) --------------
create or replace function public.pos_post_shift(p_shift uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  s public.pos_shifts; o record; m record;
  v_refunded numeric; v_net numeric; v_desc text; v_method text; v_tx bigint;
begin
  select * into s from public.pos_shifts where id = p_shift;
  if s.id is null or s.closed_at is null then raise exception 'Shift belum ditutup'; end if;

  insert into public.categories (business_id, key, name, type, counts_in_profit, is_sales)
  values (s.business_id, 'INPOS', 'Jualan POS', 'In', true, true)
  on conflict do nothing;

  for o in
    select * from public.pos_orders
     where shift_id = p_shift and status = 'dibayar' and transaction_id is null
     order by paid_at, id
  loop
    select coalesce(sum(amount), 0) into v_refunded from public.pos_refunds where order_id = o.id;
    v_net := o.total - v_refunded;
    continue when v_net <= 0;     -- penuh di-refund sebelum tutup: tiada jualan untuk direkod
    v_desc := 'POS' || coalesce(' #' || o.order_no, '') || coalesce(' · Meja ' || nullif(trim(o.table_no), ''), '')
              || coalesce(' · ' || nullif(trim(o.label), ''), '')
              || case o.order_type when 'bungkus' then ' · Bungkus' else ' · Makan sini' end;
    if o.discount_amount > 0 then v_desc := v_desc || ' · Diskaun RM ' || to_char(o.discount_amount, 'FM999999990.00'); end if;
    if v_refunded > 0 then v_desc := v_desc || ' · lepas refund RM ' || to_char(v_refunded, 'FM999999990.00'); end if;
    insert into public.transactions (business_id, transaction_date, type, category, amount, description, payment_method,
                                     reference_no, outlet_id, created_by)
    values (o.business_id, (o.paid_at at time zone 'Asia/Kuala_Lumpur')::date, 'In', 'Jualan POS', v_net, v_desc,
            o.payment_method, 'POS-' || left(o.id::text, 8), o.outlet_id, coalesce(o.paid_by, s.closed_by))
    returning id into v_tx;
    update public.pos_orders set transaction_id = v_tx where id = o.id;
  end loop;

  for m in
    select * from public.pos_shift_moves
     where shift_id = p_shift and kind = 'keluar' and transaction_id is null
     order by created_at, id
  loop
    select name into v_method from public.payment_methods
     where business_id = s.business_id and public.pos_is_cash(name) order by name limit 1;
    if v_method is null then raise exception 'Tiada kaedah bayaran "Tunai" dalam syarikat ini. Tambah di BizProfit dahulu, kemudian tutup shift.'; end if;
    insert into public.transactions (business_id, transaction_date, type, category, amount, description, payment_method,
                                     reference_no, outlet_id, created_by)
    values (s.business_id, (m.created_at at time zone 'Asia/Kuala_Lumpur')::date, 'Out', m.category, m.amount,
            'Cash out laci POS · ' || m.reason, v_method, 'SHIFT-' || left(s.id::text, 8), s.outlet_id, m.created_by)
    returning id into v_tx;
    update public.pos_shift_moves set transaction_id = v_tx where id = m.id;
  end loop;
end $$;

commit;
