-- Fasa 29: staff POS hanya nampak order sendiri; hari ikut masa BAYAR (waktu Malaysia)
--
-- Masalah:
--  1. Polisi "baca order pos" (Fasa 19) bagi SEMUA staf outlet baca SEMUA order hari ini, jadi
--     seorang kaunter nampak jualan, resit dan jumlah rakan sekerja (tab Today di POS).
--  2. Polisi tapis ikut order_date (tarikh bil DIBUKA), bukan masa bayar. Bil dibuka semalam dan
--     dibayar hari ini (atau dibuka 11:55 malam, dibayar selepas tengah malam) tak nampak oleh staf,
--     walhal Rekod dan shift mengira ikut masa bayar.
--
-- Selepas migration ini (baca order, jadual pos_orders):
--  - owner / admin outlet itu : semua order, semua tarikh (tak berubah).
--  - manager outlet itu       : bil terbuka + order dibayar/dibatal HARI INI (ikut masa bayar/batal, KL).
--  - staff (kaunter)          : bil terbuka outlet (perlu dikongsi antara kaunter, belum ada jualan) +
--                               order dibayar/dibatal HARI INI yang DIA sendiri cipta, bayar atau batalkan.
--  - Syarikat lain            : tiada akses (tenant_isolation restrictive, tak diubah).
-- Item order (pos_order_items) ikut secara automatik: polisi "baca item order" bergantung pada
-- pos_orders, jadi staf hanya nampak item bagi order yang dia nampak.
--
-- Tak berubah: tulis (insert/update), fungsi bayar/batal/refund (security definer, tak bergantung pada
-- polisi baca), resit lepas bayar (staf yang bayar = paid_by, jadi masih boleh baca).
-- Kes tepi:
--  - Staf A buka bil, staf B bayar: kedua-duanya nampak (A = created_by, B = paid_by).
--  - Resit order orang lain tak boleh dicetak semula oleh staf; manager/admin boleh.
--  - Data lama tak diubah. Polisi sahaja.
begin;

-- 1. Pembantu: manager/admin outlet itu atau owner (boleh nampak semua order outlet hari ini).
create function public.pos_sees_all_orders(p_outlet uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.staff_profiles sp
    join public.outlets o on o.id = p_outlet and o.business_id = sp.business_id
    where sp.user_id = (select auth.uid())
      and (sp.role = 'owner' or (sp.role in ('admin', 'manager') and sp.outlet_id = p_outlet))
  )
$$;
revoke execute on function public.pos_sees_all_orders(uuid) from public, anon;
grant execute on function public.pos_sees_all_orders(uuid) to authenticated;

-- 2. Polisi baca order
drop policy "baca order pos" on public.pos_orders;
create policy "baca order pos" on public.pos_orders for select to authenticated
  using (
    (select public.can_admin_outlet(outlet_id))
    or ((select public.can_keyin_outlet(outlet_id))
        and (status = 'terbuka'
             or ((coalesce(paid_at, voided_at) at time zone 'Asia/Kuala_Lumpur')::date
                    = (now() at time zone 'Asia/Kuala_Lumpur')::date
                 and ((select public.pos_sees_all_orders(outlet_id))
                      or created_by = (select auth.uid())
                      or paid_by = (select auth.uid())
                      or voided_by = (select auth.uid())))))
  );

commit;
