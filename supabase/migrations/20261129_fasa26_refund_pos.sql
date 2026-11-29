-- =====================================================================
-- BizProfit Pro · Fasa 26: Refund sebahagian order POS (pilih item + kuantiti)
--
-- Keputusan pengguna 29 Nov:
--   - Refund sebahagian: pilih item dan kuantiti. Jumlah dikira DATABASE dari harga sebenar order
--     (harga asas + modifier, Fasa 25). Tiada taip jumlah RM bebas.
--   - Owner/admin sahaja, sebab wajib.
--   - Rekod: transaksi Out baru kategori "Refund POS". Jualan asal TIDAK diubah.
--   - Duit dipulangkan ikut kaedah bayar asal order.
--
-- Apa berubah:
--   1. pos_refunds (satu baris setiap refund) + pos_refund_items (item & kuantiti dipulangkan).
--      Tiada sesiapa boleh tulis terus (hanya fungsi di bawah) dan baris tidak boleh diubah/dipadam
--      (log kekal). ID refund dijana di tablet: hantar semula tidak mencipta refund kedua.
--   2. pos_refund_order(refund, order, items, sebab): semak, cipta transaksi Out, rekod shift.
--   3. Refund TUNAI menolak jangkaan laci shift semasa (pos_shift_figures.cash_refunds). Refund tunai
--      WAJIB ada shift dibuka (supaya laci tepat). Refund QR/kad tidak sentuh laci.
--   4. pos_void_order: order yang sudah ada refund tidak boleh dibatal penuh (elak duit dipulangkan
--      dua kali). Baki dipulangkan melalui refund.
--   5. Transaksi refund dilindungi di Rekod (tak boleh ubah/padam), sama macam jualan POS.
--
-- Siapa boleh buat apa:
--   Refund: owner (semua outlet), admin (outlet sendiri). Manager & staff: ditolak.
--   Baca pos_refunds: owner/admin outlet itu sahaja. Syarikat lain: tiada akses.
--   Refund tidak dikunci pakej (ia betulkan wang pelanggan, sama dengan batal order).
--
-- Kes tepi:
--   - Order belum dibayar / sudah dibatal: ditolak. Kuantiti melebihi baki belum dipulangkan: ditolak.
--   - Refund berulang pada order sama dibenarkan sehingga semua item habis dipulangkan.
--   - Refund merentas shift: ditolak sebagai tunai tolak dari shift ketika refund dibuat (bukan shift jualan).
--   - Laporan shift "Sales" kekal angka kasar; refund tunai dipaparkan sebagai baris berasingan.
-- Seluruh skrip satu transaksi: kalau satu langkah gagal, tiada apa berubah.
-- =====================================================================
begin;

-- 1. Table ---------------------------------------------------------------------------------
create table public.pos_refunds (
  id uuid primary key,                       -- dijana di tablet (selamat dihantar semula)
  business_id uuid not null default public.current_business_id() references public.businesses(id),
  order_id uuid not null,
  outlet_id uuid not null,
  shift_id uuid references public.pos_shifts(id),
  amount numeric(12,2) not null check (amount > 0),
  payment_method text not null,
  reason text not null check (length(btrim(reason)) between 1 and 200),
  transaction_id bigint references public.transactions(id) on delete set null,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  constraint pos_refunds_biz_key unique (business_id, id),
  constraint pos_refunds_order_fk foreign key (business_id, order_id) references public.pos_orders (business_id, id)
);
create index idx_pos_refunds_order on public.pos_refunds (order_id);
create index idx_pos_refunds_shift on public.pos_refunds (shift_id);
create index idx_pos_refunds_tx on public.pos_refunds (transaction_id);

create table public.pos_refund_items (
  refund_id uuid not null,
  business_id uuid not null,
  order_item_id uuid not null references public.pos_order_items(id),
  qty integer not null check (qty > 0),
  amount numeric(12,2) not null check (amount > 0),
  primary key (refund_id, order_item_id),
  foreign key (business_id, refund_id) references public.pos_refunds (business_id, id)
);
create index idx_pos_refund_items_item on public.pos_refund_items (order_item_id);

do $$
declare t text;
begin
  foreach t in array array['pos_refunds', 'pos_refund_items'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format($p$create policy tenant_isolation on public.%I as restrictive for all to authenticated
      using (business_id = (select public.current_business_id()))
      with check (business_id = (select public.current_business_id()))$p$, t);
  end loop;
end $$;
create policy "admin baca refund" on public.pos_refunds for select to authenticated
  using ((select public.can_admin_outlet(pos_refunds.outlet_id)));
create policy "admin baca item refund" on public.pos_refund_items for select to authenticated
  using (exists (select 1 from public.pos_refunds r where r.id = refund_id
                 and (select public.can_admin_outlet(r.outlet_id))));

-- Log kekal: tidak boleh diubah atau dipadam oleh sesiapa pun.
create function public.pos_refunds_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Rekod refund tidak boleh diubah atau dipadam.';
end $$;
revoke execute on function public.pos_refunds_immutable() from public, anon, authenticated;
create trigger trg_pos_refunds_immutable before update or delete on public.pos_refunds
  for each row execute function public.pos_refunds_immutable();
create trigger trg_pos_refund_items_immutable before update or delete on public.pos_refund_items
  for each row execute function public.pos_refunds_immutable();

-- 2. Refund --------------------------------------------------------------------------------
create function public.pos_refund_order(p_refund uuid, p_order uuid, p_items jsonb, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  o public.pos_orders; r public.pos_refunds; it record; x record;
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

  -- Dihantar semula selepas berjaya: pulangkan hasil yang sama.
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

  -- Semak setiap item; jumlah dikira daripada harga order (bukan dari tablet).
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

  insert into public.categories (business_id, key, name, type, counts_in_profit, is_sales)
  values (o.business_id, 'OUTREFUNDPOS', 'Refund POS', 'Out', true, false)
  on conflict do nothing;

  insert into public.transactions (business_id, transaction_date, type, category, amount, description, payment_method,
                                   reference_no, outlet_id, created_by)
  values (o.business_id, (now() at time zone 'Asia/Kuala_Lumpur')::date, 'Out', 'Refund POS', v_total,
          'Refund POS' || coalesce(' #' || o.order_no, '') || ' · ' || v_reason, o.payment_method,
          'REF-' || left(p_refund::text, 8), o.outlet_id, (select auth.uid()))
  returning id into v_tx;

  insert into public.pos_refunds (id, business_id, order_id, outlet_id, shift_id, amount, payment_method, reason, transaction_id, created_by)
  values (p_refund, o.business_id, o.id, o.outlet_id, v_shift, v_total, o.payment_method, v_reason, v_tx, (select auth.uid()));
  insert into public.pos_refund_items (refund_id, business_id, order_item_id, qty, amount)
  select p_refund, o.business_id, i, q, a from unnest(v_ids, v_qtys, v_amts) as u(i, q, a);

  return jsonb_build_object('refund_id', p_refund, 'amount', v_total, 'payment_method', o.payment_method,
                            'transaction_id', v_tx, 'already', false);
end $$;
revoke execute on function public.pos_refund_order(uuid, uuid, jsonb, text) from public, anon;
grant execute on function public.pos_refund_order(uuid, uuid, jsonb, text) to authenticated;

-- 3. Jangkaan laci: tolak refund tunai (batal penuh + refund sebahagian) ----------------------
create or replace function public.pos_shift_figures(p_shift uuid)
returns table (cash_sales numeric, cash_refunds numeric, cash_in numeric, cash_out numeric,
               expected_cash numeric, sales_total numeric, orders_count int, voided_count int, by_method jsonb)
language sql stable security definer set search_path = '' as $$
  with s as (select * from public.pos_shifts where id = p_shift),
  paid as (select o.* from public.pos_orders o where o.shift_id = p_shift and o.paid_at is not null),
  live as (select * from paid where status = 'dibayar'),
  refunds as (select o.* from public.pos_orders o where o.void_shift_id = p_shift and o.paid_at is not null),
  cr as (select coalesce((select sum(total) from refunds where public.pos_is_cash(payment_method)), 0)
              + coalesce((select sum(amount) from public.pos_refunds where shift_id = p_shift and public.pos_is_cash(payment_method)), 0) as v)
  select
    coalesce((select sum(total) from paid where public.pos_is_cash(payment_method)), 0),
    (select v from cr),
    coalesce((select sum(amount) from public.pos_shift_moves where shift_id = p_shift and kind = 'masuk'), 0),
    coalesce((select sum(amount) from public.pos_shift_moves where shift_id = p_shift and kind = 'keluar'), 0),
    (select s.opening_float from s)
      + coalesce((select sum(total) from paid where public.pos_is_cash(payment_method)), 0)
      - (select v from cr)
      + coalesce((select sum(amount) from public.pos_shift_moves where shift_id = p_shift and kind = 'masuk'), 0)
      - coalesce((select sum(amount) from public.pos_shift_moves where shift_id = p_shift and kind = 'keluar'), 0),
    coalesce((select sum(total) from live), 0),
    (select count(*)::int from live),
    (select count(*)::int from paid where status = 'batal'),
    coalesce((select jsonb_object_agg(payment_method, amt) from
              (select payment_method, sum(total) amt from live group by payment_method) m), '{}'::jsonb)
$$;

-- 4. Batal penuh: ditolak jika sudah ada refund ----------------------------------------------
create or replace function public.pos_void_order(p_order uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o public.pos_orders;
  has_items boolean;
begin
  select * into o from public.pos_orders where id = p_order for update;
  if o.id is null or o.business_id is distinct from public.current_business_id() then
    raise exception 'Order tidak dijumpai';
  end if;
  if o.status = 'batal' then raise exception 'Order ini sudah dibatalkan'; end if;
  if exists (select 1 from public.pos_refunds where order_id = o.id) then
    raise exception 'Order ini sudah ada refund. Pulangkan baki melalui Refund, bukan Batal.';
  end if;
  select exists (select 1 from public.pos_order_items where order_id = o.id and removed_at is null) into has_items;

  if o.status = 'dibayar' or has_items then
    if not public.can_admin_outlet(o.outlet_id) then
      raise exception 'Hanya owner atau admin boleh batal order yang ada item atau sudah dibayar';
    end if;
    if nullif(trim(p_reason), '') is null then raise exception 'Nyatakan sebab batal'; end if;
  elsif not public.can_keyin_outlet(o.outlet_id) then
    raise exception 'Tiada akses untuk outlet ini';
  end if;

  update public.pos_orders
     set status = 'batal', voided_at = now(), voided_by = (select auth.uid()),
         void_reason = nullif(trim(p_reason), ''), void_transaction_id = transaction_id, transaction_id = null
   where id = o.id;
  if o.transaction_id is not null then
    -- Trigger audit sedia ada (Fasa 9) merekod transaksi yang dipadam.
    perform set_config('bizprofit.pos_batal', o.transaction_id::text, true);
    delete from public.transactions where id = o.transaction_id;
    perform set_config('bizprofit.pos_batal', '', true);
  end if;
end $$;

-- 5. Lindungi transaksi POS (jualan + refund) di Rekod -----------------------------------------
create or replace function public.pos_transactions_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.pos_refunds where transaction_id = old.id) then
    raise exception 'Ini refund POS. Ia tidak boleh diubah atau dipadam di Rekod.';
  end if;
  if not exists (select 1 from public.pos_orders where transaction_id = old.id) then return coalesce(new, old); end if;
  if tg_op = 'DELETE' then
    if coalesce(current_setting('bizprofit.pos_batal', true), '') <> old.id::text then
      raise exception 'Ini jualan POS. Batalkan order melalui POS (owner/admin).';
    end if;
    return old;
  end if;
  if new.amount is distinct from old.amount or new.type is distinct from old.type
     or new.category is distinct from old.category or new.outlet_id is distinct from old.outlet_id
     or new.payment_method is distinct from old.payment_method or new.transaction_date is distinct from old.transaction_date then
    raise exception 'Ini jualan POS: jumlah, jenis, kategori, outlet, tarikh dan kaedah bayar tidak boleh diubah di Rekod.';
  end if;
  return new;
end $$;

commit;
