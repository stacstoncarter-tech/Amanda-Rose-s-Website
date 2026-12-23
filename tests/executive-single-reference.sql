-- One private likeness for the whole launch: reuse, permissions, publishing and how to stop. Everything rolls
-- back; files are synthetic metadata, never real images. Run through tests/db/release.sh.
begin;
\o /dev/null
\ir db/gate-fixture.sql
\ir db/release-fixture.sql
\o
select set_config('one.path','references/'||gen_random_uuid()||'.png',false),set_config('one.note','Synthetic likeness: owner agreed to creative use',false) \g /dev/null
insert into public.shopping_offers(name,category,url,image,description,status) select 'SINGLE QA '||g,'fashion','https://example.com/single/'||g,'https://example.com/i.png','QA only','published' from generate_series(1,3) g;
create function pg_temp.offer(n integer) returns uuid language sql as $$ select id from public.shopping_offers where name='SINGLE QA '||n $$;
create function pg_temp.camp(n integer) returns uuid language sql as $$ select id from public.rose_exec_campaigns where product_id=pg_temp.offer(n) $$;
create function pg_temp.likeness() returns uuid language sql as $$ select id from public.rose_exec_assets where object_path=current_setting('one.path') $$;
create function pg_temp.upload_private(p_path text) returns void language sql as $$ insert into storage.objects(bucket_id,name,metadata) values('rose-executive-assets',p_path,jsonb_build_object('eTag','"'||md5(p_path)||'"','size',68,'mimetype','image/png')) $$;
-- New artwork made with the saved likeness, as the signed-in administrator, up to the combined review.
create function pg_temp.artwork(n integer) returns uuid language plpgsql as $$ declare c uuid; f text; a uuid; begin
 c:=public.rose_exec_enqueue(pg_temp.offer(n)); perform public.rose_exec_tick();
 f:='campaigns/'||c||'/'||gen_random_uuid()||'.png'; perform pg_temp.upload_private(f);
 a:=public.rose_exec_register_asset(f,'campaign_image',c,pg_temp.likeness(),'Synthetic artwork provenance'); perform public.rose_exec_set_image_type(a,'photo');
 perform public.rose_exec_attach_asset(c,a,'Synthetic visual inspection only');
 perform public.rose_exec_attach_affiliate(c,'https://go.shopmy.us/p/TEST-FIXTURE','Synthetic attribution; never a live link');
 return c; end $$;

set session authorization authenticator; set role authenticated;
do $$ declare c uuid; r uuid; begin
 -- The first administrator saves the likeness once and uses it for two products.
 perform pg_temp.become('one'); perform pg_temp.upload_private(current_setting('one.path'));
 r:=public.rose_exec_register_asset(current_setting('one.path'),'likeness',null,null,current_setting('one.note'));
 perform pg_temp.want(r=public.rose_exec_register_asset(current_setting('one.path'),'likeness',null,null,current_setting('one.note')),'A repeated save made a second record');
 perform pg_temp.must_fail(format('select public.rose_exec_register_asset(%L,''likeness'',null,null,''Synthetic different permission wording'')',current_setting('one.path')),'%provenance differs%');
 perform set_config('one.before',(select to_jsonb(o)::text from storage.objects o where name=current_setting('one.path')),false);
 foreach c in array array[pg_temp.artwork(1),pg_temp.artwork(2)] loop perform pg_temp.review(c); perform pg_temp.want(pg_temp.live(c),'Campaign with the shared likeness is not ready'); end loop;
 -- The second administrator uses the same one for a third product.
 perform pg_temp.become('two'); c:=pg_temp.artwork(3); perform pg_temp.review(c); perform pg_temp.want(pg_temp.live(c),'Second administrator cannot reuse the likeness');
 -- A product edit withdraws that approval only. New artwork and review reuse the likeness.
 update public.shopping_offers set description='QA edited',updated_at=clock_timestamp() where id=pg_temp.offer(1);
 perform pg_temp.want(not pg_temp.live(pg_temp.camp(1)) and pg_temp.live(pg_temp.camp(2)) and pg_temp.live(pg_temp.camp(3)),'Product edit had the wrong effect');
 c:=pg_temp.artwork(1); perform pg_temp.want(not pg_temp.live(c),'Edited product kept its approval'); perform pg_temp.review(c); perform pg_temp.want(pg_temp.live(c),'Re-review after an edit failed');
 perform pg_temp.want((select count(*)=1 from public.rose_exec_assets where kind='likeness') and (select count(*)=1 from storage.objects where bucket_id='rose-executive-assets' and name like 'references/%'),'More than one likeness is stored');
 perform pg_temp.want((select count(distinct campaign_id)=3 and count(*)=4 from public.rose_exec_assets where reference_id=r),'Artwork does not point at the one likeness');
end $$;
select 'PASS: one likeness serves three campaigns and two administrators, and again after a product edit';

do $$ declare n integer; who text; path text:=current_setting('one.path'); f text; begin
 -- Nobody changes it: neither administrator can overwrite, rename, move or delete it, or alter its record.
 foreach who in array array['one','two'] loop perform pg_temp.become(who);
  update storage.objects set metadata='{}' where name=path; get diagnostics n=row_count; perform pg_temp.want(n=0,who||' overwrote the likeness');
  update storage.objects set bucket_id='rose-campaign-public' where name=path; get diagnostics n=row_count; perform pg_temp.want(n=0,who||' moved the likeness');
  delete from storage.objects where name=path; get diagnostics n=row_count; perform pg_temp.want(n=0,who||' deleted the likeness');
  perform pg_temp.must_fail(format('insert into storage.objects(bucket_id,name,metadata) values(''rose-executive-assets'',%L,''{}'') on conflict(bucket_id,name) do update set metadata=excluded.metadata',path),'%row-level security%');
  perform pg_temp.must_fail(format('insert into storage.objects(bucket_id,name) values(''rose-executive-assets'',%L)',path),'%duplicate%');
  perform pg_temp.must_fail('update public.rose_exec_assets set source_note=''x''','permission denied%');
  perform pg_temp.must_fail('delete from public.rose_exec_assets','permission denied%');
 end loop;
 -- A signed-in stranger sees and changes nothing.
 perform pg_temp.become('stranger');
 perform pg_temp.want(not exists(select 1 from storage.objects) and not exists(select 1 from public.rose_exec_assets) and not exists(select 1 from public.rose_exec_reviews) and not exists(select 1 from public.rose_exec_tasks) and not exists(select 1 from public.rose_exec_releases),'A stranger can read private rows');
 update storage.objects set metadata='{}'; get diagnostics n=row_count; perform pg_temp.want(n=0,'A stranger changed a file');
 delete from storage.objects; get diagnostics n=row_count; perform pg_temp.want(n=0,'A stranger deleted a file');
 foreach f in array array['insert into storage.objects(bucket_id,name) values(''rose-executive-assets'',''references/x.png'')'] loop perform pg_temp.must_fail(f,'%row-level security%'); end loop;
 perform pg_temp.must_fail(format('select public.rose_exec_register_asset(%L,''likeness'',null,null,''Synthetic unauthorized attempt'')',path),'%administrator%');
 perform pg_temp.must_fail(format('select public.rose_exec_publication_status(%L)',pg_temp.camp(1)),'%administrator%');
end $$;
set role anon;
do $$ declare n integer; f text; begin
 perform pg_temp.become('nobody'); perform pg_temp.want(not exists(select 1 from storage.objects) and not exists(select 1 from storage.buckets),'An anonymous visitor can list files or buckets');
 update storage.objects set metadata='{}'; get diagnostics n=row_count; perform pg_temp.want(n=0,'An anonymous visitor changed a file');
 delete from storage.objects; get diagnostics n=row_count; perform pg_temp.want(n=0,'An anonymous visitor deleted a file');
 perform pg_temp.must_fail('insert into storage.objects(bucket_id,name) values(''rose-executive-assets'',''references/x.png'')','%row-level security%');
 foreach f in array array['select * from public.rose_exec_assets','select * from public.rose_exec_reviews','select * from public.rose_exec_releases','select * from public.rose_exec_tasks','select * from public.rose_exec_events',
  'select public.rose_exec_register_asset(''references/x'',''likeness'',null,null,''Synthetic anonymous attempt'')','select public.rose_exec_publication_status(null)','select public.rose_exec_publication_binding(null)'] loop perform pg_temp.must_fail(f,'permission denied%'); end loop;
end $$;
select 'PASS: anonymous and non-administrator users cannot read, list, change or delete it; administrators cannot overwrite, move or delete it while registered';

set role authenticated;
do $$ declare n integer; begin
 perform pg_temp.become('one');
 for n in 1..3 loop perform pg_temp.want(pg_temp.publish(pg_temp.camp(n))->>'state'='live','Publish failed'); end loop;
 perform pg_temp.want((select to_jsonb(o)::text from storage.objects o where name=current_setting('one.path'))=current_setting('one.before'),'Publishing changed the private likeness');
 perform pg_temp.want((select count(*)=3 and bool_and(metadata->>'eTag' is distinct from '"'||md5(current_setting('one.path'))||'"') from storage.objects where bucket_id='rose-campaign-public'),'Publishing copied something besides the artwork');
 perform pg_temp.want(not exists(select 1 from public.rose_exec_releases r where to_jsonb(r)::text ~ (pg_temp.likeness()::text||'|references/|agreed to creative use')),'A publication record names the likeness');
 perform set_config('one.id',pg_temp.likeness()::text,false);
 perform set_config('one.products',(select string_agg(id::text,',') from public.shopping_offers where name like 'SINGLE QA %'),false);
end $$;
set role anon;
do $$ declare p text; j jsonb; begin
 perform pg_temp.become('nobody');
 foreach p in array string_to_array(current_setting('one.products'),',') loop
  j:=public.rose_public_campaign(p::uuid);
  perform pg_temp.want((select array_agg(k order by k) from jsonb_object_keys(j) k)=array['artwork','image_type','shop_url'],'Unexpected public values: '||coalesce(j::text,'null'));
  perform pg_temp.want((j::text||(select to_jsonb(o)::text from public.rose_public_catalog o where o.id=p::uuid)) !~ (current_setting('one.id')||'|references/|agreed to creative use'),'The public answer reveals the likeness');
 end loop;
end $$;
select 'PASS: publishing three campaigns never copies, changes or reveals it';

set role authenticated;
do $$ declare path text:='references/'||gen_random_uuid()||'.png'; r2 uuid; n integer; begin
 perform pg_temp.become('one');
 -- A file whose save never finished can be removed. A second likeness is a second file and record.
 perform pg_temp.upload_private(path); delete from storage.objects where name=path; get diagnostics n=row_count; perform pg_temp.want(n=1,'An unregistered file cannot be removed');
 perform pg_temp.upload_private(path); r2:=public.rose_exec_register_asset(path,'likeness',null,null,'Synthetic second likeness');
 perform pg_temp.want(r2<>pg_temp.likeness() and (select count(*)=2 from public.rose_exec_assets where kind='likeness'),'Second likeness was not kept separately');
 perform pg_temp.want(pg_temp.live(pg_temp.camp(1)) and pg_temp.live(pg_temp.camp(2)) and pg_temp.live(pg_temp.camp(3)),'A second likeness disturbed approved campaigns');
 delete from storage.objects where name=path; get diagnostics n=row_count; perform pg_temp.want(n=0,'A registered second likeness was deleted');
end $$;
select 'PASS: a second likeness is kept separately and changes no approved campaign';

-- Stopping: deleting the file as the project owner blocks new artwork and ends every campaign that used it.
reset role; reset session authorization;
delete from storage.objects where name=current_setting('one.path');
set session authorization authenticator; set role authenticated;
do $$ declare n integer; begin
 perform pg_temp.become('one');
 for n in 1..3 loop perform pg_temp.want(not pg_temp.live(pg_temp.camp(n)) and pg_temp.site(pg_temp.camp(n))='lapsed' and public.rose_public_campaign(pg_temp.offer(n)) is null,'Campaign survived removal of its likeness'); end loop;
 perform pg_temp.must_fail('select pg_temp.artwork(2)','%existing authorized likeness reference is required%');
 perform pg_temp.want(jsonb_array_length(public.rose_exec_release_problems()->'files')=3,'Public files left behind are not listed');
 perform pg_temp.want((select count(*)=1 from public.rose_exec_assets where object_path=current_setting('one.path')),'The record should remain as history');
end $$;
reset role; reset session authorization;
select 'PASS: deleting the file as project owner blocks new artwork, ends all its campaigns and lists their public files';
rollback;
