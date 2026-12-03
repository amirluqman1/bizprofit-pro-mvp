-- =====================================================================
-- BizProfit Pro · Fasa 41: Satu akaun, satu peranti AKTIF pada satu masa (log masuk baru ambil alih)
--
-- Keputusan pengguna (3 Dis): "1 device 1 akaun sahaja pada 1 masa". Fasa 39 mengunci akaun pada peranti PERTAMA
-- selama-lamanya (perlu owner reset bila tukar fon). Kini: peranti yang BARU log masuk menjadi peranti aktif dan
-- peranti lama terus tersekat (tanpa owner). Satu akaun tak boleh dipakai serentak di dua fon, jadi berkongsi akaun
-- tak praktikal. Owner/admin masih boleh reset (kosongkan peranti aktif).
--
-- Apa berubah:
--   * account_devices.activated_at: masa peranti dijadikan aktif. Aktif = `max_devices` peranti dengan activated_at
--     TERBARU (asal 1). Peranti tanpa activated_at (rekod sahaja) tak aktif.
--   * register_device(p_device, p_label, p_takeover default false): p_takeover=true hanya dihantar app selepas log masuk
--     sebenar (bukan buka semula app) dan menjadikan peranti ini aktif. Tanpa takeover: peranti hanya jadi aktif jika
--     masih ada ruang (tiada peranti aktif); kalau tidak 'blocked' (mod enforce) / direkod tak aktif (mod observe).
--   * device_allowed(): peranti berdaftar-aktif dibenarkan jika kedudukannya (ikut activated_at terbaru) <= max_devices;
--     peranti lain/belum berdaftar dibenarkan hanya jika bilangan peranti aktif < max_devices.
--   * activated_at guna clock_timestamp() (bukan now()) supaya dua pendaftaran dalam satu transaksi pun tertib.
--   * Data sedia ada: bagi setiap akaun, peranti yang terakhir digunakan (last_seen) dijadikan aktif.
-- Siapa boleh buat apa: tiada polisi RLS berubah (jadual masih tertutup; akses melalui fungsi). reset_devices/
-- list_devices (Fasa 39) kekal. Kes tepi: mod 'observe' tetap merekod tanpa menyekat; offline POS tak terjejas.
-- =====================================================================
begin;

alter table public.account_devices add column activated_at timestamptz;
update public.account_devices d set activated_at = d.last_seen
 where (d.user_id, d.device_id) in (
   select distinct on (user_id) user_id, device_id from public.account_devices order by user_id, last_seen desc, device_id);

create or replace function public.device_allowed(p_user uuid, p_device text)
returns boolean language sql stable security definer set search_path = '' as $$
  with lim as (select max_devices from public.device_lock_config),
  a as (select device_id, row_number() over (order by activated_at desc, device_id) rn
          from public.account_devices where user_id = p_user and activated_at is not null)
  select coalesce(
    (select a.rn <= (select max_devices from lim) from a where a.device_id = p_device),
    (select count(*) from a) < (select max_devices from lim))
$$;

drop function public.register_device(text, text);
create function public.register_device(p_device text, p_label text default null, p_takeover boolean default false)
returns text language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); m text; found_ boolean; room boolean;
begin
  if uid is null then raise exception 'Perlu log masuk'; end if;
  if p_device is null or length(p_device) not between 16 and 64 then raise exception 'ID peranti tak sah'; end if;
  perform pg_advisory_xact_lock(hashtext(uid::text));
  select mode into m from public.device_lock_config;
  select exists (select 1 from public.account_devices where user_id = uid and device_id = p_device) into found_;
  -- ada ruang? (dikira SEBELUM mengubah apa-apa)
  select (select count(*) from public.account_devices where user_id = uid and activated_at is not null)
         < (select max_devices from public.device_lock_config) into room;
  if found_ then
    update public.account_devices
       set last_seen = now(), label = coalesce(left(p_label, 80), label),
           activated_at = case when p_takeover or (activated_at is null and room) then clock_timestamp() else activated_at end
     where user_id = uid and device_id = p_device;
  else
    insert into public.account_devices (user_id, device_id, label, activated_at)
    values (uid, p_device, left(p_label, 80), case when p_takeover or room then clock_timestamp() end);
  end if;
  -- simpan paling banyak 10 peranti tak aktif terbaharu bagi setiap akaun (elak jadual membengkak)
  delete from public.account_devices d where d.user_id = uid and d.activated_at is null
     and d.device_id not in (select device_id from public.account_devices
                              where user_id = uid and activated_at is null order by last_seen desc limit 10);
  if m = 'observe' then return 'ok'; end if;
  return case when public.device_allowed(uid, p_device) then 'ok' else 'blocked' end;
end $$;
revoke execute on function public.register_device(text, text, boolean) from public, anon;
grant execute on function public.register_device(text, text, boolean) to authenticated;

commit;
