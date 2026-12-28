-- Reference Librarian rules, on synthetic metadata. Everything rolls back. Run through tests/private-image-library.sh.
begin;
\o /dev/null
\ir db/gate-fixture.sql
\ir db/release-fixture.sql
\o
create function pg_temp.h(n integer) returns text language sql as $$ select encode(sha256(('synthetic '||n)::bytea),'hex') $$;
create function pg_temp.img(n integer) returns uuid language sql as $$ select id from public.rose_private_images where sha256=pg_temp.h(n) $$;
-- What the upload page does for one preview-only image.
create function pg_temp.add(n integer,p_batch uuid,p_type text default 'image/png',p_bytes bigint default 5000) returns uuid language plpgsql as $$ declare j jsonb; begin
 j:=public.rose_private_image_reserve(pg_temp.h(n),p_bytes,p_type,'SYNTHETIC '||n,p_batch,'zip',null,'external',500);
 insert into storage.objects(bucket_id,name,metadata) values('rose-private-originals',j->>'object_path','{"size":500,"mimetype":"image/jpeg"}');
 perform public.rose_private_image_complete(pg_temp.h(n)); return pg_temp.img(n); end $$;
create function pg_temp.copy(p_ext text,p_type text,p_bytes bigint) returns text language plpgsql as $$ declare p text:='references/'||gen_random_uuid()||'.'||p_ext; begin
 insert into storage.objects(bucket_id,name,metadata) values('rose-executive-assets',p,jsonb_build_object('eTag','"'||md5(p)||'"','size',p_bytes,'mimetype',p_type)); return p; end $$;
-- The page asks for the path before it sends the copy. Here the copy exists first and is then planned.
create function pg_temp.aim(p_path text,p_image uuid,p_kind text) returns void language sql security definer as $$ insert into public.rose_private_image_copies(path,image_id,kind) select p_path,p_image,p_kind where p_path is not null and p_kind is not null on conflict(path) do update set image_id=excluded.image_id,kind=excluded.kind $$;
create function pg_temp.promote(p_image uuid,p_kind text,p_path text) returns uuid language plpgsql as $$ begin perform pg_temp.aim(p_path,p_image,p_kind); return public.rose_private_image_promote(p_image,p_kind,p_path); end $$;
create function pg_temp.tag(p_id uuid,p_tags jsonb) returns integer language sql as $$ select public.rose_private_image_tag(array[p_id],p_tags) $$;
create function pg_temp.asset(p_ref uuid) returns uuid language sql as $$ select asset_id from public.rose_private_image_references where id=p_ref $$;
-- A published campaign whose artwork was made with the given likeness.
create function pg_temp.live_with(p_name text,p_likeness uuid) returns uuid language plpgsql as $$ declare p uuid; c uuid; f text; a uuid; begin
 insert into public.shopping_offers(name,category,url,image,description,status) values(p_name,'fashion','https://example.com/'||gen_random_uuid(),'https://example.com/i.png','QA only','published') returning id into p;
 c:=public.rose_exec_enqueue(p); perform public.rose_exec_tick(); f:='campaigns/'||c||'/'||gen_random_uuid()||'.png';
 insert into storage.objects(bucket_id,name,metadata) values('rose-executive-assets',f,jsonb_build_object('eTag','"'||md5(f)||'"','size',68,'mimetype','image/png'));
 a:=public.rose_exec_register_asset(f,'campaign_image',c,p_likeness,'Synthetic artwork provenance'); perform public.rose_exec_set_image_type(a,'layout');
 perform public.rose_exec_attach_asset(c,a,'Synthetic visual inspection only'); perform public.rose_exec_attach_affiliate(c,'https://go.shopmy.us/p/TEST-FIXTURE','Synthetic attribution; never a live link');
 perform pg_temp.review(c); return c; end $$;
create function pg_temp.shown(p_c uuid) returns boolean language sql as $$ select public.rose_public_campaign(pg_temp.product(p_c)) is not null $$;

set session authorization authenticator; set role anon;
do $$ begin
 perform pg_temp.must_fail('select public.rose_private_image_browse(''{}'',10,0)','%permission denied%');
 perform pg_temp.must_fail('select public.rose_private_image_overview()','%permission denied%');
 perform pg_temp.must_fail('select * from public.rose_private_image_references','%permission denied%');
 perform pg_temp.must_fail('select public.rose_private_image_delete(array[gen_random_uuid()],false)','%permission denied%');
end $$;
set role authenticated;
do $$ begin perform pg_temp.become('stranger');
 perform pg_temp.must_fail('select public.rose_private_image_browse(''{}'',10,0)','%Administrator%');
 perform pg_temp.must_fail('select public.rose_private_image_overview()','%Administrator%');
 perform pg_temp.must_fail('select public.rose_private_image_delete(array[gen_random_uuid()],false)','%Administrator%');
 perform pg_temp.must_fail('select public.rose_private_image_tag(array[gen_random_uuid()],''{"look":"x"}'')','%Administrator%');
 perform pg_temp.must_fail('select public.rose_private_image_promote(gen_random_uuid(),''likeness'',''x'')','%Administrator%');
 perform pg_temp.must_fail('select public.rose_private_image_reference_remove(gen_random_uuid(),''Synthetic reason'',null)','%Administrator%');
end $$;

do $$ declare b1 uuid:=gen_random_uuid(); b2 uuid:=gen_random_uuid(); j jsonb; i uuid; n integer; begin
 perform pg_temp.become('one');
 for n in 1..5 loop perform pg_temp.add(n,b1); end loop; perform pg_temp.add(6,b2,'image/heic',4000000);
 perform public.rose_private_image_batch(b1,'First',7,'[]','[{"name":"clip.mov","reason":"Video"}]');
 perform public.rose_private_image_batch(b2,'Second',3,jsonb_build_array(jsonb_build_object('sha256',pg_temp.h(1),'name','AGAIN.png'),jsonb_build_object('sha256',pg_temp.h(1),'name','AGAIN 2.png')),'[]');

 -- Tags, filters, batches and duplicates.
 perform public.rose_private_image_tag(array[pg_temp.img(1),pg_temp.img(2)],'{"look":"red dress","setting":"studio"}');
 perform pg_temp.tag(pg_temp.img(2),'{"look":""}');
 j:=public.rose_private_image_browse('{"setting":"studio"}',10,0); perform pg_temp.want(j->>'total'='2','Filter by tag');
 j:=public.rose_private_image_browse('{"look":"red dress"}',10,0); perform pg_temp.want(j->>'total'='1' and jsonb_array_length(j->'rows'->0->'duplicates')=2 and j->'rows'->0->'duplicates'->0->>'batch'='Second','Clearing a tag, or duplicates');
 perform pg_temp.want(public.rose_private_image_browse('{"duplicate":true}',10,0)->>'total'='1' and public.rose_private_image_browse('{"subject":"unmarked"}',10,0)->>'total'='6','Filters');
 j:=public.rose_private_image_browse(jsonb_build_object('batch',b1),2,4); perform pg_temp.want(j->>'total'='5' and jsonb_array_length(j->'rows')=1 and jsonb_array_length(j->'ids')=5,'Paging');
 j:=public.rose_private_image_overview();
 perform pg_temp.want((select x->>'saved'='5' and x->>'found'='7' and jsonb_array_length(x->'aside')=1 from jsonb_array_elements(j->'batches') x where x->>'label'='First'),'First batch counts: '||(j->>'batches'));
 perform pg_temp.want((select x->>'saved'='1' and x->>'duplicates'='2' from jsonb_array_elements(j->'batches') x where x->>'label'='Second'),'Second batch counts');
 perform pg_temp.want(j->'tags'->'look'='["red dress"]','Tag values: '||(j->>'tags'));
 perform pg_temp.must_fail(format('select pg_temp.tag(%L,''{"age":"x"}'')',pg_temp.img(1)),'Unknown tag');
 perform pg_temp.must_fail(format('select pg_temp.tag(%L,''{"subject":"amanda"}'')',pg_temp.img(1)),'Unknown tag');
 perform pg_temp.must_fail(format('select pg_temp.tag(%L,''{"source":"https://www.icloud.com/sharedalbum/#x"}'')',pg_temp.img(1)),'%Remove the link%');
 perform pg_temp.must_fail(format('select pg_temp.tag(%L,''{"permission":"See photos.app.goo.gl/abc for it"}'')',pg_temp.img(1)),'%Remove the link%');
 perform pg_temp.must_fail(format('select public.rose_private_image_tag(array[%L::uuid,gen_random_uuid()],''{"look":"lost"}'')',pg_temp.img(1)),'%no longer exists%');
 perform pg_temp.want(public.rose_private_image_browse('{"look":"lost"}',10,0)->>'total'='0','Partly tagged a selection');
 perform pg_temp.must_fail('update public.rose_private_images set subject=''amanda_alone''','%permission denied%');

 -- Only "Amanda alone" with written permission can become a reference, whatever the kind.
 foreach i in array array[pg_temp.img(1)] loop
  for n in 1..5 loop
   perform public.rose_private_image_tag(array[i],(array['{"subject":"","permission":"Synthetic written permission text"}','{"subject":"other_people"}','{"subject":"child"}','{"subject":"unsure"}','{"subject":"amanda_alone","permission":"too short"}']::jsonb[])[n],true);
   perform pg_temp.must_fail(format('select pg_temp.promote(%L,%L,%L)',i,k,pg_temp.copy('png','image/png',5000)),case n when 5 then '%permission first%' else '%Amanda alone%' end) from unnest(array['likeness','pose']) k;
  end loop;
 end loop;
 perform pg_temp.want((select count(*) from public.rose_exec_assets where kind<>'campaign_image')=0,'A refused image was registered');
end $$;
do $$ declare i uuid:=pg_temp.img(1); p text; r uuid; j jsonb; a uuid; begin
 perform pg_temp.become('one'); perform pg_temp.tag(i,'{"permission":"Synthetic written permission text","source":"Synthetic studio"}');
 -- The copy must be the unchanged original.
 perform pg_temp.must_fail(format('select pg_temp.promote(%L,''likeness'',%L)',i,pg_temp.copy('png','image/png',4999)),'%does not match%');
 perform pg_temp.must_fail(format('select pg_temp.promote(%L,''likeness'',%L)',i,pg_temp.copy('jpeg','image/jpeg',5000)),'%does not match%');
 perform pg_temp.must_fail(format('select pg_temp.promote(%L,''likeness'',''references/none.png'')',i),'%does not match%');
 perform pg_temp.must_fail(format('select pg_temp.promote(%L,''campaign_image'',''x'')',i),'%likeness or pose%');
 p:=pg_temp.copy('png','image/png',5000); r:=pg_temp.promote(i,'likeness',p);
 perform pg_temp.want(r=pg_temp.promote(i,'likeness',p),'A repeated save made a second reference');
 perform pg_temp.must_fail(format('select pg_temp.promote(%L,''likeness'',%L)',i,pg_temp.copy('png','image/png',5000)),'%already a likeness%');
 perform pg_temp.want((select source_note like 'Private library reference '||r||'.%' and source_note !~* 'synthetic|studio' and created_by=auth.uid() from public.rose_exec_assets where object_path=p),'The note is not neutral');
 perform pg_temp.want((select permission='Synthetic written permission text' from public.rose_private_image_references where id=r),'Permission not recorded');
 perform pg_temp.want((select status='accepted' from public.rose_private_images where id=i),'Chosen image is still pending');
 -- What the reference rests on cannot change underneath it. Other tags can.
 perform pg_temp.must_fail(format('select pg_temp.tag(%L,''{"subject":"child"}'')',i),'%Remove the reference%');
 perform pg_temp.must_fail(format('select pg_temp.tag(%L,''{"permission":""}'')',i),'%Remove the reference%');
 perform pg_temp.tag(i,'{"pose":"standing","subject":"amanda_alone"}');
 -- HEIC cannot be stored there, so a JPEG copy is accepted and recorded as converted.
 perform pg_temp.tag(pg_temp.img(6),'{"subject":"amanda_alone","permission":"Synthetic written permission text"}');
 perform pg_temp.must_fail(format('select pg_temp.promote(%L,''pose'',%L)',pg_temp.img(6),pg_temp.copy('png','image/png',900)),'%does not match%');
 perform pg_temp.promote(pg_temp.img(6),'pose',pg_temp.copy('jpeg','image/jpeg',900));
 perform pg_temp.want((select converted from public.rose_private_image_references where image_id=pg_temp.img(6)),'Conversion not recorded');
 -- A set-aside image stays out.
 perform public.rose_private_image_review(pg_temp.img(3),'rejected','Synthetic: blurred photo'); perform pg_temp.tag(pg_temp.img(3),'{"subject":"amanda_alone","permission":"Synthetic written permission text"}');
 perform pg_temp.must_fail(format('select pg_temp.promote(%L,''pose'',%L)',pg_temp.img(3),pg_temp.copy('png','image/png',5000)),'%set aside%');
 perform set_config('lib.ref',r::text,false);
end $$;

-- Removing a reference that live campaigns use.
do $$ declare c1 uuid; c2 uuid; begin perform pg_temp.become('one');
 c1:=pg_temp.live_with('LIB ONE',pg_temp.asset(current_setting('lib.ref')::uuid)); c2:=pg_temp.live_with('LIB TWO',pg_temp.asset(current_setting('lib.ref')::uuid));
 perform pg_temp.publish(c1); perform set_config('lib.c1',c1::text,false); perform set_config('lib.c2',c2::text,false);
end $$;
\if :{?race}
commit;
\q
\endif
do $$ declare c1 uuid:=current_setting('lib.c1'); c2 uuid:=current_setting('lib.c2'); r uuid:=current_setting('lib.ref'); a uuid; j jsonb; p text; n integer; begin
 perform pg_temp.become('one'); a:=pg_temp.asset(r);
 perform pg_temp.want(pg_temp.shown(c1) and not pg_temp.shown(c2) and pg_temp.live(c2),'Fixture: one live, one approved');
 select x->'uses' into j from jsonb_array_elements(public.rose_private_image_overview()->'references') x where x->>'id'=r::text;
 perform pg_temp.want(jsonb_array_length(j)=2 and (j->0->>'live')::boolean and not (j->1->>'live')::boolean,'Uses are not listed: '||j::text);
 -- Storage refuses to delete a reference in use.
 delete from storage.objects where bucket_id='rose-executive-assets' and name like 'references/%' and name in (select object_path from public.rose_exec_assets); get diagnostics n=row_count; perform pg_temp.want(n=0,'A registered reference file was deletable');
 perform pg_temp.must_fail(format('select public.rose_private_image_reference_remove(%L,''short'',null)',r),'%at least 10%');
 perform pg_temp.must_fail(format('select public.rose_private_image_reference_remove(%L,''Synthetic permission withdrawn'',null)',r),'%live campaign: LIB ONE%');
 perform pg_temp.must_fail(format('select public.rose_private_image_reference_remove(%L,''Synthetic permission withdrawn'',array[%L::uuid])',r,c2),'%live campaign: LIB ONE%');
 perform pg_temp.want(pg_temp.shown(c1) and pg_temp.live(c2),'A refused removal changed something');
end $$;
do $$ declare r uuid:=current_setting('lib.ref'); j jsonb; begin perform pg_temp.become('two');
 j:=public.rose_private_image_reference_remove(r,'Synthetic permission withdrawn',array[current_setting('lib.c1')::uuid]);
 perform pg_temp.want(j->>'taken_down'='1','Wrong result: '||j::text); perform set_config('lib.file',j->>'file_path',false);
 perform pg_temp.want(public.rose_private_image_reference_remove(r,'Synthetic permission withdrawn',null)->>'taken_down'='0','Removing twice');
end $$;
do $$ declare c1 uuid:=current_setting('lib.c1'); c2 uuid:=current_setting('lib.c2'); a uuid; n integer; begin
 perform pg_temp.become('one'); a:=pg_temp.asset(current_setting('lib.ref')::uuid);
 perform pg_temp.want(not pg_temp.shown(c1) and pg_temp.site(c1)='none' and pg_temp.dist(c1)='blocked','The live campaign was not taken down');
 perform pg_temp.want((select end_reason='Its reference photo was removed' and ended_by='00000000-0000-4000-8000-00000000ad02' from public.rose_exec_releases where campaign_id=c1),'Take-down not explained');
 perform pg_temp.want((select count(distinct campaign_id)=2 from public.rose_exec_events where event='reference_removed'),'Affected campaigns have no log entry');
 perform pg_temp.want(not pg_temp.live(c2) and public.rose_exec_publication_status(c2)->'missing' ? 'evidence','The approved campaign kept its approval');
 perform pg_temp.must_fail(format('select public.rose_exec_register_asset(%L,''campaign_image'',%L,%L,''Synthetic artwork provenance'')','campaigns/'||c2||'/'||gen_random_uuid()||'.png',c2,a),'%likeness reference is required%');
 perform pg_temp.must_fail(format('select pg_temp.review(%L)',c2),'%');
 perform public.rose_exec_tick(); perform pg_temp.want(not pg_temp.live(c2),'The worker restored the approval');
 delete from storage.objects where bucket_id='rose-executive-assets' and name=current_setting('lib.file'); get diagnostics n=row_count; perform pg_temp.want(n=1,'The removed file cannot be deleted');
 perform pg_temp.want((select not (x->>'file_kept')::boolean and x->>'removed_reason'='Synthetic permission withdrawn' from jsonb_array_elements(public.rose_private_image_overview()->'references') x where x->>'id'=current_setting('lib.ref')),'Removal not listed');
 -- The history remains, the marks can change again, and choosing the image again makes a new reference.
 perform pg_temp.want(exists(select 1 from public.rose_private_images where id=pg_temp.img(1)),'The original was lost');
 perform pg_temp.tag(pg_temp.img(1),'{"subject":"unsure"}');
 perform pg_temp.must_fail(format('select pg_temp.tag(%L,''{"subject":"amanda_alone"}'')',pg_temp.img(1)),'Confirm the change: 1 photo was marked%');
 perform public.rose_private_image_tag(array[pg_temp.img(1)],'{"subject":"amanda_alone"}',true);
 perform pg_temp.want((select string_agg(coalesce(x->>'was','-')||'>'||coalesce(x->>'now','-'),' ')='->other_people other_people>child child>unsure unsure>amanda_alone amanda_alone>unsure unsure>amanda_alone' and bool_and(x->>'by'=auth.uid()::text) from jsonb_array_elements(public.rose_private_image_browse('{}',50,0)->'rows') q cross join lateral jsonb_array_elements(q->'history') x where q->>'id'=pg_temp.img(1)::text),'History of marks: '||public.rose_private_image_browse('{}',50,0)::text);
 perform pg_temp.want(pg_temp.promote(pg_temp.img(1),'likeness',pg_temp.copy('png','image/png',5000))<>current_setting('lib.ref')::uuid,'Old reference returned');
 perform pg_temp.want(not pg_temp.live(c2) and not pg_temp.shown(c1),'A new reference revived an old approval');
end $$;

-- Deleting only the preview keeps the record and the tags.
do $$ declare i uuid:=pg_temp.img(4); j jsonb; n integer; begin perform pg_temp.become('one');
 perform pg_temp.tag(i,'{"subject":"child","look":"synthetic look"}');
 j:=public.rose_private_image_delete(array[i],true); perform pg_temp.want(j->>'left'='1' and j->'files'->0->>'path'='previews/'||left(pg_temp.h(4),2)||'/'||pg_temp.h(4)||'.jpg','Preview not listed: '||j::text);
 perform pg_temp.want((select x->>'preview_only'='true' from jsonb_array_elements(public.rose_private_image_overview()->'deleting') x where x->>'id'=i::text),'Unfinished preview deletion not shown');
 delete from storage.objects where bucket_id='rose-private-originals' and name=j->'files'->0->>'path'; get diagnostics n=row_count; perform pg_temp.want(n=1,'Preview not deletable');
 perform pg_temp.want(public.rose_private_image_delete(array[i],true)='{"files":[],"left":0}' and public.rose_private_image_overview()->'deleting'='[]','Preview deletion not finished');
 j:=public.rose_private_image_browse('{"look":"synthetic look"}',10,0)->'rows'->0; perform pg_temp.want(j->>'store'='none' and j->>'subject'='child' and j->>'object_path' is null,'Record or tags lost with the preview');
 perform pg_temp.want((select l.stored and l.status='pending' from public.rose_private_image_lookup(array[pg_temp.h(4)]) l),'A photo without preview looks incomplete');
end $$;
-- Whether the people in a photo allow artwork or an image service: refused unless a person marked "Amanda alone".
do $$ declare i uuid:=pg_temp.img(2); m text; begin perform pg_temp.become('one');
 foreach m in array array['','child','unsure','other_people','amanda_alone'] loop
  perform public.rose_private_image_tag(array[i],jsonb_build_object('subject',m),true);
  perform pg_temp.want((select l.people_ok=(m='amanda_alone') and l.subject is not distinct from nullif(m,'') from public.rose_private_image_lookup(array[pg_temp.h(2)]) l),'People answer for "'||m||'"');
 end loop;
 perform pg_temp.tag(i,'{"subject":""}');
end $$;
-- A copy that was sent and never saved is listed, and belongs to deleting the photo; one that arrives later is listed too.
do $$ declare i uuid:=pg_temp.img(2); p text; late text; j jsonb; n integer; begin perform pg_temp.become('one');
 perform pg_temp.must_fail(format('select public.rose_private_image_copy_plan(%L,''likeness'')',i),'%Amanda alone%');
 perform pg_temp.must_fail(format('select public.rose_private_image_promote(%L,''likeness'',%L)',pg_temp.img(6),pg_temp.copy('jpeg','image/jpeg',900)),'%');
 perform public.rose_private_image_tag(array[i],'{"subject":"amanda_alone","permission":"Synthetic written permission text"}',true);
 perform pg_temp.must_fail(format('select public.rose_private_image_promote(%L,''likeness'',%L)',i,pg_temp.copy('png','image/png',5000)),'%not started here%');
 p:=public.rose_private_image_copy_plan(i,'likeness'); late:=public.rose_private_image_copy_plan(i,'pose');
 perform pg_temp.want(p ~ '^references/[0-9a-f-]{36}[.]png$' and public.rose_private_image_overview()->'copies'='[]','Path, or a plan without a file is listed');
 insert into storage.objects(bucket_id,name,metadata) values('rose-executive-assets',p,'{"size":5000,"mimetype":"image/png"}');
 perform pg_temp.must_fail(format('select public.rose_private_image_promote(%L,''pose'',%L)',i,p),'%not started here%');
 perform pg_temp.want(public.rose_private_image_overview()->'copies'->0->>'path'=p,'Unsaved copy not listed');
 perform pg_temp.tag(i,'{"subject":"child"}');
 j:=public.rose_private_image_delete(array[i],false); perform pg_temp.want(j->>'left'='1' and j->>'files' like '%'||p||'%','Unsaved copy not part of the deletion: '||j::text);
 delete from storage.objects where bucket_id='rose-private-originals' and name=j->'files'->0->>'path' or bucket_id='rose-private-originals' and name=j->'files'->1->>'path';
 perform pg_temp.want(public.rose_private_image_delete(array[i],false)->>'left'='1','Finished with a full copy left');
 delete from storage.objects where bucket_id='rose-executive-assets' and name=p; get diagnostics n=row_count; perform pg_temp.want(n=1,'Copy not deletable');
 perform pg_temp.want(public.rose_private_image_delete(array[i],false)->>'left'='0','Not finished');
 insert into storage.objects(bucket_id,name,metadata) values('rose-executive-assets',late,'{"size":5000,"mimetype":"image/png"}');
 perform pg_temp.want(public.rose_private_image_overview()->'copies'=jsonb_build_array(jsonb_build_object('path',late,'name',null,'image_id',null)),'A late copy is not listed: '||(public.rose_private_image_overview()->>'copies'));
 delete from storage.objects where bucket_id='rose-executive-assets' and name=late;
end $$;
-- An older reference from Creative Production is found by size and type, linked and removed with the same step.
do $$ declare i uuid:=pg_temp.img(3); p text:=pg_temp.copy('png','image/png',5000); a uuid; r uuid; j jsonb; begin perform pg_temp.become('one');
 a:=public.rose_exec_register_asset(p,'likeness',null,null,'Synthetic older note, long enough'); perform pg_temp.tag(i,'{"subject":"child"}');
 select x into j from jsonb_array_elements(public.rose_private_image_overview()->'older') x where x->>'image_id'=i::text; perform pg_temp.want(j->>'asset_id'=a::text and j->>'subject'='child','Older reference not found');
 perform pg_temp.must_fail(format('select public.rose_private_image_reference_link(%L,%L)',pg_temp.img(6),a),'%does not match%');
 r:=public.rose_private_image_reference_link(i,a); perform pg_temp.want(r=public.rose_private_image_reference_link(i,a),'Linked twice');
 perform pg_temp.want(not exists(select 1 from jsonb_array_elements(public.rose_private_image_overview()->'older') x where x->>'asset_id'=a::text),'Still listed as unlinked');
 perform pg_temp.must_fail(format('select public.rose_private_image_delete(array[%L::uuid],false)',i),'%in use as a reference%');
 perform public.rose_private_image_reference_remove(r,'Synthetic permission withdrawn',null);
 perform pg_temp.want((select object_path='revoked/'||a from public.rose_exec_assets where id=a),'Older reference not removed');
 delete from storage.objects where bucket_id='rose-executive-assets' and name=p;
end $$;
-- Deleting photos: refused while one is a reference, then two steps, continued by another administrator.
do $$ declare i1 uuid:=pg_temp.img(1); i4 uuid:=pg_temp.img(4); i5 uuid:=pg_temp.img(5); j jsonb; f jsonb; r uuid; a uuid; n integer; b uuid; h text; begin perform pg_temp.become('one');
 perform pg_temp.must_fail(format('select public.rose_private_image_delete(array[%L,%L]::uuid[],false)',i1,i5),'1 photo in this selection is in use%');
 perform pg_temp.must_fail(format('select public.rose_private_image_delete(array[%L]::uuid[],null)',i5),'%Choose%');
 perform pg_temp.want(not exists(select 1 from public.rose_private_images where status='deleting') and not exists(select 1 from public.rose_private_image_lookup(array[pg_temp.h(5)]) l where l.status='deleted'),'A refused deletion changed something');
 select id,asset_id into r,a from public.rose_private_image_references where image_id=i1 and removed_at is null;
 perform public.rose_private_image_reference_remove(r,'Synthetic permission withdrawn',null);
 perform pg_temp.tag(i5,'{"look":"secret look","permission":"Secret permission text for tests"}');
 j:=public.rose_private_image_delete(array[i1,i4,i5],false);
 -- Photo 4 has no file, so it is gone at once. Photo 1 also has the copy that its removed reference left.
 perform pg_temp.want(j->>'left'='2' and jsonb_array_length(j->'files')=3 and pg_temp.img(4) is null,'Files: '||j::text);
 perform pg_temp.want((select status='deleting' and look is null and permission is null and object_path is null from public.rose_private_images where id=i5),'Tags kept while deleting');
 perform pg_temp.want(jsonb_array_length(public.rose_private_image_overview()->'deleting')=2 and public.rose_private_image_browse('{}',50,0)::text not like '%'||i5||'%','Unfinished deletion not listed, or still browsable');
 perform pg_temp.must_fail(format('select pg_temp.tag(%L,''{"look":"x"}'')',i5),'%no longer exists%');
 perform pg_temp.must_fail(format('select pg_temp.promote(%L,''pose'',''x'')',i5),'%not found%');
 perform pg_temp.must_fail(format('select public.rose_private_image_review(%L,''rejected'',''Synthetic review text'')',i5),'%');
 perform pg_temp.must_fail(format('select public.rose_private_image_release(%L)',pg_temp.h(5)),'%cannot be released%');
 perform pg_temp.must_fail(format('select pg_temp.add(5,gen_random_uuid())'),'%has not finished%');
 perform pg_temp.become('two');
 for f in select * from jsonb_array_elements(j->'files') loop
  delete from storage.objects where bucket_id=f->>'bucket' and name=f->>'path'; get diagnostics n=row_count; perform pg_temp.want(n=1,'Not deletable: '||f::text);
 end loop;
 perform pg_temp.want(public.rose_private_image_delete(array[i1,i4,i5],false)='{"files":[],"left":0}' and public.rose_private_image_delete(array[i1],false)='{"files":[],"left":0}','Deletion not finished');
 -- Only the checksum, who and when remain.
 perform pg_temp.want(not exists(select 1 from public.rose_private_images where id=any(array[i1,i4,i5])) and not exists(select 1 from public.rose_private_image_references where image_id=i1),'Records kept');
 perform pg_temp.want((select object_path='revoked/'||a and source_note like 'Private library reference%' from public.rose_exec_assets where id=a),'Source text of the old reference kept');
 select x into j from jsonb_array_elements(public.rose_private_image_overview()->'batches') x where x->>'label'='Second'; perform pg_temp.want(j->>'duplicates'='2','Duplicate count changed');
 perform pg_temp.want((select duplicates='[{"name":"Deleted photo"},{"name":"Deleted photo"}]' from public.rose_private_image_batches where label='Second'),'Name kept in a batch list');
 select x into j from jsonb_array_elements(public.rose_private_image_overview()->'batches') x where x->>'label'='First'; perform pg_temp.want(j->>'saved'='1' and j->>'deleted'='4','Batch counts after deleting: '||j::text);
 perform pg_temp.want(j->'aside'->0->>'name'='clip.mov','Names of the other files gone too early');
 -- With the last photo of an import, the names of its other files go, and stay away.
 perform public.rose_private_image_delete(array[pg_temp.img(3)],false); delete from storage.objects where bucket_id='rose-private-originals' and name like '%'||pg_temp.h(3)||'%'; perform public.rose_private_image_delete(array[pg_temp.img(3)],false);
 select x into j from jsonb_array_elements(public.rose_private_image_overview()->'batches') x where x->>'label'='First'; perform pg_temp.want(j->'aside'='[{"name":"Name removed","reason":"Video"}]' and j->>'found'='7','Skipped names kept: '||j::text);
 perform pg_temp.become('one'); perform public.rose_private_image_batch((j->>'id')::uuid,'First',7,'[]','[{"name":"clip.mov","reason":"Video"}]'); perform pg_temp.want((select aside::text not like '%clip%' from public.rose_private_image_batches where id=(j->>'id')::uuid),'A late list restored a name'); perform pg_temp.become('two');
 perform public.rose_private_image_batch_forget((select id from public.rose_private_image_batches where label='Second')); perform pg_temp.want(public.rose_private_image_browse('{"duplicate":true}',10,0) is not null and (select duplicates::text not like '%AGAIN%' from public.rose_private_image_batches where label='Second'),'Names not removed on request');
 -- An open upload page that saves its list again does not bring the name back.
 b:=gen_random_uuid(); perform public.rose_private_image_batch(b,'Late',1,jsonb_build_array(jsonb_build_object('sha256',pg_temp.h(5),'name','SECRET NAME')),'[]');
 perform pg_temp.want((select duplicates::text not like '%SECRET%' and duplicates::text not like '%'||pg_temp.h(5)||'%' from public.rose_private_image_batches where id=b),'A late list kept the name');
 -- Importing again is refused unless asked for. An abandoned attempt keeps the mark; a finished one removes it.
 h:=pg_temp.h(5); perform pg_temp.want((select l.status='deleted' from public.rose_private_image_lookup(array[h]) l),'Mark not reported');
 perform pg_temp.want((select not l.people_ok from public.rose_private_image_lookup(array[h]) l),'A deleted photo passes');
 perform pg_temp.must_fail('select pg_temp.add(5,gen_random_uuid())','%was deleted from the library%');
 perform public.rose_private_image_reserve(h,5000,'image/png','again',b,'file',null,'none',null,true);
 perform pg_temp.want((select l.status='deleted' from public.rose_private_image_lookup(array[h]) l),'Mark lost before the import finished');
 perform pg_temp.must_fail('select pg_temp.add(5,gen_random_uuid())','%was deleted from the library%');
 perform public.rose_private_image_complete(h); perform pg_temp.want((select l.status='pending' from public.rose_private_image_lookup(array[h]) l),'Not imported again');
end $$;
reset role; reset session authorization;
do $$ begin
 perform pg_temp.want((select count(*)=4 and count(*) filter(where deleted_by='00000000-0000-4000-8000-00000000ad01')=3 from public.rose_private_image_deletions),'Deletion marks');
 perform pg_temp.want(not exists(select 1 from public.rose_private_images i where to_jsonb(i)::text ~ 'secret look|Secret permission'),'Deleted text kept');
 -- The permission text is nowhere outside the library, including the review history the campaign keeps for good.
 perform pg_temp.want((select count(*)>0 and bool_and(binding->'likeness'->>'note' like 'Private library reference%') and not bool_or(to_jsonb(v)::text like '%Synthetic written permission%') from public.rose_exec_reviews v),'Permission text in the review history');
 perform pg_temp.want(not exists(select 1 from public.rose_exec_assets a where to_jsonb(a)::text like '%Synthetic written permission%') and not exists(select 1 from public.rose_exec_events e where to_jsonb(e)::text like '%Synthetic written permission%'),'Permission text in campaign records');
end $$;
\o
select 'PASS library: access, tags, filters, batch counts, duplicates, who can be a reference, exact copy, HEIC copy, removal with and without live campaigns, take-down reason, file deletion, choosing again, deleting previews and photos, importing again';
rollback;
