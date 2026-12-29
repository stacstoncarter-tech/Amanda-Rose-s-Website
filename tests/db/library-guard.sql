-- Synthetic campaigns and helpers for library-guard.sh. Metadata only; no picture, name or link is real.
\o /dev/null
\ir gate-fixture.sql
\ir release-fixture.sql
create table if not exists guard.c(name text primary key,campaign uuid,art uuid,ref uuid,fp text);
-- A private file of a chosen size; the size stands for the picture.
create or replace function guard.file(p_path text,p_size integer) returns text language sql as $$ insert into storage.objects(bucket_id,name,metadata) values('rose-executive-assets',p_path,jsonb_build_object('eTag','"'||md5(p_path)||'"','size',p_size,'mimetype','image/png')) returning name::text $$;
create or replace function guard.ref(p_size integer) returns uuid language sql as $$ select public.rose_exec_register_asset(guard.file('references/'||gen_random_uuid()||'.png',p_size),'likeness',null,null,'Synthetic likeness authorization') $$;
create or replace function guard.art(p_c uuid,p_ref uuid) returns uuid language plpgsql as $$ declare a uuid; begin
 a:=public.rose_exec_register_asset(guard.file('campaigns/'||p_c||'/'||gen_random_uuid()||'.png',68),'campaign_image',p_c,p_ref,'Synthetic artwork provenance'); perform public.rose_exec_set_image_type(a,'photo'); return a; end $$;
create or replace function guard.attach(p_c uuid,p_art uuid,p_text text default 'Synthetic visual inspection only') returns void language sql as $$ select public.rose_exec_attach_asset(p_c,p_art,p_text) $$;
create or replace function guard.make(p_name text,p_ref uuid,p_attach boolean) returns uuid language plpgsql as $$ declare p uuid; x uuid; a uuid; begin
 insert into public.shopping_offers(name,category,url,image,description,status) values(p_name,'fashion','https://example.com/'||gen_random_uuid(),'https://example.com/i.png','QA only','published') returning id into p;
 x:=public.rose_exec_enqueue(p); perform public.rose_exec_tick(); a:=guard.art(x,p_ref);
 if p_attach then perform guard.attach(x,a); end if;
 perform public.rose_exec_attach_affiliate(x,'https://go.shopmy.us/p/TEST-FIXTURE','Synthetic attribution; never a live link');
 insert into guard.c(name,campaign,art,ref) values(p_name,x,a,p_ref); return x; end $$;
create or replace function pg_temp.shown_(p_c uuid) returns boolean language sql as $$ select public.rose_public_campaign(pg_temp.product(p_c)) is not null $$;
\o
