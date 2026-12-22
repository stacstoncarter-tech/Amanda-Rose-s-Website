begin;
create schema qa;
create function qa.denied(cmd text,pattern text) returns void language plpgsql as $$
begin
 begin execute cmd; exception when others then
  if sqlerrm !~* pattern then raise exception 'Wrong error for %: %',cmd,sqlerrm; end if; return; end;
 raise exception 'Expected refusal: %',cmd;
end $$;
create function qa.reserve(h text,n bigint default 100,t text default 'image/heic') returns text language sql as
$$select format('select public.rose_private_image_reserve(%L,%s,%L,%L,%L,%L,null)',h,n,t,E'IMG\n1.HEIC','00000000-0000-0000-0000-0000000000b1','file')$$;
grant usage on schema qa to anon,authenticated;grant execute on all functions in schema qa to anon,authenticated;

set local role anon;
select qa.denied(qa.reserve(repeat('a',64)),'permission denied');
select qa.denied('select * from public.rose_private_images','permission denied');
select qa.denied('select public.rose_private_image_usage()','permission denied');
select qa.denied($$insert into storage.objects values('rose-private-originals','x','{}')$$,'row-level security');

set local role authenticated;set local request.jwt.sub='00000000-0000-0000-0000-00000000000f';
select qa.denied(qa.reserve(repeat('a',64)),'Administrator');
select qa.denied('select public.rose_private_image_usage()','Administrator');
select qa.denied($$select public.rose_private_image_lookup(array['a'])$$,'Administrator');
select qa.denied($$select public.rose_private_image_complete('a')$$,'Administrator');
select qa.denied($$select public.rose_private_image_review(gen_random_uuid(),'accepted','long enough note')$$,'Administrator');

set local request.jwt.sub='00000000-0000-0000-0000-00000000000a';
do $$
declare h text:=repeat('a',64); p text:='originals/aa/'||repeat('a',64)||'.heic'; a jsonb; b jsonb; n int;
begin
 perform qa.denied(format('insert into storage.objects values(%L,%L,%L)','rose-private-originals',p,'{}'),'row-level security');
 execute qa.reserve(h) into a; execute qa.reserve(h) into b;
 if a<>b or a->>'status'<>'uploading' or a->>'object_path'<>p then raise exception 'Reservation not idempotent: % %',a,b; end if;
 if (select original_name from public.rose_private_images)<>'IMG1.HEIC' then raise exception 'Name not cleaned'; end if;
 perform qa.denied(qa.reserve(h,101),'different file');
 perform qa.denied(qa.reserve('nothex'),'check constraint');
 perform qa.denied(qa.reserve(repeat('b',64),100,'image/svg+xml'),'check constraint');
 perform qa.denied(qa.reserve(repeat('b',64),52428801),'check constraint');
 perform qa.denied(format('select public.rose_private_image_complete(%L)',h),'upload not found');
 perform qa.denied($q$insert into storage.objects values('rose-private-originals','originals/aa/other.heic','{}')$q$,'row-level security');
 insert into storage.objects values('rose-private-originals',p,'{"size":99,"mimetype":"image/heic"}');
 perform qa.denied(format('select public.rose_private_image_complete(%L)',h),'does not match');
 delete from storage.objects where name=p; get diagnostics n=row_count; if n<>1 then raise exception 'Unfinished object not removable'; end if;
 insert into storage.objects values('rose-private-originals',p,'{"size":100,"mimetype":"image/heic"}');
 a:=public.rose_private_image_complete(h); b:=public.rose_private_image_complete(h);
 if a<>b or a->>'status'<>'pending' then raise exception 'Completion not idempotent'; end if;
 delete from storage.objects where name=p; get diagnostics n=row_count; if n<>0 then raise exception 'Completed original was deletable'; end if;
 update storage.objects set metadata='{}' where name=p; get diagnostics n=row_count; if n<>0 then raise exception 'Original was mutable'; end if;
 if (select status from public.rose_private_image_lookup(array[h]))<>'pending' then raise exception 'Lookup failed'; end if;
 perform qa.denied('update public.rose_private_images set status=''accepted''','permission denied');
 perform qa.denied('select * from public.rose_private_image_settings','permission denied');
 perform qa.denied(format('select public.rose_private_image_review(%L,''accepted'',''short'')',a->>'id'),'Document');
 perform public.rose_private_image_review((a->>'id')::uuid,'accepted','Synthetic review note');
 perform qa.denied(format('select public.rose_private_image_review(%L,''rejected'',''Synthetic second review'')',a->>'id'),'Only a pending');
end $$;
set local request.jwt.sub='00000000-0000-0000-0000-00000000000f';
do $$ begin if exists(select 1 from public.rose_private_images) or exists(select 1 from storage.objects) then raise exception 'Non-admin can read originals'; end if; end $$;

reset role;
update public.rose_private_image_settings set max_total_bytes=199;
set local role authenticated;set local request.jwt.sub='00000000-0000-0000-0000-00000000000a';
select qa.denied(qa.reserve(repeat('c',64)),'limit reached');
reset role;update public.rose_private_image_settings set enabled=false,max_total_bytes=10000;
set local role authenticated;
select qa.denied(qa.reserve(repeat('c',64)),'disabled');
reset role;delete from public.rose_private_image_settings;
set local role authenticated;
select qa.denied(qa.reserve(repeat('c',64)),'disabled');
reset role;insert into public.rose_private_image_settings default values;
-- An abandoned reservation without bytes is released after a day; one with bytes is kept.
insert into public.rose_private_images(sha256,byte_size,media_type,original_name,source,batch_id,created_by,updated_at)
 select repeat(x,64),5,'image/png','old','file',gen_random_uuid(),gen_random_uuid(),now()-interval '2 days' from unnest(array['d','e']) x;
insert into storage.objects values('rose-private-originals','originals/ee/'||repeat('e',64)||'.png','{}');
set local role authenticated;
do $$ begin execute qa.reserve(repeat('c',64));
 if (select string_agg(left(sha256,1),'' order by sha256) from public.rose_private_images)<>'ace' then raise exception 'Abandoned reservation cleanup failed'; end if; end $$;
reset role;
do $$ begin if (select public from storage.buckets where id='rose-private-originals') then raise exception 'Bucket is public'; end if; end $$;
rollback;
