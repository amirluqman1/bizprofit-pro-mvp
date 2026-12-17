-- =====================================================================
-- Fasa 44: PIN POS. SETIAP ORANG ada PIN 4 digit sendiri (kunci skrin + PIN manager)
-- =====================================================================
-- Kenapa PIN sendiri (bukan satu PIN kongsi): PIN yang semua orang tahu tak melindungi apa-apa dan tak tunjuk siapa yang luluskan.
-- Apa berubah:
--   1. pos_pin_config (satu baris setiap syarikat, TERTUTUP): suis kunci skrin, suis PIN manager, minit idle. Owner sahaja ubah.
--   2. pos_user_pins (TERTUTUP): PIN setiap pengguna (hash bcrypt + salt/hash SHA-256 untuk semakan offline kunci skrin).
--   3. pos_pin_attempts (TERTUTUP): kiraan salah + masa kunci setiap pengguna. pos_pin_log (TERTUTUP, tak boleh diubah/dipadam):
--      rekod kelulusan PIN manager (siapa minta, siapa luluskan, untuk apa).
--   4. Fungsi (semua security definer; jadual tak boleh diakses terus):
--        get_pos_pin_config()               semua ahli: suis + sama ada PIN sendiri sudah ada.
--        set_pos_pin_config(lock,mgr,min)   OWNER sahaja.
--        set_my_pin(pin, current)           semua ahli: tetap PIN sendiri; tukar PIN sedia ada perlu PIN semasa.
--        reset_user_pin(user)               owner (semua), admin (manager/staf outletnya): buang PIN (lupa PIN). Guna can_manage_devices.
--        verify_pos_pin(pin)                semak PIN SENDIRI (kunci skrin). Berjaya = pulang salt/hash offline.
--        verify_manager_pin(pin, action)    semak PIN seorang owner/admin/manager yang layak (owner: syarikat; admin/manager: outlet SAMA
--                                           dengan pemanggil). Berjaya = direkod dalam pos_pin_log + pulang siapa yang meluluskan.
-- Peraturan:
--   - 5 salah berturut = dikunci 5 minit (setiap pengguna, kiraan dikongsi semua semakan PIN).
--   - PIN tak pernah dihantar balik. Hash offline hanya diberi kepada pemilik PIN selepas PIN sah (salinan kunci skrin).
--   - PIN manager perlu talian (PIN orang lain tak boleh disalin ke tablet).
--   - PIN ialah kawalan di kaunter (UI POS), BUKAN sempadan keselamatan database: peranan + RLS kekal penguatkuasa sebenar.
-- Kes tepi: syarikat tanpa baris pos_pin_config = semua suis mati. Pengguna tanpa PIN tak boleh lulus semakan.
-- =====================================================================
begin;

create table public.pos_pin_config (
  business_id uuid primary key references public.businesses (id) on delete cascade,
  lock_enabled boolean not null default false,
  manager_enabled boolean not null default false,
  lock_minutes int not null default 5 check (lock_minutes in (1, 2, 5, 10, 15, 30)),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.pos_pin_config enable row level security;
revoke all on public.pos_pin_config from public, anon, authenticated;

create table public.pos_user_pins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  business_id uuid not null references public.businesses (id) on delete cascade,
  pin_hash text not null,
  offline_salt text not null,
  offline_hash text not null,
  version int not null default 1,
  updated_at timestamptz not null default now()
);
alter table public.pos_user_pins enable row level security;
revoke all on public.pos_user_pins from public, anon, authenticated;

create table public.pos_pin_attempts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  fails int not null default 0,
  locked_until timestamptz
);
alter table public.pos_pin_attempts enable row level security;
revoke all on public.pos_pin_attempts from public, anon, authenticated;

create table public.pos_pin_log (
  id bigint generated always as identity primary key,
  business_id uuid not null references public.businesses (id) on delete cascade,
  requester uuid not null,
  approver uuid not null,
  action text check (action is null or length(action) <= 80),
  created_at timestamptz not null default now()
);
alter table public.pos_pin_log enable row level security;
revoke all on public.pos_pin_log from public, anon, authenticated;
-- Log tak boleh diubah atau dipadam (padam syarikat melalui cascade dibenarkan: trigger hanya sekat padam baris langsung)
create function public.pos_pin_log_immutable() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  raise exception 'Log PIN tidak boleh diubah atau dipadam';
end $$;
create trigger pos_pin_log_immutable before update or delete on public.pos_pin_log
  for each row execute function public.pos_pin_log_immutable();

-- Semak satu PIN terhadap hash p_hash untuk pengguna p_uid, dengan had cubaan. Dalaman sahaja.
-- Pulangkan: 'ok' | {locked_seconds} | {left}. p_hashes = senarai hash calon (PIN manager boleh padan mana-mana).
create function public.pos_pin_try(p_uid uuid, p_pin text, p_hashes text[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a public.pos_pin_attempts; h text; matched boolean := false;
begin
  perform pg_advisory_xact_lock(hashtext('pospin' || p_uid::text));
  select * into a from public.pos_pin_attempts where user_id = p_uid;
  if found and a.locked_until is not null and a.locked_until > now() then
    return jsonb_build_object('ok', false, 'locked_seconds', ceil(extract(epoch from a.locked_until - now()))::int);
  end if;
  if p_pin is not null and p_pin ~ '^[0-9]{4}$' then
    foreach h in array coalesce(p_hashes, '{}') loop
      if h = extensions.crypt(p_pin, h) then matched := true; exit; end if;
    end loop;
  end if;
  if matched then
    delete from public.pos_pin_attempts where user_id = p_uid;
    return jsonb_build_object('ok', true);
  end if;
  insert into public.pos_pin_attempts (user_id, fails) values (p_uid, 1)
    on conflict (user_id) do update set fails = case when public.pos_pin_attempts.locked_until is not null
        and public.pos_pin_attempts.locked_until <= now() then 1 else public.pos_pin_attempts.fails + 1 end
    returning * into a;
  if a.fails >= 5 then
    update public.pos_pin_attempts set fails = 0, locked_until = now() + interval '5 minutes' where user_id = p_uid;
    return jsonb_build_object('ok', false, 'locked_seconds', 300);
  end if;
  return jsonb_build_object('ok', false, 'left', 5 - a.fails);
end $$;
revoke execute on function public.pos_pin_try(uuid, text, text[]) from public, anon, authenticated;

create function public.get_pos_pin_config()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid(); b uuid := public.current_business_id(); c public.pos_pin_config; p public.pos_user_pins;
begin
  if uid is null or b is null then raise exception 'Perlu log masuk'; end if;
  select * into c from public.pos_pin_config where business_id = b;
  select * into p from public.pos_user_pins where user_id = uid;
  return jsonb_build_object('lock_enabled', coalesce(c.lock_enabled, false), 'manager_enabled', coalesce(c.manager_enabled, false),
    'lock_minutes', coalesce(c.lock_minutes, 5), 'has_my_pin', p.user_id is not null, 'version', coalesce(p.version, 0));
end $$;
revoke execute on function public.get_pos_pin_config() from public, anon;
grant execute on function public.get_pos_pin_config() to authenticated;

create function public.set_pos_pin_config(p_lock boolean, p_manager boolean, p_minutes int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); b uuid := public.current_business_id();
begin
  if uid is null or b is null then raise exception 'Perlu log masuk'; end if;
  if not public.is_owner() then raise exception 'Owner sahaja boleh ubah tetapan PIN'; end if;
  if p_minutes not in (1, 2, 5, 10, 15, 30) then raise exception 'Minit tak sah'; end if;
  insert into public.pos_pin_config (business_id, lock_enabled, manager_enabled, lock_minutes, updated_by)
    values (b, p_lock, p_manager, p_minutes, uid)
  on conflict (business_id) do update set lock_enabled = p_lock, manager_enabled = p_manager, lock_minutes = p_minutes,
    updated_at = now(), updated_by = uid;
  return public.get_pos_pin_config();
end $$;
revoke execute on function public.set_pos_pin_config(boolean, boolean, int) from public, anon;
grant execute on function public.set_pos_pin_config(boolean, boolean, int) to authenticated;

-- Tetap PIN sendiri. Sudah ada PIN: wajib beri PIN semasa (kena had cubaan).
create function public.set_my_pin(p_pin text, p_current text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); b uuid := public.current_business_id(); cur public.pos_user_pins; r jsonb; salt text;
begin
  if uid is null or b is null then raise exception 'Perlu log masuk'; end if;
  if p_pin is null or p_pin !~ '^[0-9]{4}$' then raise exception 'PIN mesti 4 digit'; end if;
  select * into cur from public.pos_user_pins where user_id = uid;
  if found then
    r := public.pos_pin_try(uid, p_current, array[cur.pin_hash]);
    if not (r ->> 'ok')::boolean then
      if r ? 'locked_seconds' then raise exception 'Terlalu banyak cubaan salah. Cuba lagi dalam % saat', r ->> 'locked_seconds'; end if;
      raise exception 'PIN semasa salah';
    end if;
  end if;
  salt := encode(extensions.gen_random_bytes(16), 'hex');
  insert into public.pos_user_pins (user_id, business_id, pin_hash, offline_salt, offline_hash)
    values (uid, b, extensions.crypt(p_pin, extensions.gen_salt('bf')), salt, encode(extensions.digest(salt || p_pin, 'sha256'), 'hex'))
  on conflict (user_id) do update set pin_hash = excluded.pin_hash, offline_salt = excluded.offline_salt,
    offline_hash = excluded.offline_hash, version = public.pos_user_pins.version + 1, updated_at = now();
  return public.get_pos_pin_config();
end $$;
revoke execute on function public.set_my_pin(text, text) from public, anon;
grant execute on function public.set_my_pin(text, text) to authenticated;

-- Lupa PIN: buang PIN pengguna (dia tetap PIN baharu di POS). Owner semua; admin manager/staf outletnya.
create function public.reset_user_pin(p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_manage_devices(p_user) then raise exception 'Tiada akses'; end if;
  delete from public.pos_user_pins where user_id = p_user;
  delete from public.pos_pin_attempts where user_id = p_user;
end $$;
revoke execute on function public.reset_user_pin(uuid) from public, anon;
grant execute on function public.reset_user_pin(uuid) to authenticated;

-- Kunci skrin: semak PIN sendiri.
create function public.verify_pos_pin(p_pin text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); p public.pos_user_pins; r jsonb;
begin
  if uid is null or public.current_business_id() is null then raise exception 'Perlu log masuk'; end if;
  select * into p from public.pos_user_pins where user_id = uid;
  if not found then return jsonb_build_object('ok', false, 'no_pin', true); end if;
  r := public.pos_pin_try(uid, p_pin, array[p.pin_hash]);
  if (r ->> 'ok')::boolean then
    return r || jsonb_build_object('offline_salt', p.offline_salt, 'offline_hash', p.offline_hash, 'version', p.version);
  end if;
  return r;
end $$;
revoke execute on function public.verify_pos_pin(text) from public, anon;
grant execute on function public.verify_pos_pin(text) to authenticated;

-- PIN manager: PIN seorang owner/admin/manager yang layak. Berjaya = direkod, pulang siapa yang meluluskan.
create function public.verify_manager_pin(p_pin text, p_action text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); b uuid := public.current_business_id(); me public.staff_profiles;
  hashes text[]; r jsonb; ap uuid; email_ text;
begin
  if uid is null or b is null then raise exception 'Perlu log masuk'; end if;
  select * into me from public.staff_profiles where user_id = uid;
  select array_agg(p.pin_hash order by p.user_id) into hashes
    from public.pos_user_pins p join public.staff_profiles s on s.user_id = p.user_id
   where s.business_id = b and p.business_id = b and s.role in ('owner', 'admin', 'manager')
     and (s.role = 'owner' or s.outlet_id = me.outlet_id);
  if hashes is null then return jsonb_build_object('ok', false, 'no_approver', true); end if;   -- tiada manager yang ada PIN
  r := public.pos_pin_try(uid, p_pin, hashes);
  if not (r ->> 'ok')::boolean then return r; end if;
  -- cari siapa yang padan (pos_pin_try hanya sahkan ada yang padan)
  select p.user_id, u.email::text into ap, email_
    from public.pos_user_pins p join public.staff_profiles s on s.user_id = p.user_id join auth.users u on u.id = p.user_id
   where s.business_id = b and p.business_id = b and s.role in ('owner', 'admin', 'manager') and (s.role = 'owner' or s.outlet_id = me.outlet_id)
     and p.pin_hash = extensions.crypt(p_pin, p.pin_hash)
   order by p.user_id limit 1;
  insert into public.pos_pin_log (business_id, requester, approver, action) values (b, uid, ap, left(p_action, 80));
  return jsonb_build_object('ok', true, 'approver', email_);
end $$;
revoke execute on function public.verify_manager_pin(text, text) from public, anon;
grant execute on function public.verify_manager_pin(text, text) to authenticated;

commit;
