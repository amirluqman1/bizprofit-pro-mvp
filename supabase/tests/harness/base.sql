-- Harness DB ujian tempatan: stub Supabase (auth, storage, extensions) + jadual asas MVP SEBELUM Fasa 0 (tiada dalam repo). Struktur sahaja, tiada data. Lihat run.sh.
create schema if not exists extensions; create extension if not exists pgcrypto schema extensions;
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
end $$;
grant usage on schema public to anon, authenticated;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, aud text, role text, raw_user_meta_data jsonb default '{}', created_at timestamptz default now(), last_sign_in_at timestamptz, email_confirmed_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$ select nullif(coalesce(current_setting('request.jwt.claims', true), '{}')::jsonb ->> 'sub', '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select coalesce(current_setting('request.jwt.claims', true), '{}')::jsonb ->> 'role' $$;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(current_setting('request.jwt.claims', true), '{}')::jsonb $$;
grant usage on schema auth to anon, authenticated;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid, owner_id text, created_at timestamptz default now(), metadata jsonb);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;
grant usage on schema storage to anon, authenticated;
grant all on storage.objects to authenticated;

create table public.outlets (id uuid primary key default gen_random_uuid(), name text not null, created_at timestamptz not null default now(), constraint outlets_name_key unique (name));
create table public.staff_profiles (user_id uuid primary key, outlet_id uuid not null references public.outlets(id), role text not null default 'staff', created_at timestamptz not null default now(), constraint staff_profiles_role_check check (role in ('staff','manager','owner')));
create table public.categories (key text primary key, name text not null, type text not null, counts_in_profit boolean not null, created_at timestamptz not null default now(), constraint categories_name_key unique (name), constraint categories_name_type_key unique (name, type));
create table public.payment_methods (name text primary key);
create table public.transactions (id bigint generated always as identity primary key, created_at timestamptz not null default now(), transaction_date date not null, type text not null, category text not null, amount numeric not null,
  description text, payment_method text not null, reference_no text, created_by uuid not null default auth.uid(), outlet_id uuid not null,
  constraint transactions_category_type_fk foreign key (category, type) references public.categories (name, type),
  constraint transactions_payment_method_fk foreign key (payment_method) references public.payment_methods (name),
  constraint transactions_outlet_fk foreign key (outlet_id) references public.outlets (id));
create table public.inventory_items (id uuid primary key default gen_random_uuid(), outlet_id uuid not null references public.outlets(id), name text not null, unit text not null default 'pcs', current_qty numeric not null default 0, min_qty numeric not null default 0, target_qty numeric not null default 0, updated_at timestamptz not null default now());
create table public.inventory_stock_logs (id uuid primary key default gen_random_uuid(), inventory_item_id uuid not null references public.inventory_items(id), outlet_id uuid not null references public.outlets(id), previous_qty numeric not null, new_qty numeric not null, change_qty numeric, change_type text not null, note text, changed_by uuid not null, created_at timestamptz not null default now());
create function public.inv_stub() returns trigger language plpgsql as $$ begin return new; end $$;
create trigger trg_inventory_validate_v1 before insert or update on public.inventory_items for each row execute function public.inv_stub();
create trigger trg_inventory_audit_v1 after insert or update on public.inventory_items for each row execute function public.inv_stub();
create function public.is_owner() returns boolean language sql stable as $$ select exists (select 1 from public.staff_profiles where user_id = auth.uid() and role = 'owner') $$;
alter table public.outlets enable row level security; alter table public.staff_profiles enable row level security; alter table public.transactions enable row level security;
alter table public.inventory_items enable row level security; alter table public.inventory_stock_logs enable row level security; alter table public.categories enable row level security; alter table public.payment_methods enable row level security;
grant select, insert, update, delete on all tables in schema public to authenticated;
create policy "baca transaksi outlet sendiri" on public.transactions for select to authenticated using (true);
create policy inventory_read_access on public.inventory_items for select to authenticated using (true);
create policy inventory_logs_read_access on public.inventory_stock_logs for select to authenticated using (true);
