-- =====================================================================
-- BizProfit Pro · Fasa 33: Bayar offline POS (masa bayar sebenar + semakan jumlah)
--
-- Keputusan pengguna 1 Dis (docs/POS_OFFLINE.md): bila internet putus, POS boleh jual dan bayar; jualan dihantar bila talian
-- kembali. Laporan mesti tunjuk MASA BAYAR SEBENAR (bukan masa dihantar), dan jumlah pada resit tablet mesti sama dengan
-- jumlah yang dikira pangkalan data (macam gaji Fasa 20).
--
-- Apa berubah:
--   1. pos_pay_order_offline(order, kaedah, tunai, jenis diskaun, nilai, sebab, masa bayar, jumlah dijangka):
--      PEMBALUT pada pos_pay_order (Fasa 32). Kiraan jumlah, diskaun, baki, semakan akses dan kunci shift TIDAK diubah:
--      semuanya masih dibuat oleh pos_pay_order. Pembalut hanya:
--        - menolak masa bayar di masa depan (lebih 5 minit), lebih 48 jam lalu, atau sebelum shift semasa dibuka;
--        - menolak jika jumlah pangkalan data tak sama dengan jumlah resit tablet (seluruh bayaran dibatalkan, bil kekal terbuka);
--        - menetapkan paid_at kepada masa bayar sebenar.
--      Dihantar dua kali: pulangkan keputusan pertama, TIDAK ubah paid_at.
--   2. pos_offline_ready(): app tablet guna untuk tahu migration ini sudah dijalankan (app tahan DB lama).
--
-- Siapa boleh buat apa:
--   Sama dengan pos_pay_order: sesiapa yang boleh guna POS outlet itu (staff ke atas, owner semua outlet).
--   Syarikat / outlet lain: ditolak oleh pos_pay_order (Order tidak dijumpai / Tiada akses). anon: tiada akses.
--
-- Kes tepi:
--   - Trigger pos_orders_shift_guard mengisi shift_id ikut shift yang DIBUKA semasa dihantar. Shift tak boleh ditutup selagi ada
--     jualan offline belum dihantar (disekat di app), dan masa bayar sebelum shift dibuka ditolak di sini.
--   - paid_at dikemas kini selepas pos_pay_order; trigger shift hanya berjalan pada ubah status, jadi shift_id tak berubah.
--   - pos_post_shift (tutup shift) guna tarikh bayar waktu Malaysia daripada paid_at, jadi jualan offline masuk Rekod pada hari yang betul.
--   - created_at bil yang dibuat offline ialah masa dihantar (lajur tak boleh ditulis oleh tablet); laporan guna paid_at.
-- Seluruh skrip satu transaksi: kalau satu langkah gagal, tiada apa berubah.
-- =====================================================================
begin;

create function public.pos_offline_ready() returns boolean
language sql stable set search_path = '' as $$ select true $$;
revoke execute on function public.pos_offline_ready() from public, anon;
grant execute on function public.pos_offline_ready() to authenticated;

create function public.pos_pay_order_offline(
  p_order uuid, p_payment_method text, p_cash_received numeric,
  p_discount_type text, p_discount_value numeric, p_discount_reason text,
  p_paid_at timestamptz, p_expected_total numeric)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r jsonb;
  sh public.pos_shifts;
begin
  if p_paid_at is null then raise exception 'Masa bayar diperlukan'; end if;
  if p_paid_at > now() + interval '5 minutes' then raise exception 'Masa bayar tidak sah (di masa depan)'; end if;
  if p_paid_at < now() - interval '48 hours' then raise exception 'Jualan offline terlalu lama (lebih 48 jam). Semak dengan owner.'; end if;
  if p_expected_total is null or p_expected_total <= 0 then raise exception 'Jumlah resit diperlukan'; end if;

  -- Semua kiraan, diskaun, akses dan kunci shift di sini (Fasa 32). Gagal di sini = tiada apa berubah.
  r := public.pos_pay_order(p_order, p_payment_method, p_cash_received, p_discount_type, p_discount_value, p_discount_reason);

  -- Dihantar dua kali (line lemah): pulangkan keputusan pertama, jangan ubah masa bayar.
  if coalesce((r ->> 'already_paid')::boolean, false) then return r; end if;

  if (r ->> 'total')::numeric <> p_expected_total then
    raise exception 'Jumlah tidak sama: resit tablet RM %, pangkalan data RM %. Semak harga menu.',
      to_char(p_expected_total, 'FM999999990.00'), to_char((r ->> 'total')::numeric, 'FM999999990.00');
  end if;

  select s.* into sh from public.pos_shifts s join public.pos_orders o on o.shift_id = s.id where o.id = p_order;
  if sh.id is null or p_paid_at < sh.opened_at - interval '1 minute' then
    raise exception 'Masa bayar sebelum shift ini dibuka. Semak dengan owner.';
  end if;

  update public.pos_orders set paid_at = p_paid_at where id = p_order;
  return r || jsonb_build_object('paid_at', p_paid_at);
end $$;
revoke execute on function public.pos_pay_order_offline(uuid, text, numeric, text, numeric, text, timestamptz, numeric) from public, anon;
grant execute on function public.pos_pay_order_offline(uuid, text, numeric, text, numeric, text, timestamptz, numeric) to authenticated;

commit;
