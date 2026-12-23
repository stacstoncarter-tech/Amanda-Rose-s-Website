-- How the campaign image was made, from import to the public answer: every type, missing and invalid types,
-- a correction after approval and while live, direct attempts, and artwork registered before the gate.
-- Everything rolls back; files are synthetic metadata, never real images. Run through tests/db/release.sh.
begin;
\o /dev/null
\ir db/gate-fixture.sql
\ir db/release-fixture.sql
\o
create function pg_temp.art(p_c uuid) returns uuid language sql as $$ select (output->>'asset_id')::uuid from public.rose_exec_tasks where campaign_id=p_c and kind='image' $$;
create function pg_temp.public(p_c uuid) returns jsonb language sql as $$ select public.rose_public_campaign(pg_temp.product(p_c)) $$;
select pg_temp.become('one') \g /dev/null
select set_config('ty.'||t,pg_temp.approved('TYPE QA '||t,t)::text,false) from unnest(array['photo','layout','ai']) t \g /dev/null
select set_config('ty.old',pg_temp.make('TYPE QA old',null)::text,false) \g /dev/null
update storage.objects set metadata=jsonb_build_object('eTag','"'||md5(name)||'"','size',68,'mimetype','image/png') where bucket_id='rose-executive-assets';
update public.shopping_offers set status='published' where name='TYPE QA old';

set session authorization authenticator; set role authenticated;
do $$ declare t text; c uuid; j jsonb; begin
 perform pg_temp.become('one');
 foreach t in array array['photo','layout','ai'] loop c:=current_setting('ty.'||t)::uuid;
  perform pg_temp.want(public.rose_exec_publication_status(c)->'preview'->>'image_type'=t,'The reviewer is not shown '||t);
  perform pg_temp.publish(c); j:=pg_temp.public(c);
  perform pg_temp.want(j->>'image_type'=t and (select count(*)=3 from jsonb_object_keys(j)),'Public answer for '||t||': '||coalesce(j::text,'null'));
 end loop;
end $$;
select 'PASS: each of the three types reaches the reviewer and the public answer unchanged';

do $$ declare c uuid:=current_setting('ty.old')::uuid; s jsonb; bad text; begin
 perform pg_temp.become('one'); s:=public.rose_exec_publication_status(c);
 perform pg_temp.want(s->>'state'='incomplete' and s->'missing'='["image_type"]' and s->>'fingerprint' is null and s->'preview'='null','Untyped artwork: '||s::text);
 perform pg_temp.must_fail(format('select public.rose_exec_review_campaign(%L,%L,''approved'',''{"product_accuracy":true,"authorized_likeness":true,"image_type":true,"claims_and_disclosure":true,"affiliate_attribution":true}'',''Synthetic review of untyped artwork'')',c,repeat('0',64)),'%incomplete%');
 perform pg_temp.must_fail(format('select public.rose_exec_release_prepare(%L,%L)',c,repeat('0',64)),'%');
 foreach bad in array array['','AI','Photo',' photo','real','photo'||chr(10),'ai''--'] loop perform pg_temp.must_fail(format('select public.rose_exec_set_image_type(%L,%L)',pg_temp.art(c),bad),'%Choose how the image was made%'); end loop;
 perform pg_temp.must_fail(format('select public.rose_exec_set_image_type(%L,null)',pg_temp.art(c)),'%Choose how the image was made%');
 perform pg_temp.must_fail('select public.rose_exec_set_image_type(gen_random_uuid(),''ai'')','%Unknown campaign artwork%');
 perform pg_temp.must_fail('select public.rose_exec_set_image_type(null,''ai'')','%Unknown campaign artwork%');
 perform pg_temp.must_fail(format('select public.rose_exec_set_image_type(%L,''photo'')',(select id from public.rose_exec_assets where kind='likeness' limit 1)),'%Unknown campaign artwork%');
 -- Administrators cannot edit the record directly, and a new record cannot carry an invalid type.
 perform pg_temp.must_fail(format('update public.rose_exec_assets set image_type=''ai'' where id=%L',pg_temp.art(c)),'permission denied%');
 perform pg_temp.must_fail(format('insert into public.rose_exec_assets(object_path,kind,campaign_id,source_revision,reference_id,source_note,image_type) select ''campaigns/x'',kind,campaign_id,source_revision,reference_id,source_note,''drawing'' from public.rose_exec_assets where id=%L',pg_temp.art(c)),'%image_type_check%');
 perform pg_temp.must_fail('insert into public.rose_exec_assets(object_path,kind,source_note,image_type) values(''references/x'',''likeness'',''Synthetic likeness with a type'',''photo'')','%image_type_check%');
 -- Recording the type is enough for old artwork: it does not have to be uploaded or attached again.
 perform pg_temp.want(public.rose_exec_set_image_type(pg_temp.art(c),'photo')='photo','Wrong reply');
 perform pg_temp.want((public.rose_exec_publication_status(c)->>'state')='review_required','Old artwork cannot be completed');
 perform pg_temp.review(c); perform pg_temp.publish(c); perform pg_temp.want(pg_temp.public(c)->>'image_type'='photo','Old artwork not public after review');
end $$;
select 'PASS: artwork without a type, or with an invalid one, cannot be reviewed or published; recording it completes old artwork';

do $$ declare c uuid:=current_setting('ty.photo')::uuid; a uuid:=pg_temp.art(current_setting('ty.photo')::uuid); f text; n integer; begin
 perform pg_temp.become('two'); f:=pg_temp.fp(c);
 -- Saying the same thing again changes nothing.
 select count(*) into n from public.rose_exec_events where campaign_id=c;
 perform public.rose_exec_set_image_type(a,'photo');
 perform pg_temp.want(pg_temp.site(c)='live' and pg_temp.fp(c)=f and n=(select count(*) from public.rose_exec_events where campaign_id=c),'Repeating the type changed something');
 -- Correcting it while live hides the campaign at once and takes the approval and the attachment away.
 perform public.rose_exec_set_image_type(a,'ai');
 perform pg_temp.want(pg_temp.public(c) is null and pg_temp.site(c)='lapsed' and not pg_temp.live(c) and pg_temp.label(c)<>'ready','Still live after the correction');
 perform pg_temp.want(public.rose_exec_publication_status(c)->'missing' @> '["image"]' and (select status='queued' and output='{}' from public.rose_exec_tasks where campaign_id=c and kind='quality'),'The artwork does not have to be reviewed again');
 perform pg_temp.want((select count(*)=1 from public.rose_exec_events where campaign_id=c and event='image_type_recorded' and detail like '%photo to ai%ad02%'),'Who corrected what is not recorded');
 -- Changing it back does not bring the approval back, not even after attaching it again.
 perform public.rose_exec_set_image_type(a,'photo'); perform pg_temp.want(pg_temp.public(c) is null and not pg_temp.live(c),'Changing back restored the approval');
 perform public.rose_exec_attach_asset(c,a,'Synthetic visual inspection only');
 perform pg_temp.want(pg_temp.public(c) is null and not pg_temp.live(c) and public.rose_exec_publication_status(c)->>'state'='review_outdated','Attaching again restored the approval');
 perform pg_temp.review(c); perform pg_temp.want(pg_temp.live(c) and pg_temp.public(c) is null,'A new review published by itself');
 perform pg_temp.publish(c); perform pg_temp.want(pg_temp.public(c)->>'image_type'='photo','Not public after a new review and Publish');
end $$;
-- Corrected between Publish step 1 and step 2, and between display and approval.
do $$ declare c uuid:=current_setting('ty.layout')::uuid; a uuid:=pg_temp.art(current_setting('ty.layout')::uuid); f text; j jsonb; begin
 perform pg_temp.become('one'); perform public.rose_exec_release_takedown((public.rose_exec_publication_status(c)->'publication'->>'release_id')::uuid);
 f:=pg_temp.fp(c); j:=public.rose_exec_release_prepare(c,f); perform pg_temp.upload(j); perform public.rose_exec_set_image_type(a,'ai');
 perform pg_temp.must_fail(format('select public.rose_exec_release_publish(%L,%L)',j->>'release_id',f),'%');
 perform public.rose_exec_attach_asset(c,a,'Synthetic visual inspection only'); f:=pg_temp.fp(c);
 perform public.rose_exec_set_image_type(a,'photo'); perform public.rose_exec_attach_asset(c,a,'Synthetic visual inspection only');
 perform pg_temp.must_fail(format('select public.rose_exec_review_campaign(%L,%L,''approved'',''{"product_accuracy":true,"authorized_likeness":true,"image_type":true,"claims_and_disclosure":true,"affiliate_attribution":true}'',''Synthetic review of a corrected type'')',c,f),'%changed since%');
 perform pg_temp.want(pg_temp.public(c) is null,'Public with a type nobody approved');
end $$;
select 'PASS: correcting the type cancels approval at once, also while live or half published, and changing it back does not restore it';

-- Only a signed-in administrator records a type. Nobody else learns anything beyond the public answer.
do $$ begin perform pg_temp.become('stranger'); perform pg_temp.must_fail(format('select public.rose_exec_set_image_type(%L,''ai'')',(select gen_random_uuid())),'%signed-in administrator%'); end $$;
reset role; set role service_role;
do $$ begin perform pg_temp.become('nobody'); perform pg_temp.must_fail('select public.rose_exec_set_image_type(gen_random_uuid(),''ai'')','permission denied%'); end $$;
reset role; reset session authorization;
do $$ begin perform pg_temp.must_fail('select public.rose_exec_set_image_type(gen_random_uuid(),''ai'')','%signed-in administrator%'); end $$;
set session authorization authenticator; set role anon;
do $$ declare c uuid:=current_setting('ty.ai')::uuid; begin
 perform pg_temp.must_fail('select public.rose_exec_set_image_type(gen_random_uuid(),''ai'')','permission denied%');
 perform pg_temp.must_fail('select image_type from public.rose_exec_assets','permission denied%');
end $$;
reset role; reset session authorization;
select 'PASS: only a signed-in administrator records a type; the worker, strangers and visitors cannot';

-- Even an owner who edits the record directly cannot publish a type nobody approved.
do $$ declare c uuid:=current_setting('ty.ai')::uuid; a uuid:=pg_temp.art(current_setting('ty.ai')::uuid); t text; begin
 perform pg_temp.become('one'); perform pg_temp.want(pg_temp.public(c)->>'image_type'='ai','Not public before');
 foreach t in array array['photo','layout',null] loop update public.rose_exec_assets set image_type=t where id=a; perform pg_temp.want(pg_temp.public(c) is null,'Public with '||coalesce(t,'no type')); end loop;
 perform pg_temp.must_fail(format('update public.rose_exec_assets set image_type=''other'' where id=%L',a),'%image_type_check%');
 update public.rose_exec_assets set image_type='ai' where id=a; perform pg_temp.want(pg_temp.public(c) is not null,'Restoring did not resume');
 alter table public.rose_exec_assets drop constraint rose_exec_assets_image_type_check;
 update public.rose_exec_assets set image_type='other' where id=a; perform pg_temp.want(pg_temp.public(c) is null and pg_temp.fp(c) is null,'An invalid type without its constraint');
end $$;
select 'PASS: a type edited or damaged directly in the table shows no campaign';

-- The worker no longer writes that an image was generated, but still asks for the truth.
do $$ declare c uuid; begin
 c:=pg_temp.make('TYPE QA words');
 perform pg_temp.want(not exists(select 1 from public.rose_exec_tasks where campaign_id=c and kind='copy' and output::text ~* 'generated|illustration') and exists(select 1 from public.rose_exec_tasks where campaign_id=c and kind='copy' and output->>'caption' like 'Discover % Affiliate disclosure: Amanda may earn a commission if you purchase through an affiliate link.'),'Caption');
 perform pg_temp.want(exists(select 1 from public.rose_exec_tasks where campaign_id=c and kind='creative' and output->>'requirements' like '%real photo%made or changed with AI%do not imply actual use%'),'Brief');
end $$;
select 'PASS: new captions do not call every image generated and keep the affiliate disclosure';
rollback;
