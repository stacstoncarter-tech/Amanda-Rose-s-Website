-- LOCAL ONLY. Ownership and login roles for release.sh, applied after supabase-stub.sql.
do $$ begin
 if not exists(select 1 from pg_roles where rolname='rose_test_owner') then create role rose_test_owner nologin nosuperuser bypassrls; end if;
 if not exists(select 1 from pg_roles where rolname='rose_test_storage') then create role rose_test_storage nologin nosuperuser; end if;
 -- PostgREST signs in as this role and then switches to anon, authenticated or service_role.
 if not exists(select 1 from pg_roles where rolname='authenticator') then create role authenticator nologin noinherit; end if;
end $$;
grant anon,authenticated,service_role to authenticator;
grant rose_test_storage to rose_test_owner;
alter table storage.buckets owner to rose_test_storage; alter table storage.objects owner to rose_test_storage;
grant usage,create on schema public to rose_test_owner; grant usage on schema auth,storage to rose_test_owner,rose_test_storage;
alter table public.shop_admins owner to rose_test_owner; alter table public.shopping_offers owner to rose_test_owner;
grant all on public.shop_admins,public.shopping_offers to anon,authenticated,service_role;
alter default privileges for role rose_test_owner in schema public grant all on tables to anon,authenticated,service_role;
alter default privileges for role rose_test_owner in schema public grant all on sequences to anon,authenticated,service_role;
alter default privileges for role rose_test_owner in schema public grant execute on functions to anon,authenticated,service_role;
insert into public.shop_admins values('00000000-0000-4000-8000-00000000ad02');
