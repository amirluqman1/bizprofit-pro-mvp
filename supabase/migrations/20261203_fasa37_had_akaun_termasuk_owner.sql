-- =====================================================================
-- BizProfit Pro · Fasa 37: Had akaun pakej KIRA owner sekali
--
-- Permintaan pengguna (3 Dis): "had pakej tu patutnya termasuk owner". Dulu (Fasa 12) had
-- hanya mengira akaun SELAIN owner, jadi Free sebenarnya 3 akaun (owner + 2) dan Pro 11.
-- Keputusan pengguna: nombor had kekal 2 (Free) dan 10 (Pro), kini TERMASUK owner:
--   Free = 2 akaun semua sekali (owner + 1), Pro = 10 (owner + 9), Business = tanpa had.
-- Dua owner dalam satu syarikat (dibenarkan) kedua-duanya dikira.
--
-- Apa berubah: hanya fungsi trigger public.staff_plan_limit() (trigger trg_staff_plan_limit
-- sedia ada pada staff_profiles, tak diubah). plan_limits() kekal (lajur max_staff kini
-- bermaksud jumlah akaun termasuk owner; nama lajur sengaja tak ditukar).
--   * INSERT akaun baharu (jemputan diterima, daftar syarikat): dikira SEMUA akaun lain dalam
--     syarikat itu (apa-apa peranti dan peranan, termasuk owner). Kalau sudah >= had: ditolak.
--     Akaun owner pertama syarikat baharu sentiasa lepas (bilangan lain = 0).
--   * UPDATE peranan di dalam syarikat yang sama (naik/turun admin, manager, owner): sentiasa
--     dibenarkan kerana tak menambah akaun. Jadi turun pakej tak menyekat urus peranan.
--   * Pindah akaun ke syarikat lain (UPDATE business_id): dikira di syarikat destinasi.
--
-- Prinsip pakej tak berubah: turun pakej TIDAK memadam akaun lama; cuma tak boleh TAMBAH.
-- Siapa boleh buat apa: tiada polisi RLS baharu/berubah. Had dikuatkuasa di database (trigger).
-- Syarikat sedia ada semua Business (tanpa had) pada 3 Dis, jadi tiada akaun yang melanggar.
-- =====================================================================
begin;

create or replace function public.staff_plan_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare lim int; n int; p text;
begin
  -- tukar peranan dalam syarikat yang sama tak menambah akaun
  if tg_op = 'UPDATE' and old.business_id = new.business_id then return new; end if;
  p := public.plan_of(new.business_id);
  select max_staff into lim from public.plan_limits(p);
  if lim is null then return new; end if;                 -- Business: tanpa had
  select count(*) into n from public.staff_profiles
   where business_id = new.business_id and user_id <> new.user_id;
  if n >= lim then
    raise exception 'Had akaun pakej % ialah % (termasuk owner). Naik taraf pakej untuk tambah akaun.', initcap(p), lim
      using errcode = 'P0001';
  end if;
  return new;
end $$;

commit;
