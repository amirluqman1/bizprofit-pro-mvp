-- =====================================================================
-- Fasa 44: PIN POS (kunci skrin + PIN manager), satu PIN 4 digit setiap syarikat
-- =====================================================================
-- Apa berubah:
--   1. Jadual pos_pin_config (satu baris setiap syarikat): hash PIN, suis Kunci skrin, suis PIN manager,
--      minit idle sebelum skrin dikunci. TERTUTUP (RLS tanpa polisi): akses hanya melalui fungsi.
--   2. Jadual pos_pin_attempts (setiap pengguna): kiraan salah + masa kunci.
--   3. Fungsi:
--        get_pos_pin_config()   semua ahli syarikat: suis sahaja (tiada hash).
--        set_pos_pin_config()   OWNER sahaja: tetap/tukar PIN (4 digit) + suis + minit.
--        verify_pos_pin(p_pin)  semua ahli: semak PIN. 5 salah berturut = dikunci 5 minit (setiap pengguna).
-- Peraturan:
--   - PIN disimpan sebagai hash bcrypt (pgcrypto). Tidak pernah dihantar balik ke app.
--   - Pengesahan berjaya memulangkan salt + hash SHA-256 untuk semakan OFFLINE pada peranti itu sahaja
--     (staf yang tak tahu PIN tak pernah dapat hash). Cache offline hanya kemudahan, bukan sempadan keselamatan.
--   - PIN ialah kawalan di kaunter (UI POS), BUKAN sempadan keselamatan database: peranan + RLS kekal
--     sebagai penguatkuasa sebenar (cth. refund = owner/admin sahaja).
--   - Hidupkan suis tanpa PIN ditolak. Tukar PIN menaikkan `version` supaya cache offline lama dibuang.
-- Kes tepi: syarikat tanpa baris = semua suis mati (POS jalan macam biasa).
-- =====================================================================
begin;

create table public.pos_pin_config (
  business_id uuid primary key references public.businesses (id) on delete cascade,
  pin_hash text,                                   -- bcrypt; null = belum ada PIN
  offline_salt text,
  offline_hash text,                               -- sha256(salt || pin) hex, untuk semakan offline
  lock_enabled boolean not null default false,     -- kunci skrin
  manager_enabled boolean not null default false,  -- PIN manager untuk tindakan sensitif
  lock_minutes int not null default 5 check (lock_minutes in (1, 2, 5, 10, 15, 30)),
  version int not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint pos_pin_needs_pin check (pin_hash is not null or not (lock_enabled or manager_enabled))
);
alter table public.pos_pin_config enable row level security;
revoke all on public.pos_pin_config from public, anon, authenticated;

create table public.pos_pin_attempts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  fails int not null default 0,
  locked_until timestamptz
);
alter table public.pos_pin_attempts enable row level security;
revoke all on public.pos_pin_attempts from public, anon, authenticated;

-- Suis sahaja (selamat untuk semua ahli syarikat).
create function public.get_pos_pin_config()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare b uuid := public.current_business_id(); c public.pos_pin_config;
begin
  if b is null then raise exception 'Perlu log masuk'; end if;
  select * into c from public.pos_pin_config where business_id = b;
  if not found then
    return jsonb_build_object('has_pin', false, 'lock_enabled', false, 'manager_enabled', false, 'lock_minutes', 5, 'version', 0);
  end if;
  return jsonb_build_object('has_pin', c.pin_hash is not null, 'lock_enabled', c.lock_enabled,
    'manager_enabled', c.manager_enabled, 'lock_minutes', c.lock_minutes, 'version', c.version);
end $$;
revoke execute on function public.get_pos_pin_config() from public, anon;
grant execute on function public.get_pos_pin_config() to authenticated;

-- Owner sahaja. p_pin null = kekalkan PIN sedia ada. Pulangkan konfigurasi baharu (seperti get_pos_pin_config).
create function public.set_pos_pin_config(p_pin text, p_lock boolean, p_manager boolean, p_minutes int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); b uuid := public.current_business_id(); c public.pos_pin_config; salt text;
begin
  if uid is null or b is null then raise exception 'Perlu log masuk'; end if;
  if not public.is_owner() then raise exception 'Owner sahaja boleh tetapkan PIN'; end if;
  if p_pin is not null and p_pin !~ '^[0-9]{4}$' then raise exception 'PIN mesti 4 digit'; end if;
  if p_minutes not in (1, 2, 5, 10, 15, 30) then raise exception 'Minit tak sah'; end if;
  select * into c from public.pos_pin_config where business_id = b for update;
  if not found then
    if p_pin is null and (p_lock or p_manager) then raise exception 'Tetapkan PIN dahulu'; end if;
    insert into public.pos_pin_config (business_id) values (b);
    select * into c from public.pos_pin_config where business_id = b;
  end if;
  if p_pin is not null then
    salt := encode(extensions.gen_random_bytes(16), 'hex');
    update public.pos_pin_config set
      pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf')),
      offline_salt = salt,
      offline_hash = encode(extensions.digest(salt || p_pin, 'sha256'), 'hex'),
      version = version + 1
     where business_id = b;
    -- PIN baharu: kosongkan kiraan salah syarikat ini
    delete from public.pos_pin_attempts a using public.staff_profiles s where a.user_id = s.user_id and s.business_id = b;
  elsif c.pin_hash is null and (p_lock or p_manager) then
    raise exception 'Tetapkan PIN dahulu';
  end if;
  update public.pos_pin_config set lock_enabled = p_lock, manager_enabled = p_manager,
    lock_minutes = p_minutes, updated_at = now(), updated_by = uid where business_id = b;
  return public.get_pos_pin_config();
end $$;
revoke execute on function public.set_pos_pin_config(text, boolean, boolean, int) from public, anon;
grant execute on function public.set_pos_pin_config(text, boolean, boolean, int) to authenticated;

-- Semak PIN. Pulangkan {ok, locked_seconds, offline_salt?, offline_hash?, version?}.
create function public.verify_pos_pin(p_pin text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); b uuid := public.current_business_id(); c public.pos_pin_config; a public.pos_pin_attempts; secs int;
begin
  if uid is null or b is null then raise exception 'Perlu log masuk'; end if;
  perform pg_advisory_xact_lock(hashtext('pospin' || uid::text));
  select * into c from public.pos_pin_config where business_id = b;
  if not found or c.pin_hash is null then return jsonb_build_object('ok', false, 'no_pin', true); end if;
  select * into a from public.pos_pin_attempts where user_id = uid;
  if found and a.locked_until is not null and a.locked_until > now() then
    return jsonb_build_object('ok', false, 'locked_seconds', ceil(extract(epoch from a.locked_until - now()))::int);
  end if;
  if p_pin is not null and p_pin ~ '^[0-9]{4}$' and c.pin_hash = extensions.crypt(p_pin, c.pin_hash) then
    delete from public.pos_pin_attempts where user_id = uid;
    return jsonb_build_object('ok', true, 'offline_salt', c.offline_salt, 'offline_hash', c.offline_hash, 'version', c.version);
  end if;
  insert into public.pos_pin_attempts (user_id, fails) values (uid, 1)
    on conflict (user_id) do update set fails = case when public.pos_pin_attempts.locked_until is not null
        and public.pos_pin_attempts.locked_until <= now() then 1 else public.pos_pin_attempts.fails + 1 end
    returning * into a;
  if a.fails >= 5 then
    update public.pos_pin_attempts set fails = 0, locked_until = now() + interval '5 minutes' where user_id = uid;
    secs := 300;
    return jsonb_build_object('ok', false, 'locked_seconds', secs);
  end if;
  return jsonb_build_object('ok', false, 'left', 5 - a.fails);
end $$;
revoke execute on function public.verify_pos_pin(text) from public, anon;
grant execute on function public.verify_pos_pin(text) to authenticated;

commit;
