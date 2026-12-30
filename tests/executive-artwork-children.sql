-- Only children, and other adults with or without Amanda, as campaign artwork: what is accepted, what the reviewer confirms, what visitors get, corrections.
-- Everything rolls back; files are synthetic metadata, never real images. Run through tests/db/artwork-children.sh.
begin;
\o /dev/null
\ir db/gate-fixture.sql
\ir db/release-fixture.sql
\o
create function pg_temp.art(p_c uuid) returns uuid language sql as $$ select (output->>'asset_id')::uuid from public.rose_exec_tasks where campaign_id=p_c and kind='image' $$;
create function pg_temp.public(p_c uuid) returns jsonb language sql as $$ select public.rose_public_campaign(pg_temp.product(p_c)) $$;
create function pg_temp.state(p_c uuid) returns text language sql as $$ select (s->>'state')||' '||(s->>'missing') from (select public.rose_exec_publication_status(p_c) s) x $$;
create function pg_temp.file(p_name text) returns void language sql as $$ insert into storage.objects(bucket_id,name,metadata) values('rose-executive-assets',p_name,jsonb_build_object('eTag','"'||md5(p_name)||'"','size',68,'mimetype','image/png')) $$;
create function pg_temp.ref() returns uuid language plpgsql as $$ declare f text:='references/'||gen_random_uuid()||'.png'; begin
 perform pg_temp.file(f); return public.rose_exec_register_asset(f,'likeness',null,null,'Synthetic likeness authorization'); end $$;
create function pg_temp.camp(p_name text) returns uuid language plpgsql as $$ declare p uuid; c uuid; begin
 insert into public.shopping_offers(name,category,url,image,description,status) values(p_name,'fashion','https://example.com/'||gen_random_uuid(),'https://example.com/i.png','QA only','published') returning id into p;
 c:=public.rose_exec_enqueue(p); update public.rose_exec_tasks set status='done',output='{"caption":"Synthetic caption. Affiliate disclosure: Amanda may earn a commission."}' where campaign_id=c and kind in ('creative','copy');
 perform public.rose_exec_attach_affiliate(c,'https://go.shopmy.us/p/TEST-FIXTURE','Synthetic attribution; never a live link'); return c; end $$;
create function pg_temp.import(p_c uuid,p_people text,p_ref uuid,p_type text default 'photo') returns uuid language plpgsql as $$ declare f text:='campaigns/'||p_c||'/'||gen_random_uuid()||'.png'; begin
 perform pg_temp.file(f); return public.rose_exec_import_artwork(f,p_c,p_ref,'Synthetic artwork provenance',p_type,p_people); end $$;
create function pg_temp.attach(p_c uuid,p_a uuid) returns void language sql as $$ select public.rose_exec_attach_asset(p_c,p_a,'Synthetic visual inspection only') $$;
create function pg_temp.checked(p_c uuid,p_checks text[]) returns jsonb language sql as $$ select public.rose_exec_review_campaign(p_c,pg_temp.fp(p_c),'approved',(select jsonb_object_agg(k,true) from unnest(p_checks) k),'Synthetic combined review evidence only') $$;
create function pg_temp.approve(p_c uuid) returns jsonb language sql as $$ select pg_temp.checked(p_c,array['product_accuracy','image_type','claims_and_disclosure','affiliate_attribution','people_shown']) $$;
create function pg_temp.correct(p_a uuid,p_change text,p_live boolean default false) returns jsonb language sql as $$ select public.rose_exec_correct_artwork(p_a,
 (select jsonb_build_object('note',source_note,'image_type',image_type,'people',people,'reference',reference_id) from public.rose_exec_assets where id=p_a),p_change::jsonb,p_live) $$;
set session authorization authenticator; set role authenticated;
select pg_temp.become('one') \g /dev/null

do $$ declare c uuid:=pg_temp.camp('CHILDREN photo'); a uuid; j jsonb; r uuid:=pg_temp.ref(); begin
 perform pg_temp.want(public.rose_exec_people_shown()=array['none','amanda','children','adults','amanda_adults'],'The accepted answers');
 a:=pg_temp.import(c,'children',null); perform pg_temp.attach(c,a); perform pg_temp.want(pg_temp.state(c)='review_required []','Attached: '||pg_temp.state(c));
 j:=public.rose_exec_publication_status(c)->'preview'; perform pg_temp.want(j->>'people'='children' and j->>'image_type'='photo','Reviewer sees: '||j::text);
 perform pg_temp.must_fail(format('select pg_temp.checked(%L,%L)',c,'{product_accuracy,authorized_likeness,image_type,claims_and_disclosure,affiliate_attribution}'),'%every check: people_shown%');
 perform pg_temp.become('two'); perform pg_temp.approve(c); perform pg_temp.want(pg_temp.state(c)='ready []','Approved: '||pg_temp.state(c));
 perform pg_temp.want((select not checks ? 'authorized_likeness' and checks->'people_shown'='true' and binding->'likeness'='null' and binding->'artwork'->>'people'='children' from public.rose_exec_reviews where campaign_id=c),'What the review recorded');
 perform pg_temp.publish(c); perform pg_temp.want(pg_temp.site(c)='live','Not live');
 -- Visitors: the same three fields as for any other picture, and no trace of the answer.
 perform pg_temp.want((select array_agg(k order by k) from jsonb_object_keys(pg_temp.public(c)) k)=array['artwork','image_type','shop_url'] and pg_temp.public(c)::text !~* 'child|people','Public answer: '||pg_temp.public(c)::text);
 -- A repeat after a lost reply changes nothing.
 perform public.rose_exec_import_artwork((select object_path from public.rose_exec_assets where id=a),c,null,'Synthetic artwork provenance','photo','children'); perform pg_temp.attach(c,a); perform pg_temp.want(pg_temp.site(c)='live','A repeat changed something');
 perform pg_temp.must_fail(format('select public.rose_exec_import_artwork(%L,%L,null,''Synthetic artwork provenance'',''photo'',''none'')',(select object_path from public.rose_exec_assets where id=a),c),'%provenance differs%');
 -- Taking down works as for any other picture; publishing again too.
 perform public.rose_exec_release_takedown((select id from public.rose_exec_releases where campaign_id=c and state='live')); perform pg_temp.want(pg_temp.public(c) is null,'Still shown'); perform pg_temp.publish(c); perform pg_temp.want(pg_temp.site(c)='live','Not live again');
end $$;
select 'PASS: a real photo of children goes from import to the website without a likeness reference, reviewed by the second administrator; visitors see nothing about it';

do $$ declare c uuid:=pg_temp.camp('CHILDREN refused'); r uuid:=pg_temp.ref(); a uuid; x text; begin
 perform pg_temp.must_fail(format('select pg_temp.import(%L,''children'',null,''ai'')',c),'%only be shown in a real photo%');
 perform pg_temp.must_fail(format('select pg_temp.import(%L,''children'',null,null)',c),'%Choose how the image was made%');
 perform pg_temp.must_fail(format('select pg_temp.import(%L,''children'',%L)',c,r),'%without Amanda has no likeness reference%');
 foreach x in array array['child','Children','children ','other','adult','amanda_children',''] loop perform pg_temp.must_fail(format('select pg_temp.import(%L,%L,null)',c,x),'%Choose who is shown%'); end loop;
 a:=pg_temp.import(c,'children',null,'layout'); perform pg_temp.attach(c,a); perform pg_temp.approve(c); perform pg_temp.publish(c);
 -- Any other way to the same record: the type function, a correction, a direct write.
 perform pg_temp.must_fail(format('select public.rose_exec_set_image_type(%L,''ai'')',a),'%only be shown in a real photo%'); perform pg_temp.want(public.rose_exec_set_image_type(a,'layout')='layout','The older call');
 perform pg_temp.must_fail(format('select pg_temp.correct(%L,''{"image_type":"ai"}'',true)',a),'%only be shown in a real photo%');
 perform pg_temp.must_fail(format('select pg_temp.correct(%L,''{"reference":"%s"}'',true)',a,r),'%without Amanda has no likeness reference%');
 perform pg_temp.want(pg_temp.site(c)='live','A refused change took it down');
 foreach x in array array['photo','ai',null] loop
  perform pg_temp.must_fail(format('insert into public.rose_exec_assets(object_path,kind,campaign_id,source_revision,reference_id,source_note,image_type,people) select %L,''campaign_image'',%L,now(),%s,''Synthetic direct table write'',%L,''children''','direct-'||coalesce(x,'none'),c,case when x='photo' then quote_literal(r) else 'null' end,x),'%'); end loop;
 perform pg_temp.must_fail(format('update public.rose_exec_assets set people=''children'' where id=%L',r),'%');
end $$;
select 'PASS: AI, no image type, a likeness reference and any other word are refused in every way in, and refused changes keep the campaign live';

-- Other adults: without Amanda as above; with Amanda the likeness reference and its check stay.
do $$ declare c uuid; a uuid; r uuid:=pg_temp.ref(); x text; j jsonb; begin
 foreach x in array array['adults','amanda_adults'] loop
  c:=pg_temp.camp('ADULTS '||x); perform pg_temp.must_fail(format('select pg_temp.import(%L,%L,%L,''ai'')',c,x,case when x='adults' then null else r end),'%only be shown in a real photo%');
  perform pg_temp.must_fail(format('select pg_temp.import(%L,%L,%L)',c,x,case when x='adults' then r end),case x when 'adults' then '%without Amanda has no likeness reference%' else '%authorized likeness reference that is not disabled is required%' end);
  a:=pg_temp.import(c,x,case when x='adults' then null else r end,case when x='adults' then 'layout' else 'photo' end); perform pg_temp.attach(c,a);
  perform pg_temp.become('two');
  if x='adults' then perform pg_temp.approve(c);
  else perform pg_temp.must_fail(format('select pg_temp.approve(%L)',c),'%every check: authorized_likeness%'); perform pg_temp.checked(c,array['product_accuracy','people_shown','authorized_likeness','image_type','claims_and_disclosure','affiliate_attribution']); end if;
  perform pg_temp.want((select binding->'artwork'->>'people'=x and checks->'people_shown'='true' and (binding->'likeness'<>'null')=(x='amanda_adults') from public.rose_exec_reviews where campaign_id=c),'What the review recorded');
  perform pg_temp.publish(c); perform pg_temp.want(pg_temp.site(c)='live','Not live');
  perform pg_temp.want((select array_agg(k order by k) from jsonb_object_keys(pg_temp.public(c)) k)=array['artwork','image_type','shop_url'] and pg_temp.public(c)::text !~* 'adult|people','Public answer: '||pg_temp.public(c)::text);
  perform pg_temp.must_fail(format('select public.rose_exec_set_image_type(%L,''ai'')',a),'%only be shown in a real photo%'); perform pg_temp.must_fail(format('select pg_temp.correct(%L,''{"image_type":"ai"}'',true)',a),'%only be shown in a real photo%');
  perform pg_temp.must_fail(format('insert into public.rose_exec_assets(object_path,kind,campaign_id,source_revision,reference_id,source_note,image_type,people) values(%L,''campaign_image'',%L,now(),%L,''Synthetic direct table write'',%L,%L)','direct-'||x,c,case when x='adults' then r end,case when x='adults' then 'photo' else 'ai' end,x),'%'); end loop;
 -- From one to the other: the reference has to be chosen, and goes when Amanda is not there.
 j:=pg_temp.correct(a,'{"people":"adults"}',true); perform pg_temp.want((select people='adults' and reference_id is null from public.rose_exec_assets where id=a) and pg_temp.public(c) is null,'To adults: '||j::text);
 perform pg_temp.must_fail(format('select pg_temp.correct(%L,''{"people":"amanda_adults"}'')',a),'%choose the authorized likeness reference%');
 j:=pg_temp.correct(a,format('{"people":"amanda_adults","reference":"%s"}',r)); j:=pg_temp.correct(a,'{"people":"amanda"}'); perform pg_temp.want((select people='amanda' and reference_id=r from public.rose_exec_assets where id=a),'Reference kept');
end $$;
select 'PASS: other adults with and without Amanda: only real photos and layouts, the likeness reference exactly when Amanda is shown, nothing for visitors';

do $$ declare c uuid:=pg_temp.camp('CHILDREN corrected'); r uuid:=pg_temp.ref(); a uuid; j jsonb; begin
 a:=pg_temp.import(c,'amanda',r); perform pg_temp.attach(c,a); perform public.rose_exec_review_campaign(c,pg_temp.fp(c),'approved','{"product_accuracy":true,"people_shown":true,"authorized_likeness":true,"image_type":true,"claims_and_disclosure":true,"affiliate_attribution":true}','Synthetic combined review evidence only'); perform pg_temp.publish(c);
 j:=pg_temp.correct(a,'{"people":"children"}'); perform pg_temp.want(j->>'changed'='false' and j->'confirm' ? 'CHILDREN corrected' and pg_temp.site(c)='live','A live campaign must be named first: '||j::text);
 j:=pg_temp.correct(a,'{"people":"children"}',true); perform pg_temp.want(j->>'changed'='true' and (select people='children' and reference_id is null from public.rose_exec_assets where id=a) and pg_temp.public(c) is null,'Corrected to children');
 perform pg_temp.must_fail(format('select pg_temp.correct(%L,''{"people":"amanda"}'')',a),'%choose the authorized likeness reference%');
 j:=pg_temp.correct(a,format('{"people":"amanda","reference":"%s"}',r)); perform pg_temp.want(j->>'changed'='true' and (select people='amanda' and reference_id=r from public.rose_exec_assets where id=a),'Back to Amanda');
 a:=pg_temp.import(c,'none',null,'ai'); perform pg_temp.must_fail(format('select pg_temp.correct(%L,''{"people":"children"}'')',a),'%only be shown in a real photo%');
 j:=pg_temp.correct(a,'{"people":"children","image_type":"photo"}'); perform pg_temp.want(j->>'changed'='true','Both at once');
end $$;
select 'PASS: corrections to and from the new answer keep the same rules, and a live campaign only comes down after it was named';

do $$ begin
 perform pg_temp.become('stranger'); perform pg_temp.must_fail('select public.rose_exec_people_shown()','%');
 perform pg_temp.want((select count(*)=0 from public.rose_exec_assets) and (select count(*)=0 from public.rose_exec_events) and (select count(*)=0 from public.rose_exec_reviews),'A stranger reads private records');
end $$;
set role anon;
do $$ declare t text; begin
 perform pg_temp.become('nobody'); perform pg_temp.must_fail('select public.rose_exec_people_shown()','permission denied%');
 foreach t in array array['rose_exec_assets','rose_exec_events','rose_exec_reviews','rose_exec_tasks'] loop perform pg_temp.must_fail('select * from public.'||t,'permission denied%'); end loop;
end $$;
select 'PASS: visitors and signed-in people who are not administrators cannot read the answer or ask which answers exist';
rollback;
