-- Minimal stand-in for the Supabase objects this migration uses. Not a full Supabase emulation.
do $$ declare r text; begin foreach r in array array['anon','authenticated','service_role','rose_intake_owner'] loop
 if not exists(select 1 from pg_roles where rolname=r) then execute 'create role '||r; end if; end loop; end $$;
-- As on Supabase, and shared with the campaign tests when both run on one server.
alter role service_role bypassrls;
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
-- Supabase's published setup makes postgres a non-superuser with BYPASSRLS and full table rights in storage.
-- The migration's functions run as this equivalent, so a privilege they lack fails here too.
alter role rose_intake_owner nosuperuser bypassrls;
grant usage on schema auth,storage,public to rose_intake_owner;
grant all on all tables in schema storage,public to rose_intake_owner;
create function storage.own_like_supabase() returns void language plpgsql as $$
declare f record; begin
 grant create on schema public to rose_intake_owner;
 alter table public.rose_private_images owner to rose_intake_owner;alter table public.rose_private_image_settings owner to rose_intake_owner;alter table public.rose_private_image_batches owner to rose_intake_owner;alter table public.rose_private_image_deletions owner to rose_intake_owner;
 for f in select p.oid::regprocedure as sig from pg_proc p where p.proname like 'rose\_private\_image\_%' loop execute format('alter function %s owner to rose_intake_owner',f.sig); end loop;
end $$;
