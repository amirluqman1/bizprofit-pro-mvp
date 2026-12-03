-- =====================================================================
-- BizProfit Pro · Fasa 40: Gantung akaun lebihan bila pakej turun
--
-- Masalah (pengguna, 3 Dis): beli Pro sekali, tambah 5 akaun, biar pakej tamat jadi Free, dan kelima-lima
-- akaun masih boleh guna selama-lamanya (Fasa 37 hanya sekat TAMBAH, bukan GUNA). Had pakej jadi tak bermakna.
-- Keputusan pengguna: akaun lebihan dikunci terus pada hari selepas pakej tamat; dibuka semula bila dah bayar.
--
-- Apa berubah:
--   * plan_of_grace(): sama seperti plan_of() tetapi pakej/percubaan dianggap tamat hanya SELEPAS habis hari
--     tamat (waktu Malaysia). Contoh: tamat 5 Dis pukul 3 petang: 5 Dis masih penuh, 6 Dis 00:00 akaun lebihan terkunci.
--   * Akaun AKTIF = ranking dalam syarikat <= had pakej (plan_limits(plan_of_grace).max_staff, null = semua aktif).
--     Susunan: owner dahulu, kemudian akaun yang owner tanda "kekal aktif", kemudian paling lama (created_at).
--   * account_active(): dipanggil device_gate() pada SETIAP permintaan Data API. Akaun digantung ditolak (HTTP 403,
--     kod account_suspended). Data/rekod akaun itu TIDAK dipadam.
--   * Buka semula: automatik. Status dikira dari pakej semasa, jadi bila pakej dikemas kini (bayar/naik taraf),
--     semua akaun aktif semula serta-merta. Tiada langkah manual.
--   * Owner boleh tukar siapa yang kekal aktif: set_account_kept(); lihat status: account_status() (owner sahaja).
--   * device_gate() disusun semula: semakan akaun digantung dahulu (sentiasa, tanpa kira mod kunci peranti), kemudian
--     semakan peranti hanya dalam mod 'enforce'.
--
-- Siapa boleh buat apa: account_keep ialah jadual tertutup (RLS hidup, tiada polisi, hak dicabut); hanya owner syarikat
-- itu boleh tanda kekal aktif akaun syarikatnya sahaja. Tiada polisi RLS lain berubah.
-- Kes tepi: owner lebih banyak daripada had (cth. 3 owner di Free): owner pun dihad ikut created_at.
--   Akaun tanpa profil syarikat: dilepaskan. Ralat dalaman: lepas (fail-open) seperti Fasa 39.
--   Syarikat Business (tanpa had) tak terjejas. Syarikat sedia ada (3 Dis) semua Business, jadi tiada siapa digantung.
--
-- PENTING: kuat kuasa HANYA selepas device_gate dipasang sebagai pra-permintaan (langkah pengaktifan Fasa 39:
--   alter role authenticator set pgrst.db_pre_request = 'public.device_gate'; notify pgrst, 'reload config';)
-- Migration ini sendiri tak mengubah tetapan itu.
-- =====================================================================
begin;

create table public.account_keep (
  user_id uuid primary key references auth.users (id) on delete cascade,
  kept_at timestamptz not null default now()
);
alter table public.account_keep enable row level security;
revoke all on public.account_keep from public, anon, authenticated;

-- Pakej untuk tujuan penggantungan: tamat hanya selepas habis hari tamat (waktu Malaysia).
create function public.plan_of_grace(p_business uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when b.plan <> 'free' and (b.plan_until is null
         or (date_trunc('day', b.plan_until at time zone 'Asia/Kuala_Lumpur') + interval '1 day') at time zone 'Asia/Kuala_Lumpur' > now()) then b.plan
    when b.trial_ends_at is not null
         and (date_trunc('day', b.trial_ends_at at time zone 'Asia/Kuala_Lumpur') + interval '1 day') at time zone 'Asia/Kuala_Lumpur' > now() then 'pro'
    else 'free' end
  from public.businesses b where b.id = p_business
$$;
revoke execute on function public.plan_of_grace(uuid) from public, anon, authenticated;

-- Ranking akaun dalam satu syarikat (1 = paling diutamakan).
create function public.account_rank(p_business uuid)
returns table (user_id uuid, rk int) language sql stable security definer set search_path = '' as $$
  select s.user_id,
         (row_number() over (order by (s.role = 'owner') desc, (k.user_id is not null) desc, s.created_at, s.user_id))::int
    from public.staff_profiles s left join public.account_keep k on k.user_id = s.user_id
   where s.business_id = p_business
$$;
revoke execute on function public.account_rank(uuid) from public, anon, authenticated;

create function public.account_active(p_user uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare biz uuid; lim int; n int; r int;
begin
  select business_id into biz from public.staff_profiles where user_id = p_user;
  if biz is null then return true; end if;
  select max_staff into lim from public.plan_limits(coalesce(public.plan_of_grace(biz), 'free'));
  if lim is null then return true; end if;
  select count(*) into n from public.staff_profiles where business_id = biz;
  if n <= lim then return true; end if;
  select a.rk into r from public.account_rank(biz) a where a.user_id = p_user;
  return coalesce(r, 1) <= lim;
end $$;
revoke execute on function public.account_active(uuid) from public, anon, authenticated;

-- Status semua akaun syarikat (owner sahaja). limited = pakej ada had akaun.
create function public.account_status()
returns table (user_id uuid, kept boolean, active boolean, limited boolean)
language sql stable security definer set search_path = '' as $$
  select s.user_id, (k.user_id is not null), public.account_active(s.user_id),
         (select max_staff is not null from public.plan_limits(coalesce(public.plan_of_grace(s.business_id), 'free')))
    from public.staff_profiles s left join public.account_keep k on k.user_id = s.user_id
   where s.business_id = public.current_business_id() and public.is_owner()
$$;
revoke execute on function public.account_status() from public, anon;
grant execute on function public.account_status() to authenticated;

-- Owner tanda/nyahtanda "kekal aktif" untuk akaun dalam syarikatnya.
create function public.set_account_kept(p_user uuid, p_kept boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'Hanya owner boleh tukar akaun yang kekal aktif'; end if;
  if not exists (select 1 from public.staff_profiles where user_id = p_user and business_id = public.current_business_id()) then
    raise exception 'Akaun tidak dijumpai';
  end if;
  if p_kept then insert into public.account_keep (user_id) values (p_user) on conflict do nothing;
  else delete from public.account_keep where user_id = p_user; end if;
end $$;
revoke execute on function public.set_account_kept(uuid, boolean) from public, anon;
grant execute on function public.set_account_kept(uuid, boolean) to authenticated;

-- Pintu pra-permintaan: akaun digantung (sentiasa), kemudian peranti (mod enforce sahaja).
create or replace function public.device_gate()
returns void language plpgsql security definer set search_path = '' as $$
declare c json; h json; sub_ text; dev text;
begin
  c := nullif(current_setting('request.jwt.claims', true), '')::json;
  if c is null or c ->> 'role' is distinct from 'authenticated' then return; end if;   -- anon, service_role: lepas
  sub_ := c ->> 'sub';
  if sub_ is null then return; end if;
  if not public.account_active(sub_::uuid) then
    raise sqlstate 'PGRST' using
      message = '{"code":"account_suspended","message":"Akaun digantung kerana pakej syarikat tidak lagi menampung akaun ini","details":"Bayar atau naik taraf pakej untuk membuka semula","hint":"Account suspended"}',
      detail = '{"status":403,"headers":{}}';
  end if;
  if (select mode from public.device_lock_config) <> 'enforce' then return; end if;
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

commit;
