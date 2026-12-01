-- =====================================================================
-- BizProfit Pro · Fasa 34: Rekod jualan POS = satu baris setiap kaedah bayaran (bukan satu baris setiap order)
--
-- Keputusan pengguna 1 Dis: Rekod jadi sesak bila setiap order POS ada baris sendiri. Bila shift ditutup, jualan digabung:
-- SATU transaksi "Jualan POS" bagi setiap (tarikh bayar waktu Malaysia + kaedah bayaran) dalam shift itu. Contoh: shift
-- dengan tunai + DuitNow QR = 2 baris. Satu transaksi hanya boleh ada satu kaedah bayaran, sebab itu dipecahkan ikut kaedah
-- (supaya Rekod masih boleh dipadankan dengan duit laci dan duit masuk bank/QR).
--
-- Apa berubah:
--   1. pos_post_shift (dalaman, dipanggil oleh tutup shift / tutup paksa): order dibayar yang belum masuk Rekod digabung ikut
--      (tarikh bayar KL, kaedah bayar). Jumlah baris = jumlah bersih order (lepas diskaun dan refund sebelum tutup).
--      Setiap order diberi transaction_id baris gabungan itu (ramai order, satu transaksi). Cash out: tak berubah (satu baris
--      setiap cash out). Keterangan: "Jualan POS · Shift 08:34-16:20". created_by = orang yang menutup shift.
--   2. pos_void_order: batal order yang sudah masuk Rekod. Kalau transaksinya dikongsi order lain, jumlah transaksi DITOLAK
--      sebanyak order itu (BUKAN padam seluruh baris). Kalau itu order terakhir, transaksi dipadam macam dulu. Order lama
--      (satu order = satu transaksi, dari Fasa 30-33) berfungsi seperti dulu.
--   3. pos_transactions_guard: benarkan transaksi POS dikurangkan jumlahnya HANYA oleh pos_void_order (bendera
--      bizprofit.pos_batal). Ubah/padam lain di Rekod tetap ditolak. Setiap pengurangan direkod transaction_audit (Fasa 9).
--
-- Tak berubah: refund selepas tutup (transaksi Out "Refund POS" berasingan, order.transaction_id bukan null = sudah di Rekod),
-- jangkaan laci (dikira dari pos_orders/pos_refunds), diskaun, bayar offline, transaksi lama di Rekod (tidak disentuh).
--
-- Siapa boleh buat apa: tiada perubahan akses. pos_post_shift kekal dalaman (tiada grant). Batal order: owner/admin sahaja
-- bagi order dibayar, sebab wajib (Fasa 26).
--
-- Kes tepi:
--   - Shift lepas tengah malam: satu baris untuk setiap hari kalendar (laporan harian kekal betul).
--   - Order penuh di-refund sebelum tutup (bersih RM 0): tiada baris, transaction_id kekal kosong (sama macam dulu).
--   - Keterangan baris tiada bilangan order (supaya tak jadi lapuk bila ada order dibatal); butiran order di tab Today/laporan shift.
--   - pos_post_shift dipanggil dua kali: order yang sudah ada transaction_id dilangkau (tiada baris berganda).
-- Seluruh skrip satu transaksi: kalau satu langkah gagal, tiada apa berubah.
-- =====================================================================
begin;

-- 1. Tutup shift: gabung jualan --------------------------------------------------------------
create or replace function public.pos_post_shift(p_shift uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  s public.pos_shifts; g record; m record;
  v_desc text; v_method text; v_tx bigint;
begin
  select * into s from public.pos_shifts where id = p_shift;
  if s.id is null or s.closed_at is null then raise exception 'Shift belum ditutup'; end if;

  insert into public.categories (business_id, key, name, type, counts_in_profit, is_sales)
  values (s.business_id, 'INPOS', 'Jualan POS', 'In', true, true)
  on conflict do nothing;

  v_desc := 'Jualan POS · Shift ' || to_char(s.opened_at at time zone 'Asia/Kuala_Lumpur', 'HH24:MI')
            || '-' || to_char(s.closed_at at time zone 'Asia/Kuala_Lumpur', 'HH24:MI');

  for g in
    with n as (
      select o.id, o.business_id, o.outlet_id, o.payment_method,
             (o.paid_at at time zone 'Asia/Kuala_Lumpur')::date as d,
             o.total - coalesce((select sum(r.amount) from public.pos_refunds r where r.order_id = o.id), 0) as net
        from public.pos_orders o
       where o.shift_id = p_shift and o.status = 'dibayar' and o.transaction_id is null)
    select d, payment_method, business_id, outlet_id, sum(net) as net, array_agg(id) as ids
      from n
     where net > 0                       -- penuh di-refund sebelum tutup: tiada jualan untuk direkod
     group by d, payment_method, business_id, outlet_id
     order by d, payment_method
  loop
    insert into public.transactions (business_id, transaction_date, type, category, amount, description, payment_method,
                                     reference_no, outlet_id, created_by)
    values (g.business_id, g.d, 'In', 'Jualan POS', g.net, v_desc, g.payment_method,
            'POS-' || left(s.id::text, 8), g.outlet_id, coalesce(s.closed_by, s.opened_by))
    returning id into v_tx;
    update public.pos_orders set transaction_id = v_tx where id = any (g.ids);
  end loop;

  -- Cash out: satu baris setiap cash out (tak berubah dari Fasa 30)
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

-- 2. Batal order yang sudah masuk Rekod: kurangkan transaksi gabungan, jangan padam semuanya -----
create or replace function public.pos_void_order(p_order uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o public.pos_orders;
  has_items boolean;
  v_others int; v_amount numeric;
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
    perform set_config('bizprofit.pos_batal', o.transaction_id::text, true);
    select count(*) into v_others from public.pos_orders where transaction_id = o.transaction_id;   -- order ini sudah dilepaskan di atas
    select amount into v_amount from public.transactions where id = o.transaction_id;
    if v_others > 0 and v_amount > o.total then
      -- baris gabungan: tolak jumlah order ini sahaja (audit Fasa 9 merekod 'ubah' dengan jumlah lama + baru)
      update public.transactions set amount = amount - o.total where id = o.transaction_id;
    else
      -- order terakhir atau order lama (satu order = satu transaksi): padam, direkod audit Fasa 9
      delete from public.transactions where id = o.transaction_id;
    end if;
    perform set_config('bizprofit.pos_batal', '', true);
  end if;
end $$;

-- 3. Lindungi transaksi POS: jumlah hanya boleh dikurangkan oleh pos_void_order ---------------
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
  -- Kurangkan jumlah (batal satu order dalam baris gabungan): hanya melalui pos_void_order, tiada medan lain berubah
  if coalesce(current_setting('bizprofit.pos_batal', true), '') = old.id::text
     and new.amount < old.amount and new.type is not distinct from old.type
     and new.category is not distinct from old.category and new.outlet_id is not distinct from old.outlet_id
     and new.payment_method is not distinct from old.payment_method and new.transaction_date is not distinct from old.transaction_date then
    return new;
  end if;
  if new.amount is distinct from old.amount or new.type is distinct from old.type
     or new.category is distinct from old.category or new.outlet_id is distinct from old.outlet_id
     or new.payment_method is distinct from old.payment_method or new.transaction_date is distinct from old.transaction_date then
    raise exception 'Ini jualan POS: jumlah, jenis, kategori, outlet, tarikh dan kaedah bayar tidak boleh diubah di Rekod.';
  end if;
  return new;
end $$;

commit;
