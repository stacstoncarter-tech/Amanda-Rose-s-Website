begin;
-- Object deletes here stand for Storage API calls.
set local storage.allow_delete_query='true';
update public.rose_private_image_settings set store='website';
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
 perform qa.denied(format('insert into storage.objects values(%L,%L,%L)','rose-private-originals',p,'{"size":52428800,"mimetype":"image/heic"}'),'row-level security');
 insert into storage.objects values('rose-private-originals',p,'{"size":100,"mimetype":"image/png"}');
 perform qa.denied(format('select public.rose_private_image_complete(%L)',h),'does not match');
 delete from storage.objects where name=p; get diagnostics n=row_count; if n<>1 then raise exception 'Unfinished object not removable'; end if;
 insert into storage.objects values('rose-private-originals',p,'{"size":100,"mimetype":"image/heic"}');
 a:=public.rose_private_image_complete(h); b:=public.rose_private_image_complete(h);
 if a<>b or a->>'status'<>'pending' then raise exception 'Completion not idempotent'; end if;
 delete from storage.objects where name=p; get diagnostics n=row_count; if n<>0 then raise exception 'Completed original was deletable'; end if;
 update storage.objects set metadata='{}' where name=p; get diagnostics n=row_count; if n<>0 then raise exception 'Original was mutable'; end if;
 perform qa.denied(format('select public.rose_private_image_release(%L)',h),'cannot be released');
 perform qa.denied('select public.rose_private_image_used()','permission denied');
 if (select status||stored from public.rose_private_image_lookup(array[h]))<>'pendingtrue' then raise exception 'Lookup failed'; end if;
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
reset role;insert into public.rose_private_image_settings(store) values('website');
-- An abandoned reservation without bytes is released after a day; one with bytes is kept.
insert into public.rose_private_images(sha256,byte_size,stored_bytes,store,media_type,original_name,source,batch_id,created_by,updated_at)
 select repeat(x,64),5,5,'website','image/png','old','file',gen_random_uuid(),gen_random_uuid(),now()-interval '2 days' from unnest(array['d','e']) x;
insert into storage.objects values('rose-private-originals','originals/ee/'||repeat('e',64)||'.png','{}');
set local role authenticated;
do $$ begin execute qa.reserve(repeat('c',64));
 if (select string_agg(left(sha256,1),'' order by sha256) from public.rose_private_images)<>'ace' then raise exception 'Abandoned reservation cleanup failed'; end if; end $$;
-- Resuming a day-old reservation keeps it when the next new file triggers cleanup.
reset role;update public.rose_private_images set updated_at=now()-interval '2 days' where sha256=repeat('c',64);
set local role authenticated;
do $$ declare h text:=repeat('c',64); a jsonb; begin
 execute qa.reserve(h);execute qa.reserve(repeat('7',64));
 insert into storage.objects values('rose-private-originals','originals/cc/'||h||'.heic','{"size":100,"mimetype":"image/heic"}');
 -- Wrong details: refused, released through the two-step path, then accepted.
 perform qa.denied(qa.reserve(h,5,'image/png'),'different file');
 a:=public.rose_private_image_release(h);
 if a->>'status'<>'uploading' then raise exception 'Release must ask for the object to be removed first'; end if;
 delete from storage.objects where name=a->>'object_path';
 if public.rose_private_image_release(h)->>'status'<>'released' then raise exception 'Release failed'; end if;
 execute qa.reserve(h,5,'image/png');
end $$;
-- An abandoned wrong reservation clears itself.
reset role;update public.rose_private_images set updated_at=now()-interval '2 days' where sha256=repeat('c',64);
set local role authenticated;
do $$ declare h text:=repeat('c',64); p text:='originals/cc/'||repeat('c',64)||'.heic'; a jsonb; begin
 execute qa.reserve(h);
 insert into storage.objects values('rose-private-originals',p,'{"size":100,"mimetype":"image/heic"}');
 perform public.rose_private_image_complete(h);
end $$;
-- A completed row whose object vanished is reported, and can be uploaded again.
reset role;delete from storage.objects where name like 'originals/cc/%';set local role authenticated;
do $$ declare a jsonb; begin
 if (select stored from public.rose_private_image_lookup(array[repeat('c',64)])) then raise exception 'Missing object reported as stored'; end if;
 execute qa.reserve(repeat('c',64)) into a;if a->>'status'<>'uploading' then raise exception 'Missing object cannot be replaced'; end if;
 perform public.rose_private_image_reserve(repeat('8',64),1,'image/png',E'\x01\x02\u202E',gen_random_uuid(),'file',null);
 if (select original_name from public.rose_private_images where sha256=repeat('8',64))<>'unnamed' then raise exception 'Control-only name'; end if;
end $$;
-- The cap counts stored bytes even where the size policy is not applied, and objects without a row.
reset role;
update storage.objects set metadata='{"size":52428800}' where name like 'originals/ee/%';
insert into storage.objects values('rose-private-originals','stray','{"size":3000}');
do $$ begin
 if public.rose_private_image_used()<>(select sum(byte_size) from public.rose_private_images)-5+52428800+3000 then raise exception 'Cap ignores stored bytes: %',public.rose_private_image_used(); end if;
end $$;
update public.rose_private_image_settings set max_total_bytes=52430000;
set local role authenticated;
select qa.denied(qa.reserve(repeat('9',64),1),'limit reached');
-- Files without a record: visible, deletable by an administrator, nobody else. 'stray' and originals/ee are not checksum-owned here.
reset role;
insert into storage.objects values('rose-private-originals','originals/f0/f0'||repeat('1',62)||'.png','{"size":10}');
update public.rose_private_images set created_by='00000000-0000-0000-0000-00000000000b',updated_at=now() where sha256=repeat('e',64);
set local role authenticated;set local request.jwt.sub='00000000-0000-0000-0000-00000000000f';
do $$ declare n int; begin delete from storage.objects;get diagnostics n=row_count;if n<>0 then raise exception 'Non-admin deleted files'; end if; end $$;
select qa.denied('select * from public.rose_private_image_leftovers()','Administrator');
set local request.jwt.sub='00000000-0000-0000-0000-00000000000a';
do $$ declare u jsonb:=public.rose_private_image_usage(); f0 text:='f0'||repeat('1',62); r jsonb; n int; begin
 if (u->>'leftover_files')::int<>2 or (u->>'leftover_bytes')::int<>3010 then raise exception 'Leftovers miscounted: %',u; end if;
 if (select string_agg(object_path,',') from public.rose_private_image_leftovers())<>'originals/f0/'||f0||'.png' then raise exception 'Wrong leftover list'; end if;
 r:=public.rose_private_image_release(f0);if r->>'status'<>'leftover' or r->>'object_path'<>'originals/f0/'||f0||'.png' then raise exception 'Release hid a leftover: %',r; end if;
 if public.rose_private_image_release(repeat('0',64))->>'status'<>'none' then raise exception 'Release claimed something that did not exist'; end if;
 -- Another administrator's active upload is protected until it has been idle for an hour.
 perform qa.denied(format('select public.rose_private_image_release(%L)',repeat('e',64)),'Another administrator');
 delete from storage.objects where bucket_id='rose-private-originals';get diagnostics n=row_count;
 if n<>2 then raise exception 'Expected only the two leftovers to be deleted, got %',n; end if;
end $$;
reset role;update public.rose_private_images set updated_at=now()-interval '61 minutes' where sha256=repeat('e',64);set local role authenticated;
do $$ declare n int; begin
 if public.rose_private_image_release(repeat('e',64))->>'status'<>'uploading' then raise exception 'Idle upload not taken over'; end if;
 delete from storage.objects where name like 'originals/ee/%';get diagnostics n=row_count;if n<>1 then raise exception 'Idle upload not deletable after takeover'; end if;
 if public.rose_private_image_release(repeat('e',64))->>'status'<>'released' then raise exception 'Idle upload not released'; end if;
end $$;
reset role;
do $$ begin
 if has_table_privilege('service_role','public.rose_private_images','select') or exists(select 1 from pg_proc p where p.proname like 'rose\_private\_image\_%' and has_function_privilege('service_role',p.oid,'execute')) then
  raise exception 'service_role was granted access without a consumer'; end if;
end $$;
-- Previews only: the original's details are recorded and only the small preview is stored and counted.
delete from storage.objects;delete from public.rose_private_images;
update public.rose_private_image_settings set store='external',max_total_bytes=1000,enabled=true;
set local role authenticated;
do $$ declare h text:=repeat('a',64); j jsonb; n int;
 r text:='select public.rose_private_image_reserve(%L,40000000,''image/heic'',''a.heic'',''00000000-0000-0000-0000-0000000000b1'',''zip'',null,%L,%s)'; begin
 perform qa.denied(qa.reserve(h),'storage choice changed');
 perform qa.denied(format(r,h,'website',600),'storage choice changed');
 perform qa.denied(format(r,h,'external','null'),'preview size');
 perform qa.denied(format(r,h,'external',1048577),'check constraint|limit reached');
 execute format(r,h,'external',600) into j;
 if j->>'object_path'<>'previews/aa/'||h||'.jpg' then raise exception 'Preview path: %',j; end if;
 insert into storage.objects values('rose-private-originals',j->>'object_path','{"size":600,"mimetype":"image/heic"}');
 perform qa.denied(format('select public.rose_private_image_complete(%L)',h),'does not match');
 delete from storage.objects where name=j->>'object_path';
 -- A second try with a preview of another size replaces the first reservation, within the cap.
 perform qa.denied(format(r,h,'external',1001),'limit reached');
 execute format(r,h,'external',700) into j;
 insert into storage.objects values('rose-private-originals',j->>'object_path','{"size":700,"mimetype":"image/jpeg"}');
 if public.rose_private_image_complete(h)->>'status'<>'pending' then raise exception 'Preview not completed'; end if;
 j:=public.rose_private_image_usage();
 if (j->>'used_bytes')::int<>700 or j->>'store'<>'external' then raise exception 'Original counted against storage: %',j; end if;
 if (select byte_size from public.rose_private_images)<>40000000 then raise exception 'Original size lost'; end if;
 delete from storage.objects;get diagnostics n=row_count;if n<>0 then raise exception 'Saved preview was deletable'; end if;
 perform qa.denied(format(r,repeat('b',64),'external',301),'limit reached');
end $$;
-- An unfinished original left from before the choice changed is finished as a preview; its file becomes a leftover.
reset role;update public.rose_private_image_settings set store='website';set local role authenticated;
do $$ begin execute qa.reserve(repeat('c',64)); insert into storage.objects values('rose-private-originals','originals/cc/'||repeat('c',64)||'.heic','{"size":100,"mimetype":"image/heic"}'); end $$;
reset role;update public.rose_private_image_settings set store='external';set local role authenticated;
do $$ declare j jsonb; begin
 j:=public.rose_private_image_reserve(repeat('c',64),100,'image/heic','c','00000000-0000-0000-0000-0000000000b2','file',null,'external',50);
 if j->>'object_path' not like 'previews/cc/%' or (select batch_id from public.rose_private_images where sha256=repeat('c',64))<>'00000000-0000-0000-0000-0000000000b2' then raise exception 'Unfinished upload did not move'; end if;
 if (select count(*) from public.rose_private_image_leftovers())<>1 then raise exception 'Old original not listed as leftover'; end if;
end $$;

-- Links are refused in notes and batch names and removed from file names.
do $$ declare l text; begin
 foreach l in array array['https://example.com/x','see www.icloud.com/sharedalbum/#B0','share.icloud.com/photos/0ab','photos.app.goo.gl/abc','drive.google.com/drive/folders/x','www.dropbox.com/s/x','ICLOUD.COM/photos/#1'] loop
  perform qa.denied(format('select public.rose_private_image_reserve(%L,1,''image/png'',''a'',gen_random_uuid(),''file'',%L,''external'',1)',repeat('d',64),l),'Remove the link');
  perform qa.denied(format('select public.rose_private_image_batch(gen_random_uuid(),%L,1,''[]'',''[]'')',l),'Remove the link');
 end loop;
 perform public.rose_private_image_reserve(repeat('d',64),1,'image/png','https:icloud.com/photos/1',gen_random_uuid(),'file','From iCloud, sent by a@icloud.com. Event/party','external',1);
 if (select original_name from public.rose_private_images where sha256=repeat('d',64))<>'unnamed' then raise exception 'Link kept in a file name'; end if;
end $$;

-- No picture kept: only details, nothing counted, no path, and leftovers of an earlier attempt must go first.
do $$ declare h text:=repeat('9',64); j jsonb; n int; r text:='select public.rose_private_image_reserve(%L,5000,''image/heic'',''n.heic'',''00000000-0000-0000-0000-0000000000b7'',''zip'',null,%L,%s)'; used int:=(public.rose_private_image_usage()->>'used_bytes')::int; begin
 execute format(r,h,'external',60) into j; insert into storage.objects values('rose-private-originals',j->>'object_path','{"size":60,"mimetype":"image/jpeg"}');
 execute format(r,h,'none','null') into j;
 if j->>'object_path' is not null or j->'remove'<>jsonb_build_array('previews/99/'||h||'.jpg') then raise exception 'Leftover preview not named: %',j; end if;
 perform qa.denied(format('select public.rose_private_image_complete(%L)',h),'still stored');
 delete from storage.objects where name=j->'remove'->>0; get diagnostics n=row_count; if n<>1 then raise exception 'Leftover preview not deletable'; end if;
 perform qa.denied(format('insert into storage.objects values(''rose-private-originals'',%L,''{"size":0}'')',j->'remove'->>0),'row-level');
 if public.rose_private_image_complete(h)->>'status'<>'pending' then raise exception 'Not completed without a picture'; end if;
 if (public.rose_private_image_usage()->>'used_bytes')::int<>used then raise exception 'Counted storage for no picture'; end if;
 if (select l.status||l.stored from public.rose_private_image_lookup(array[h]) l)<>'pendingtrue' then raise exception 'Duplicate not recognised without a picture'; end if;
 perform qa.denied(format('select public.rose_private_image_release(%L)',h),'cannot be released');
 perform qa.denied('select * from public.rose_private_image_deletions','permission denied');
end $$;

-- Batch accounting.
do $$ declare b uuid:='00000000-0000-0000-0000-0000000000b9'; r public.rose_private_image_batches; begin
 perform public.rose_private_image_batch(b,'Synthetic batch',4,jsonb_build_array(jsonb_build_object('sha256',repeat('a',64),'name','again.heic')),'[{"name":"clip.mov","reason":"Video"},{"name":"https://x.example/a.mov","reason":"Video"}]');
 perform public.rose_private_image_batch(b,null,5,'[]','[]');
 select * into r from public.rose_private_image_batches where id=b;
 if r.label<>'Synthetic batch' or r.found<>5 or r.duplicates<>'[]' then raise exception 'Batch not updated: %',r; end if;
 perform public.rose_private_image_batch(b,null,5,'[]','[{"name":"https://x.example/a.mov","reason":"Video"}]');
 if (select aside->0->>'name' from public.rose_private_image_batches where id=b)<>'unnamed' then raise exception 'Link kept in a video name'; end if;
 perform qa.denied('select public.rose_private_image_batch(gen_random_uuid(),null,1,''{}'',''[]'')','Invalid batch');
 perform qa.denied('select public.rose_private_image_batch(gen_random_uuid(),null,1,''[1]'',''[]'')','Invalid batch');
 perform qa.denied('update public.rose_private_image_batches set found=0','permission denied');
end $$;
set local request.jwt.sub='00000000-0000-0000-0000-00000000000f';
do $$ begin if exists(select 1 from public.rose_private_image_batches) then raise exception 'Non-admin can read batches'; end if; end $$;
select qa.denied('select public.rose_private_image_batch(gen_random_uuid(),null,1,''[]'',''[]'')','Administrator');
reset role;
do $$ begin if (select public from storage.buckets where id='rose-private-originals') then raise exception 'Bucket is public'; end if; end $$;
rollback;
