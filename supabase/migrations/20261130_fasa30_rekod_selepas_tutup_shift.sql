-- Fasa 30: data POS masuk Rekod BizProfit SELEPAS shift ditutup (bukan semasa bayar)
--
-- Keputusan pengguna (30 Nov):
--  - Selagi shift belum ditutup, jualan POS dan cash out TIDAK masuk Rekod. Bila shift ditutup, semua masuk.
--  - Satu transaksi setiap order (rujukan POS-xxxxxxxx, sama seperti dulu), bukan ringkasan.
--  - Order dibatal atau di-refund SEBELUM shift ditutup: ditolak. Hanya jumlah bersih masuk Rekod
--    (order yang penuh di-refund tidak menjadi transaksi). Refund/batal SELEPAS shift ditutup:
--    macam sebelum ini (refund = transaksi Out serta-merta, batal = padam transaksi jualan).
--  - Cash out (duit keluar laci) masuk Rekod sebagai belanja bila shift ditutup.
--  - Lupa tutup: owner/admin boleh TUTUP PAKSA dengan sebab (laci tidak dikira, direkod sebagai ditutup paksa).
--
-- Apa berubah:
--  1. pos_pay_order       : tidak lagi cipta transaksi (order.transaction_id kekal kosong sehingga tutup shift).
--  2. pos_refund_order    : kalau order belum masuk Rekod (transaction_id kosong), refund hanya direkod dalam
--                           pos_refunds (jumlah laci tetap ditolak); kalau sudah masuk, transaksi Out seperti dulu.
--  3. pos_cash_move       : cash out hanya direkod dalam pos_shift_moves (masuk Rekod bila tutup).
--  4. pos_post_shift      : DALAMAN. Masukkan order dibayar (jumlah bersih) dan cash out shift itu ke Rekod.
--                           Tarikh transaksi = tarikh bayar / tarikh cash out waktu Malaysia (bukan tarikh tutup).
--                           created_by = juruwang yang bayar. Hanya order/cash out yang belum masuk (transaction_id kosong)
--                           diproses, jadi jualan lama yang sudah masuk Rekod sebelum migration tidak berganda.
--  5. pos_close_shift     : selepas tutup, panggil pos_post_shift.
--  6. pos_force_close_shift (BARU): owner/admin sahaja, wajib sebab, tanpa kiraan laci; pos_shifts.force_closed = true.
--  7. pos_shift_summary   : tambah 'deferred' (app tahu migration ini aktif) dan 'force_closed'.
--  8. pos_shifts          : lajur force_closed; constraint pos_shifts_closed_check dilonggarkan untuk tutup paksa.
--
-- Tak berubah: pos_void_order (sudah tahan transaction_id kosong), jangkaan laci (dikira dari pos_orders/pos_refunds/
-- pos_shift_moves, bukan dari transactions), pos_transactions_guard (jualan POS dilindungi sebaik transaction_id diisi).
-- Kes tepi:
--  - Shift terbuka semasa migration dijalankan: order yang sudah dibayar (sudah ada transaksi) kekal; yang dibayar
--    selepas ini ditahan sehingga tutup.
--  - Laporan/Home/P&L tidak nampak jualan POS hari ini sehingga shift ditutup (sengaja).
--  - Tiada kaedah bayar "Tunai" semasa tutup shift yang ada cash out = tutup ditolak (cash out tak boleh hilang senyap).
begin;

-- 1. Lajur + constraint tutup paksa
alter table public.pos_shifts add column force_closed boolean not null default false;
alter table public.pos_shifts drop constraint pos_shifts_closed_check;
alter table public.pos_shifts add constraint pos_shifts_closed_check
  check ((closed_at is null) = (counted_cash is null)
         or (force_closed and closed_at is not null and counted_cash is null));

-- 2. Bayar order: tiada transaksi dicipta (ditahan sehingga tutup shift)
create or replace function public.pos_pay_order(p_order uuid, p_payment_method text, p_cash_received numeric default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  o public.pos_orders;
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
                              'order_no', o.order_no, 'already_paid', true);
  end if;
  if o.status <> 'terbuka' then raise exception 'Order ini sudah dibatalkan'; end if;
  if not exists (select 1 from public.payment_methods where business_id = o.business_id and name = p_payment_method) then
    raise exception 'Kaedah bayaran tidak sah';
  end if;
  select coalesce(sum(line_total), 0) into v_total from public.pos_order_items where order_id = o.id and removed_at is null;
  if v_total <= 0 then raise exception 'Bil kosong atau RM 0, tiada apa untuk dibayar'; end if;
  if p_cash_received is not null then
    if p_cash_received < v_total then raise exception 'Duit diterima kurang daripada jumlah'; end if;
    v_change := p_cash_received - v_total;
  end if;
  -- Trigger pos_orders_shift_guard mengisi shift_id. Transaksi Rekod dicipta oleh pos_post_shift bila shift ditutup.
  update public.pos_orders
     set status = 'dibayar', total = v_total, payment_method = p_payment_method,
         cash_received = p_cash_received, change_amount = v_change,
         paid_at = now(), paid_by = (select auth.uid())
   where id = o.id;
  return jsonb_build_object('transaction_id', null, 'total', v_total, 'change', v_change, 'order_no', o.order_no,
                            'already_paid', false);
end $$;

-- 3. Cash out: rekod dalam pos_shift_moves sahaja (masuk Rekod bila tutup shift)
create or replace function public.pos_cash_move(p_shift uuid, p_kind text, p_amount numeric, p_reason text, p_category text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare s public.pos_shifts; v_method text; v_id uuid;
begin
  select * into s from public.pos_shifts where id = p_shift for update;
  if s.id is null or s.business_id is distinct from public.current_business_id() or not public.can_keyin_outlet(s.outlet_id) then
    raise exception 'Shift tidak dijumpai';
  end if;
  if s.closed_at is not null then raise exception 'Shift ini sudah ditutup.'; end if;
  if p_kind not in ('masuk', 'keluar') then raise exception 'Jenis pergerakan tidak sah'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Jumlah mesti lebih dari RM 0'; end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null then raise exception 'Tulis sebab.'; end if;
  if p_kind = 'keluar' then
    if not exists (select 1 from public.categories c where c.business_id = s.business_id and c.name = p_category and c.type = 'Out') then
      raise exception 'Pilih kategori belanja untuk cash out.';
    end if;
    select name into v_method from public.payment_methods
     where business_id = s.business_id and public.pos_is_cash(name) order by name limit 1;
    if v_method is null then raise exception 'Tiada kaedah bayaran "Tunai" dalam syarikat ini. Tambah di BizProfit dahulu.'; end if;
  end if;
  insert into public.pos_shift_moves (business_id, shift_id, outlet_id, kind, amount, reason, category, transaction_id, created_by)
  values (s.business_id, s.id, s.outlet_id, p_kind, round(p_amount, 2), btrim(p_reason),
          case when p_kind = 'keluar' then p_category end, null, (select auth.uid()))
  returning id into v_id;
  return v_id;
end $$;

-- 4. Refund: order belum masuk Rekod = rekod dalam pos_refunds sahaja (ditolak daripada jumlah bila tutup shift)
create or replace function public.pos_refund_order(p_refund uuid, p_order uuid, p_items jsonb, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  o public.pos_orders; r public.pos_refunds; x record;
  v_ids uuid[] := '{}'; v_qtys int[] := '{}'; v_amts numeric[] := '{}';
  v_item public.pos_order_items; v_done int; v_line numeric; v_total numeric := 0;
  v_shift uuid; v_tx bigint; v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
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

-- 5. DALAMAN: masukkan jualan (bersih) dan cash out shift ke Rekod. Hanya dipanggil oleh fungsi tutup shift.
create function public.pos_post_shift(p_shift uuid)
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
revoke execute on function public.pos_post_shift(uuid) from public, anon, authenticated;

-- 6. Tutup shift biasa: kiraan laci, kemudian masuk Rekod
create or replace function public.pos_close_shift(p_shift uuid, p_counted numeric, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.pos_shifts; f record;
begin
  select * into s from public.pos_shifts where id = p_shift for update;
  if s.id is null or s.business_id is distinct from public.current_business_id() or not public.can_keyin_outlet(s.outlet_id) then
    raise exception 'Shift tidak dijumpai';
  end if;
  if s.closed_at is not null then raise exception 'Shift ini sudah ditutup.'; end if;
  if p_counted is null or p_counted < 0 then raise exception 'Masukkan jumlah duit yang dikira dalam laci.'; end if;
  select * into f from public.pos_shift_figures(s.id);
  update public.pos_shifts set
    closed_at = now(), closed_by = (select auth.uid()),
    cash_sales = f.cash_sales, cash_refunds = f.cash_refunds, cash_in = f.cash_in, cash_out = f.cash_out,
    expected_cash = f.expected_cash, counted_cash = round(p_counted, 2), difference = round(p_counted, 2) - f.expected_cash,
    sales_total = f.sales_total, orders_count = f.orders_count, close_note = nullif(btrim(coalesce(p_note, '')), '')
  where id = s.id;
  perform public.pos_post_shift(s.id);
  return public.pos_shift_summary(s.id);
end $$;

-- 7. Tutup paksa (owner/admin): laci tidak dikira
create function public.pos_force_close_shift(p_shift uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.pos_shifts; f record; v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into s from public.pos_shifts where id = p_shift for update;
  if s.id is null or s.business_id is distinct from public.current_business_id() then
    raise exception 'Shift tidak dijumpai';
  end if;
  if not public.can_admin_outlet(s.outlet_id) then raise exception 'Hanya owner atau admin boleh tutup paksa shift'; end if;
  if s.closed_at is not null then raise exception 'Shift ini sudah ditutup.'; end if;
  if v_reason is null then raise exception 'Nyatakan sebab tutup paksa'; end if;
  if length(v_reason) > 170 then raise exception 'Sebab terlalu panjang (maksimum 170 aksara)'; end if;
  select * into f from public.pos_shift_figures(s.id);
  update public.pos_shifts set
    closed_at = now(), closed_by = (select auth.uid()), force_closed = true,
    cash_sales = f.cash_sales, cash_refunds = f.cash_refunds, cash_in = f.cash_in, cash_out = f.cash_out,
    expected_cash = f.expected_cash, counted_cash = null, difference = null,
    sales_total = f.sales_total, orders_count = f.orders_count, close_note = 'Ditutup paksa: ' || v_reason
  where id = s.id;
  perform public.pos_post_shift(s.id);
  return public.pos_shift_summary(s.id);
end $$;
revoke execute on function public.pos_force_close_shift(uuid, text) from public, anon;
grant execute on function public.pos_force_close_shift(uuid, text) to authenticated;

-- 8. Ringkasan shift: tambah 'deferred' (migration ini aktif) dan 'force_closed'
create or replace function public.pos_shift_summary(p_shift uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s public.pos_shifts; f record; show_expected boolean;
begin
  select * into s from public.pos_shifts where id = p_shift;
  if s.id is null or s.business_id is distinct from public.current_business_id() or not public.can_keyin_outlet(s.outlet_id) then
    raise exception 'Shift tidak dijumpai';
  end if;
  show_expected := s.closed_at is not null or public.can_admin_outlet(s.outlet_id);
  if s.closed_at is not null then
    return jsonb_build_object('id', s.id, 'open', false, 'opened_at', s.opened_at, 'closed_at', s.closed_at,
      'opening_float', s.opening_float, 'cash_sales', s.cash_sales, 'cash_refunds', s.cash_refunds,
      'cash_in', s.cash_in, 'cash_out', s.cash_out, 'expected_cash', s.expected_cash, 'counted_cash', s.counted_cash,
      'difference', s.difference, 'sales_total', s.sales_total, 'orders_count', s.orders_count, 'note', s.close_note,
      'opened_by', (select email from auth.users where id = s.opened_by), 'closed_by', (select email from auth.users where id = s.closed_by),
      'by_method', (select by_method from public.pos_shift_figures(s.id)), 'show_expected', true,
      'force_closed', s.force_closed, 'deferred', true);
  end if;
  select * into f from public.pos_shift_figures(s.id);
  return jsonb_build_object('id', s.id, 'open', true, 'opened_at', s.opened_at, 'opening_float', s.opening_float,
    'cash_sales', f.cash_sales, 'cash_refunds', f.cash_refunds, 'cash_in', f.cash_in, 'cash_out', f.cash_out,
    'expected_cash', case when show_expected then f.expected_cash end, 'sales_total', f.sales_total,
    'orders_count', f.orders_count, 'voided_count', f.voided_count, 'by_method', f.by_method,
    'open_bills', (select count(*) from public.pos_orders o where o.outlet_id = s.outlet_id and o.status = 'terbuka'),
    'opened_by', (select email from auth.users where id = s.opened_by), 'show_expected', show_expected,
    'deferred', true);
end $$;

commit;
