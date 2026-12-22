-- Minimal stand-in for the Supabase objects this migration uses. Not a full Supabase emulation.
do $$ declare r text; begin foreach r in array array['anon','authenticated','service_role'] loop
 if not exists(select 1 from pg_roles where rolname=r) then execute 'create role '||r; end if; end loop; end $$;
create schema auth;create schema storage;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.sub',true),'')::uuid$$;
grant usage on schema auth,storage to anon,authenticated,service_role;
create table public.shop_admins(user_id uuid primary key);alter table public.shop_admins enable row level security;
grant select on public.shop_admins to authenticated;
create policy own on public.shop_admins for select to authenticated using(user_id=auth.uid());
insert into public.shop_admins values('00000000-0000-0000-0000-00000000000a');
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(bucket_id text references storage.buckets(id),name text,metadata jsonb,primary key(bucket_id,name));
alter table storage.objects enable row level security;
grant select,insert,update,delete on storage.objects to anon,authenticated;
alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
alter default privileges in schema public grant execute on functions to anon,authenticated,service_role;
-- Mirrors the delete guard in current Supabase Storage. The Storage API sets the flag; SQL callers do not.
create function storage.protect_delete() returns trigger language plpgsql as $$
begin
 if coalesce(current_setting('storage.allow_delete_query',true),'false')<>'true' then
  raise exception 'Direct deletion from storage tables is not allowed. Use the Storage API instead.' using errcode='42501';
 end if;
 return null;
end $$;
create trigger protect_buckets_delete before delete on storage.buckets for each statement execute function storage.protect_delete();
create trigger protect_objects_delete before delete on storage.objects for each statement execute function storage.protect_delete();
