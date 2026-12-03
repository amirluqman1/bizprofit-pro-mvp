-- =====================================================================
-- BizProfit Pro · Fasa 42: Takeover log masuk DIMATIKAN (peranti dikunci, hanya owner/admin boleh reset)
--
-- Keputusan pengguna (4 Dis): "kita biarkan macam ni supaya orang tak salah guna had user kita". Fasa 41 membenarkan
-- log masuk di peranti baru mengambil alih peranti aktif; itu membolehkan dua orang berkongsi satu akaun secara
-- bergilir. Kini: satu akaun terkunci pada peranti aktifnya; peranti lain TIDAK boleh mengambil alih walaupun log masuk.
-- Hanya owner (semua akaun syarikat) atau admin (manager/staf outletnya) boleh reset peranti di Menu, mis. bila staf
-- tukar fon. Selepas reset, peranti pertama yang membuka app menjadi aktif.
--
-- Apa berubah: lajur device_lock_config.allow_takeover (asal false). register_device() hanya mengambil kira p_takeover
-- bila allow_takeover = true. Tingkah laku takeover Fasa 41 masih ada tetapi dimatikan; boleh dihidupkan semula dengan
-- `update public.device_lock_config set allow_takeover = true;` tanpa migration.
-- Siapa boleh buat apa: tiada polisi RLS berubah (jadual masih tertutup). Kes tepi: peranti pertama bagi akaun yang
-- belum ada peranti aktif tetap menjadi aktif (ada ruang); mod 'observe' tetap merekod tanpa menyekat.
-- =====================================================================
begin;

alter table public.device_lock_config add column allow_takeover boolean not null default false;

create or replace function public.register_device(p_device text, p_label text default null, p_takeover boolean default false)
returns text language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); m text; found_ boolean; room boolean; tk boolean;
begin
  if uid is null then raise exception 'Perlu log masuk'; end if;
  if p_device is null or length(p_device) not between 16 and 64 then raise exception 'ID peranti tak sah'; end if;
  perform pg_advisory_xact_lock(hashtext(uid::text));
  select mode, (p_takeover and allow_takeover) into m, tk from public.device_lock_config;
  select exists (select 1 from public.account_devices where user_id = uid and device_id = p_device) into found_;
  select (select count(*) from public.account_devices where user_id = uid and activated_at is not null)
         < (select max_devices from public.device_lock_config) into room;
  if found_ then
    update public.account_devices
       set last_seen = now(), label = coalesce(left(p_label, 80), label),
           activated_at = case when tk or (activated_at is null and room) then clock_timestamp() else activated_at end
     where user_id = uid and device_id = p_device;
  else
    insert into public.account_devices (user_id, device_id, label, activated_at)
    values (uid, p_device, left(p_label, 80), case when tk or room then clock_timestamp() end);
  end if;
  delete from public.account_devices d where d.user_id = uid and d.activated_at is null
     and d.device_id not in (select device_id from public.account_devices
                              where user_id = uid and activated_at is null order by last_seen desc limit 10);
  if m = 'observe' then return 'ok'; end if;
  return case when public.device_allowed(uid, p_device) then 'ok' else 'blocked' end;
end $$;

commit;
