-- LOCAL STUB, NOT SUPABASE. Minimal roles, auth, storage and catalog objects so the repository's
-- executive migrations can run on a disposable Postgres. Passing here does not prove hosted
-- Auth, Storage, PostgREST, pg_cron or the live schema. Never run against a real project.
do $$ begin
 if exists(select 1 from pg_namespace where nspname in ('auth','storage')) then raise exception 'Refusing to stub a database that already has auth/storage schemas'; end if;
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
 if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema auth; create schema storage;
grant usage on schema public,auth,storage to anon,authenticated,service_role;
-- Hosted projects grant broadly by default; migrations must revoke explicitly.
alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
alter default privileges in schema public grant all on sequences to anon,authenticated,service_role;
alter default privileges in schema public grant execute on functions to anon,authenticated,service_role;
create function auth.uid() returns uuid language sql stable as $$
 select coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid $$;
create table storage.buckets(id text primary key,name text not null unique,public boolean default false,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text,
 created_at timestamptz default now(),updated_at timestamptz default now(),last_accessed_at timestamptz default now(),metadata jsonb,version text default gen_random_uuid()::text,unique(bucket_id,name));
alter table storage.buckets enable row level security; alter table storage.objects enable row level security;
grant all on storage.buckets,storage.objects to anon,authenticated,service_role;
create table public.shop_admins(user_id uuid primary key);
alter table public.shop_admins enable row level security;
create policy stub_admin_self on public.shop_admins for select to authenticated using(user_id=auth.uid());
create table public.shopping_offers(id uuid primary key default gen_random_uuid(),name text not null,category text not null,url text not null,image text,code text,
 description text,featured boolean not null default false,status text not null default 'draft',expires date,created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),brand_logo text,promo_genre text,publish_at timestamptz,unpublish_at timestamptz);
alter table public.shopping_offers enable row level security;
create policy stub_offer_public on public.shopping_offers for select to anon,authenticated using(status='published');
create policy stub_offer_admin on public.shopping_offers for all to authenticated
 using(exists(select 1 from public.shop_admins a where a.user_id=auth.uid())) with check(exists(select 1 from public.shop_admins a where a.user_id=auth.uid()));
insert into public.shop_admins values('00000000-0000-4000-8000-00000000ad01');
insert into public.shopping_offers(name,category,url,image,status,created_at,updated_at) values('Stub existing product','fashion','https://example.com/stub','https://example.com/stub.png','published','2026-01-01','2026-01-01');
