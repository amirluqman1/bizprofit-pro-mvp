-- =====================================================================
-- BizProfit Pro · Fasa 38: Had akaun pakej Pro turun dari 10 ke 5 (termasuk owner)
--
-- Permintaan pengguna (3 Dis): "pro plan 5 pengguna je including owner, 10 banyak sangat".
-- Apa berubah: hanya fungsi public.plan_limits(): lajur max_staff untuk 'pro' 10 -> 5.
-- Free kekal 2, Business kekal tanpa had. Trigger staff_plan_limit (Fasa 37) tak diubah;
-- ia baca nombor dari plan_limits(), jadi terus berkuat kuasa.
--
-- Prinsip pakej: akaun SEDIA ADA tidak dipadam. Syarikat Pro yang sudah lebih 5 akaun
-- kekal semua akaunnya (boleh log masuk, ubah peranan); cuma tak boleh TAMBAH akaun baharu
-- sampai bilangan turun di bawah 5 atau naik ke Business.
-- Percubaan 30 hari (plan free + trial aktif) turut dapat had 5 kerana ia bertindak sebagai Pro.
-- Semakan production 3 Dis: tiada syarikat melebihi 5 akaun (paling banyak 4).
-- Siapa boleh buat apa: tiada polisi RLS berubah.
-- =====================================================================
begin;

create or replace function public.plan_limits(p_plan text)
returns table (max_outlets int, max_staff int) language sql immutable set search_path = '' as $$
  select case p_plan when 'business' then 10 else 1 end,
         case p_plan when 'free' then 2 when 'pro' then 5 else null end   -- null = tanpa had; jumlah termasuk owner
$$;

commit;
