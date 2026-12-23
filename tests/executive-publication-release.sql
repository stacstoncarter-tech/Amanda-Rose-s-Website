-- Website publication acceptance. Everything rolls back; files are synthetic metadata, never real images.
-- Run through tests/db/release.sh: it needs a disposable database and an "authenticator" role.
begin;
\o /dev/null
\ir db/gate-fixture.sql
\ir db/release-fixture.sql
select pg_temp.become('one');
\o
do $$ declare c uuid; n text; begin
 foreach n in array array['a','lapse','refuse','file','reject'] loop c:=pg_temp.approved('RELEASE QA '||n); perform set_config('rel.'||n,c::text,true); end loop;
 c:=pg_temp.make('RELEASE QA draft'); perform set_config('rel.draft',c::text,true);
end $$;

-- Who may publish: nobody except a signed-in administrator arriving through the API.
do $$ declare c text:=current_setting('rel.a'); f text:=pg_temp.fp(c::uuid); call text:=format('select public.rose_exec_release_prepare(%L,%L)',c,f); begin
 perform pg_temp.must_fail(call,'%administrator signed in on the website%');
 perform pg_temp.must_fail(format('insert into public.rose_exec_releases(campaign_id,product_id,review_id,fingerprint,source_path,public_path,size,etag,mimetype,shop_url,retailer_url,prepared_by)
  values(%L,gen_random_uuid(),(select max(id) from public.rose_exec_reviews),%L,''x'',repeat(''a'',64)||''.png'',1,repeat(''a'',32),''image/png'',''https://shopmy.us/x'',''x'',''00000000-0000-4000-8000-00000000ad01'')',c,f),'%signed in on the website%');
 set local role authenticated; -- What the SQL editor's impersonation does.
 perform pg_temp.must_fail(call,'%administrator signed in on the website%');
end $$;
set session authorization authenticator;
do $$ declare c text:=current_setting('rel.a'); call text:=format('select public.rose_exec_release_prepare(%L,%L)',c,repeat('0',64)); fn text; begin
 set local role service_role;
 foreach fn in array array[call,'select public.rose_exec_release_publish(null,null)','select public.rose_exec_release_takedown(null)','select public.rose_public_campaign(null)','update public.rose_exec_releases set state=''live'''] loop perform pg_temp.must_fail(fn,'permission denied%'); end loop;
 set local role anon;
 foreach fn in array array[call,'select public.rose_exec_release_publish(null,null)','select public.rose_exec_release_takedown(null)','select public.rose_exec_release_problems()','select public.rose_exec_publication_status(null)',
  'select * from public.rose_exec_releases','select public.rose_exec_release_info(null,null)','select * from public.rose_exec_reviews','select * from public.rose_exec_assets'] loop perform pg_temp.must_fail(fn,'permission denied%'); end loop;
 if exists(select 1 from storage.objects) then raise exception 'Anonymous visitors can list files'; end if;
 set local role authenticated; perform pg_temp.become('stranger');
 perform pg_temp.must_fail(call,'%administrator signed in%'); perform pg_temp.must_fail('select public.rose_exec_release_takedown(gen_random_uuid())','%administrator signed in%');
 perform pg_temp.must_fail('select public.rose_exec_release_problems()','%administrator access%');
 perform pg_temp.must_fail('insert into storage.objects(bucket_id,name) values(''rose-campaign-public'',''x.png'')','%row-level security%');
 if exists(select 1 from public.rose_exec_releases) or exists(select 1 from storage.objects) then raise exception 'A signed-in stranger can read private rows'; end if;
end $$;

-- The whole path, with retries, a lost reply, tampering and direct writes.
set role authenticated;
do $$ declare c uuid:=current_setting('rel.a')::uuid; p uuid; f text; j jsonb; k jsonb; r uuid; n integer; begin
 perform pg_temp.become('one'); p:=pg_temp.product(c); f:=pg_temp.fp(c);
 perform pg_temp.want(pg_temp.site(c)='none' and (public.rose_exec_publication_status(c)->'publication'->>'available')::boolean,'Releasable campaign not offered');
 perform pg_temp.want(not (public.rose_exec_publication_status(c)->'publication' ? 'owner_decisions'),'Old owner-decision text remains');
 perform pg_temp.must_fail(format('select public.rose_exec_release_prepare(%L,%L)',c,repeat('0',64)),'%changed since%');
 perform pg_temp.must_fail(format('select public.rose_exec_release_prepare(%L,null)',c),'%changed since%');
 perform pg_temp.must_fail(format('select public.rose_exec_release_prepare(%L,%L)',current_setting('rel.draft'),pg_temp.fp(current_setting('rel.draft')::uuid)),'%cannot be published now%');
 j:=public.rose_exec_release_prepare(c,f); k:=public.rose_exec_release_prepare(c,f); r:=(j->>'release_id')::uuid;
 perform pg_temp.want(j=k and j->>'state'='preparing' and j->>'public_path' ~ '^[0-9a-f]{64}[.]png$','Retry did not reuse the reservation');
 perform pg_temp.want(position(c::text in j->>'public_path')=0 and position(p::text in j->>'public_path')=0,'Public name reveals an id');
 perform pg_temp.want(public.rose_public_campaign(p) is null and pg_temp.site(c)='preparing','Preparing is visible');
 perform pg_temp.must_fail(format('select public.rose_exec_release_publish(%L,%L)',r,f),'%public copy was not found%');
 -- Only the reserved name may be uploaded, and it can never be overwritten, renamed or deleted while in use.
 perform pg_temp.must_fail('insert into storage.objects(bucket_id,name) values(''rose-campaign-public'',repeat(''a'',64)||''.png'')','%row-level security%');
 perform pg_temp.upload(j,'"'||md5('other bytes')||'"');
 perform pg_temp.must_fail(format('select public.rose_exec_release_publish(%L,%L)',r,f),'%not identical%');
 update storage.objects set metadata='{}' where bucket_id='rose-campaign-public'; get diagnostics n=row_count; perform pg_temp.want(n=0,'Administrator overwrote a public file');
 delete from storage.objects where bucket_id='rose-campaign-public'; get diagnostics n=row_count; perform pg_temp.want(n=0,'Reserved file deleted');
 k:=public.rose_exec_release_prepare(c,f);
 perform pg_temp.want(k->>'public_path'<>j->>'public_path','Wrong upload was reused');
 perform pg_temp.must_fail(format('select public.rose_exec_release_publish(%L,%L)',r,f),'%replaced or taken down%');
 delete from storage.objects where bucket_id='rose-campaign-public'; get diagnostics n=row_count; perform pg_temp.want(n=1,'Abandoned file not deletable');
 j:=k; r:=(j->>'release_id')::uuid; perform pg_temp.upload(j);
 perform pg_temp.must_fail(format('insert into storage.objects(bucket_id,name) values(''rose-campaign-public'',%L)',j->>'public_path'),'%duplicate key%');
 perform pg_temp.must_fail(format('select public.rose_exec_release_publish(%L,%L)',r,repeat('0',64)),'%changed since%');
 perform pg_temp.must_fail(format('update public.rose_exec_tasks set status=''done'' where campaign_id=%L and kind=''distribution''',c),'%publishing adapter%');
 k:=public.rose_exec_release_publish(r,f);
 perform pg_temp.want(k->>'state'='live' and pg_temp.site(c)='live' and pg_temp.dist(c)='done','Not live');
 perform pg_temp.want(public.rose_exec_release_publish(r,f)->>'published_at'=k->>'published_at' and public.rose_exec_release_prepare(c,f)->>'state'='live','Repeat changed the publication');
 perform pg_temp.want((select count(*) from public.rose_exec_events where campaign_id=c and event='website_published')=1,'Repeat was logged twice');
 perform pg_temp.want((select reason like '%website only%Social posting is not built%' and output->>'channel'='website' from public.rose_exec_tasks where campaign_id=c and kind='distribution'),'Distribution wording');
 perform pg_temp.must_fail(format('update public.rose_exec_tasks set output=output||''{"channel":"instagram"}'' where campaign_id=%L and kind=''distribution''',c),'%publishing adapter%');
 perform pg_temp.must_fail(format('update public.rose_exec_tasks set reason=''Posted to Instagram'' where campaign_id=%L and kind=''distribution''',c),'%publishing adapter%');
 perform pg_temp.must_fail(format('update public.rose_exec_releases set state=''down'' where id=%L',r),'permission denied%');
 delete from storage.objects where bucket_id='rose-campaign-public'; get diagnostics n=row_count; perform pg_temp.want(n=0,'Live file deleted');
 perform set_config('rel.path',j->>'public_path',true); perform set_config('rel.r',r::text,true); perform set_config('rel.p',p::text,true);
end $$;
-- The worker leaves the finished task alone and cannot publish or unpublish.
set role service_role;
do $$ declare c uuid:=current_setting('rel.a')::uuid; begin
 perform pg_temp.become('nobody'); perform public.rose_exec_tick();
 perform pg_temp.want(pg_temp.site(c)='live' and pg_temp.dist(c)='done','Worker disturbed the publication');
end $$;
-- A visitor sees three values and nothing private; other products and drafts return null.
set role anon;
do $$ declare j jsonb:=public.rose_public_campaign(current_setting('rel.p')::uuid); begin
 perform pg_temp.want(j=jsonb_build_object('artwork',current_setting('rel.path'),'shop_url','https://go.shopmy.us/p/TEST-FIXTURE','image_type','ai'),'Public answer: '||coalesce(j::text,'null'));
 perform pg_temp.want(public.rose_public_campaign(gen_random_uuid()) is null and public.rose_public_campaign(null) is null,'Unknown product answered');
 perform pg_temp.want((select url like 'https://example.com/%' from public.rose_public_catalog where id=current_setting('rel.p')::uuid),'Retailer link was changed');
end $$;

-- Takedown, by a different administrator, is immediate, repeatable and frees the file for deletion.
set role authenticated;
do $$ declare c uuid:=current_setting('rel.a')::uuid; r uuid:=current_setting('rel.r')::uuid; p uuid:=current_setting('rel.p')::uuid; n integer; j jsonb; begin
 perform pg_temp.become('two');
 j:=public.rose_exec_release_takedown(r);
 perform pg_temp.want(j=public.rose_exec_release_takedown(r) and j->>'state'='down' and public.rose_public_campaign(p) is null and pg_temp.site(c)='none' and pg_temp.dist(c)='blocked','Takedown incomplete');
 perform pg_temp.want((select published_by::text like '%ad01' and ended_by::text like '%ad02' from public.rose_exec_releases where id=r),'Wrong people recorded');
 perform pg_temp.want(public.rose_exec_release_problems()->'files' @> jsonb_build_array(jsonb_build_object('path',current_setting('rel.path'),'reason','ended')),'Leftover file not listed');
 perform pg_temp.must_fail(format('select public.rose_exec_release_publish(%L,%L)',r,pg_temp.fp(c)),'%taken down%');
 delete from storage.objects where bucket_id='rose-campaign-public' and name=current_setting('rel.path'); get diagnostics n=row_count; perform pg_temp.want(n=1,'File not deletable after takedown');
 perform pg_temp.want(jsonb_array_length(public.rose_exec_release_problems()->'files')=0,'Deleted file still listed');
 perform pg_temp.publish(c); perform pg_temp.want(public.rose_public_campaign(p)->>'artwork'<>current_setting('rel.path'),'Republishing failed or reused a name');
 -- An ended or older release can never take down or replace the current one.
 perform public.rose_exec_release_takedown(r); perform pg_temp.want(pg_temp.site(c)='live','Stale takedown hit the new publication');
 perform pg_temp.publish(current_setting('rel.lapse')::uuid); perform pg_temp.publish(current_setting('rel.file')::uuid); perform pg_temp.publish(current_setting('rel.reject')::uuid);
end $$;

-- Every way an approval or product can lapse hides the campaign at once, without the worker.
reset role; reset session authorization;
do $$ declare c uuid:=current_setting('rel.lapse')::uuid; p uuid; x text; begin
 perform pg_temp.become('one'); p:=pg_temp.product(c);
 perform pg_temp.want(public.rose_public_campaign(p) is not null,'Not published');
 foreach x in array array[
  'update public.shopping_offers set status=''draft'' where id=$1','update public.shopping_offers set status=''archived'' where id=$1','update public.shopping_offers set publish_at=now()+interval ''1 day'' where id=$1',
  'update public.shopping_offers set unpublish_at=now()-interval ''1 second'' where id=$1','update public.shopping_offers set expires=current_date-1 where id=$1','update public.shopping_offers set name=name||'' changed'' where id=$1',
  'update public.shopping_offers set url=''https://example.com/other'' where id=$1','update public.shopping_offers set catalog=''{"imported_price":"9.99"}'' where id=$1','update public.shopping_offers set category=''codes'' where id=$1','delete from public.shopping_offers where id=$1',
  'update public.rose_exec_campaigns set status=''blocked'' where product_id=$1','update public.rose_exec_campaigns set status=''archived'' where product_id=$1',
  'update public.rose_exec_tasks set output=output||''{"url":"https://go.shopmy.us/p/OTHER"}'' where kind=''affiliate'' and campaign_id=(select id from public.rose_exec_campaigns where product_id=$1)',
  'update public.rose_exec_tasks set output=output||''{"caption":"Unreviewed"}'' where kind=''copy'' and campaign_id=(select id from public.rose_exec_campaigns where product_id=$1)',
  'update public.rose_exec_assets set image_type=''photo'' where campaign_id=(select id from public.rose_exec_campaigns where product_id=$1)','update public.rose_exec_assets set image_type=null where campaign_id=(select id from public.rose_exec_campaigns where product_id=$1)',
  'delete from public.shop_admins where $1 is not null and user_id=''00000000-0000-4000-8000-00000000ad01''',
  'update storage.buckets set public=true where $1 is not null and id=''rose-executive-assets''','update storage.buckets set public=false where $1 is not null and id=''rose-campaign-public''',
  'update storage.objects set metadata=metadata||''{"eTag":"swapped"}'' where bucket_id=''rose-executive-assets'' and name=(select source_path from public.rose_exec_releases where product_id=$1 and state=''live'')',
  'update storage.objects set metadata=metadata||''{"eTag":"swapped"}'' where name=(select public_path from public.rose_exec_releases where product_id=$1 and state=''live'')',
  'delete from storage.objects where name=(select public_path from public.rose_exec_releases where product_id=$1 and state=''live'')'] loop
  begin
   execute x using p;
   if public.rose_public_campaign(p) is not null then raise exception 'Still public after: %',x; end if;
   raise exception 'undo' using errcode='P0099';
  exception when sqlstate 'P0099' then null; end;
  perform pg_temp.want(public.rose_public_campaign(p) is not null,'Restoring did not resume after: '||x);
 end loop;
 -- The homepage placement flag is not campaign content.
 update public.shopping_offers set featured=not featured where id=p; perform pg_temp.want(public.rose_public_campaign(p) is not null,'Featuring hid the campaign');
 update public.shopping_offers set name='RELEASE QA edited' where id=p;
 perform pg_temp.want(pg_temp.site(c)='lapsed' and exists(select 1 from jsonb_array_elements(public.rose_exec_release_problems()->'files') f where f->>'reason'='lapsed' and f->>'campaign_id'=c::text),'Lapsed publication not listed');
 perform public.rose_exec_tick(); perform pg_temp.want(pg_temp.dist(c)<>'done' and public.rose_public_campaign(p) is null,'Edited product still marked distributed');
 -- Rejected, then approved again with identical evidence: a person must press Publish again.
 c:=current_setting('rel.reject')::uuid; perform pg_temp.review(c,'rejected'); perform pg_temp.want(public.rose_public_campaign(pg_temp.product(c)) is null,'Rejected but public');
 perform pg_temp.review(c); perform pg_temp.want(pg_temp.live(c) and public.rose_public_campaign(pg_temp.product(c)) is null and pg_temp.site(c)='lapsed','Second approval republished by itself');
 -- Emergency stop from the management connection; it cannot restart anything.
 c:=current_setting('rel.file')::uuid; update public.rose_exec_releases set state='down' where campaign_id=c and state='live';
 perform pg_temp.want(public.rose_public_campaign(pg_temp.product(c)) is null and pg_temp.dist(c)='blocked','Emergency stop failed');
 perform pg_temp.must_fail(format('update public.rose_exec_releases set state=''live'' where campaign_id=%L',c),'%has ended%');
end $$;
-- Approval withdrawn or product hidden between preparing and publishing; unusable checksums; hidden drafts.
set session authorization authenticator; set role authenticated;
do $$ declare c uuid:=current_setting('rel.refuse')::uuid; j jsonb; begin
 perform pg_temp.become('one'); j:=public.rose_exec_release_prepare(c,pg_temp.fp(c)); perform pg_temp.upload(j);
 perform set_config('rel.plan',j::text,true); perform set_config('rel.fp',pg_temp.fp(c),true);
 -- The re-approved campaign publishes again under a new name and retires the old one.
 c:=current_setting('rel.reject')::uuid; j:=pg_temp.publish(c); perform pg_temp.want(jsonb_array_length(j->'replaced')=1 and pg_temp.site(c)='live' and pg_temp.dist(c)='done','Replacement incomplete');
end $$;
reset role; reset session authorization;
create function pg_temp.api_publish() returns void language plpgsql as $$ declare j jsonb:=current_setting('rel.plan')::jsonb; begin
 perform public.rose_exec_release_publish((j->>'release_id')::uuid,current_setting('rel.fp')); end $$;
savepoint s;
update public.shopping_offers set status='draft' where id=(select product_id from public.rose_exec_campaigns where id=current_setting('rel.refuse')::uuid);
set session authorization authenticator; set role authenticated;
do $$ begin perform pg_temp.must_fail('select pg_temp.api_publish()','%cannot be published now%not published%'); end $$;
rollback to s;
delete from public.shop_admins where user_id='00000000-0000-4000-8000-00000000ad01';
set session authorization authenticator; set role authenticated;
do $$ begin perform pg_temp.become('one'); perform pg_temp.must_fail('select pg_temp.api_publish()','%administrator signed in%');
 perform pg_temp.become('two'); perform pg_temp.must_fail('select pg_temp.api_publish()','%cannot be published now%'); end $$;
rollback to s;
update storage.objects set metadata=metadata||'{"eTag":"not-a-checksum"}' where name=current_setting('rel.plan')::jsonb->>'source_path';
do $$ declare c uuid:=current_setting('rel.refuse')::uuid; begin perform pg_temp.review(c); perform set_config('rel.fp',pg_temp.fp(c),true); end $$;
set session authorization authenticator; set role authenticated;
do $$ begin perform pg_temp.must_fail(format('select public.rose_exec_release_prepare(%L,%L)',current_setting('rel.refuse'),current_setting('rel.fp')),'%cannot be verified%'); end $$;
rollback to s;
-- Unfinished files are listed after 15 minutes; unknown files are listed at once.
alter table public.rose_exec_releases disable trigger rose_exec_release_guard;
update public.rose_exec_releases set prepared_at=now()-interval '1 hour' where state='preparing';
alter table public.rose_exec_releases enable trigger rose_exec_release_guard;
insert into storage.objects(bucket_id,name) values('rose-campaign-public','stray.png');
do $$ declare f jsonb:=public.rose_exec_release_problems()->'files'; begin
 perform pg_temp.want(f @> '[{"path":"stray.png","reason":"unknown"},{"reason":"unfinished"}]','Orphans not listed: '||f::text);
end $$;
-- Speed: a 10,000-product catalog. A product without a campaign costs one index lookup, not the gate.
insert into public.shopping_offers(name,category,url,status) select 'Bulk '||g,'fashion','https://example.com/bulk/'||g,'published' from generate_series(1,10000) g;
analyze public.shopping_offers;
set session authorization authenticator; set role anon;
do $$ declare t timestamptz:=clock_timestamp(); n integer; p uuid:=(select product_id from (select current_setting('rel.p')::uuid as product_id) x); begin
 select count(public.rose_public_campaign(id)) into n from (select id from public.rose_public_catalog where name like 'Bulk %' limit 1000) x;
 perform pg_temp.want(n=0 and clock_timestamp()-t<interval '3 seconds','1000 plain lookups took '||(clock_timestamp()-t)::text);
 t:=clock_timestamp(); for n in 1..20 loop perform pg_temp.want(public.rose_public_campaign(p) is not null,'Published lookup failed'); end loop;
 perform pg_temp.want(clock_timestamp()-t<interval '3 seconds','20 published lookups took '||(clock_timestamp()-t)::text);
end $$;
reset role; reset session authorization;
select 'PASS: website publication roles, fingerprint, checksum, retries, 20 lapses, takedown, replacement, leftovers and bounded lookups';
rollback;
