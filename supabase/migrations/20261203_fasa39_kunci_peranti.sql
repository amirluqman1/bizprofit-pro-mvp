-- =====================================================================
-- BizProfit Pro · Fasa 39: Kunci peranti (satu akaun satu fon)
--
-- Tujuan: elak satu akaun dikongsi banyak orang/fon sehingga had akaun pakej tak bermakna.
-- Cara kerja:
--   * Setiap pelayar/fon/APK ada ID peranti rawak (disimpan di peranti) dan menghantarnya dalam
--     header `x-device-id` pada setiap permintaan Data API.
--   * register_device() dipanggil selepas log masuk: peranti pertama didaftar; peranti seterusnya
--     didaftar hanya jika bilangan < had (max_devices, asal 1). Selebihnya 'blocked'.
--   * device_gate() ialah fungsi pra-permintaan PostgREST (pgrst.db_pre_request): dalam mod
--     'enforce' ia menolak (HTTP 403, kod device_locked) permintaan dari peranti yang tak dibenarkan.
--   * Peranti "dibenarkan" = salah satu max_devices peranti PERTAMA (ikut first_seen) bagi akaun itu.
--     Peranti belum berdaftar dibenarkan hanya jika masih ada ruang.
--   * Mod 'observe' (asal): hanya merekod semua peranti (tanpa sekatan) supaya owner nampak
--     senarai dahulu. Mod 'enforce': sekatan aktif.
--   * Owner/admin lihat senarai peranti dan reset (list_devices, reset_devices).
--
-- Siapa boleh buat apa:
--   * Pengguna biasa: tak boleh baca/ubah jadual langsung (RLS hidup, tiada polisi, hak dicabut);
--     hanya register_device() untuk akaun sendiri.
--   * list_devices()/reset_devices(): owner = semua akaun syarikatnya (termasuk owner lain);
--     admin = manager & staff di outletnya sahaja. Manager/staff: tiada akses. Syarikat lain: tiada.
--
-- Kes tepi: permintaan tanpa header: dibenarkan hanya bila akaun belum ada peranti berdaftar.
--   Ralat tak dijangka dalam device_gate() = benarkan (fail-open) supaya app tak mati.
--   Realtime/Storage tak lalu Data API, jadi tak disekat. POS offline tak terjejas.
--   Admin tak boleh reset peranti sendiri (owner boleh).
--
-- MIGRATION INI TIDAK MENGAKTIFKAN SEKATAN. Pengaktifan (langkah berasingan, dengan kebenaran pengguna):
--   update public.device_lock_config set mode = 'enforce';
--   alter role authenticator set pgrst.db_pre_request = 'public.device_gate';
--   notify pgrst, 'reload config';
-- Batal:  alter role authenticator reset pgrst.db_pre_request; notify pgrst, 'reload config';
-- =====================================================================
begin;

create table public.device_lock_config (
  id boolean primary key default true check (id),            -- satu baris sahaja
  mode text not null default 'observe' check (mode in ('observe', 'enforce')),
  max_devices int not null default 1 check (max_devices between 1 and 10)
);
insert into public.device_lock_config default values;
alter table public.device_lock_config enable row level security;
revoke all on public.device_lock_config from public, anon, authenticated;

create table public.account_devices (
  user_id uuid not null references auth.users (id) on delete cascade,
  device_id text not null check (length(device_id) between 16 and 64),
  label text check (label is null or length(label) <= 80),
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  primary key (user_id, device_id)
);
alter table public.account_devices enable row level security;
revoke all on public.account_devices from public, anon, authenticated;

-- Dibenarkan? (lihat header). p_device boleh null.
create function public.device_allowed(p_user uuid, p_device text)
returns boolean language sql stable security definer set search_path = '' as $$
  with lim as (select max_devices from public.device_lock_config),
  d as (select device_id, row_number() over (order by first_seen, device_id) rn
          from public.account_devices where user_id = p_user)
  select coalesce(
    (select d.rn <= (select max_devices from lim) from d where d.device_id = p_device),
    (select count(*) from d) < (select max_devices from lim))
$$;
revoke execute on function public.device_allowed(uuid, text) from public, anon, authenticated;

-- Daftar/segarkan peranti akaun sendiri. Pulangkan 'ok' atau 'blocked'.
create function public.register_device(p_device text, p_label text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); m text; found_ boolean;
begin
  if uid is null then raise exception 'Perlu log masuk'; end if;
  if p_device is null or length(p_device) not between 16 and 64 then raise exception 'ID peranti tak sah'; end if;
  perform pg_advisory_xact_lock(hashtext(uid::text));
  select mode into m from public.device_lock_config;
  select exists (select 1 from public.account_devices where user_id = uid and device_id = p_device) into found_;
  if found_ then
    update public.account_devices set last_seen = now(), label = coalesce(left(p_label, 80), label)
     where user_id = uid and device_id = p_device;
  elsif m = 'observe' or public.device_allowed(uid, p_device) then
    insert into public.account_devices (user_id, device_id, label) values (uid, p_device, left(p_label, 80));
  else
    return 'blocked';
  end if;
  if m = 'observe' then return 'ok'; end if;
  return case when public.device_allowed(uid, p_device) then 'ok' else 'blocked' end;
end $$;
revoke execute on function public.register_device(text, text) from public, anon;
grant execute on function public.register_device(text, text) to authenticated;

-- Fungsi pra-permintaan PostgREST. Dijalankan pada SETIAP permintaan Data API (anon & authenticated).
create function public.device_gate()
returns void language plpgsql security definer set search_path = '' as $$
declare c json; h json; sub_ text; dev text;
begin
  if (select mode from public.device_lock_config) <> 'enforce' then return; end if;
  c := nullif(current_setting('request.jwt.claims', true), '')::json;
  if c is null or c ->> 'role' is distinct from 'authenticated' then return; end if;   -- anon, service_role: lepas
  sub_ := c ->> 'sub';
  if sub_ is null then return; end if;
  h := nullif(current_setting('request.headers', true), '')::json;
  dev := nullif(h ->> 'x-device-id', '');
  if not public.device_allowed(sub_::uuid, dev) then
    raise sqlstate 'PGRST' using
      message = '{"code":"device_locked","message":"Akaun ini dikunci pada peranti lain","details":"Minta owner reset peranti akaun ini","hint":"Device locked"}',
      detail = '{"status":403,"headers":{}}';
  end if;
exception
  when sqlstate 'PGRST' then raise;
  when others then return;   -- fail-open: ralat dalaman jangan matikan app
end $$;
revoke execute on function public.device_gate() from public;
grant execute on function public.device_gate() to anon, authenticated;

-- Boleh urus peranti akaun ini? (owner: semua; admin: manager/staff di outletnya)
create function public.can_manage_devices(p_user uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare sp public.staff_profiles;
begin
  select * into sp from public.staff_profiles where user_id = p_user and business_id = public.current_business_id();
  if not found then return false; end if;
  return public.is_owner() or (public.can_admin_outlet(sp.outlet_id) and sp.role in ('manager', 'staff'));
end $$;
revoke execute on function public.can_manage_devices(uuid) from public, anon, authenticated;

create function public.list_devices()
returns table (user_id uuid, email text, role text, outlet_id uuid, device_id text, label text,
               first_seen timestamptz, last_seen timestamptz, allowed boolean)
language sql stable security definer set search_path = '' as $$
  select s.user_id, u.email::text, s.role, s.outlet_id, d.device_id, d.label, d.first_seen, d.last_seen,
         public.device_allowed(s.user_id, d.device_id)
    from public.staff_profiles s
    join auth.users u on u.id = s.user_id
    left join public.account_devices d on d.user_id = s.user_id
   where s.business_id = public.current_business_id() and public.can_manage_devices(s.user_id)
   order by u.email, d.first_seen
$$;
revoke execute on function public.list_devices() from public, anon;
grant execute on function public.list_devices() to authenticated;

-- Reset semua peranti akaun (p_device null) atau satu peranti. Pulangkan bilangan dipadam.
create function public.reset_devices(p_user uuid, p_device text default null)
returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not public.can_manage_devices(p_user) then raise exception 'Tiada akses'; end if;
  delete from public.account_devices where user_id = p_user and (p_device is null or device_id = p_device);
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.reset_devices(uuid, text) from public, anon;
grant execute on function public.reset_devices(uuid, text) to authenticated;

commit;
