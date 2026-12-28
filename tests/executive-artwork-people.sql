-- Who is shown on the artwork, corrections, references and their effect on approvals and the website.
-- Everything rolls back; files are synthetic metadata, never real images. Run through tests/db/artwork-people.sh.
begin;
\o /dev/null
\ir db/gate-fixture.sql
\ir db/release-fixture.sql
\o
create function pg_temp.art(p_c uuid) returns uuid language sql as $$ select (output->>'asset_id')::uuid from public.rose_exec_tasks where campaign_id=p_c and kind='image' $$;
create function pg_temp.public(p_c uuid) returns jsonb language sql as $$ select public.rose_public_campaign(pg_temp.product(p_c)) $$;
create function pg_temp.state(p_c uuid) returns text language sql as $$ select (s->>'state')||' '||(s->>'missing') from (select public.rose_exec_publication_status(p_c) s) x $$;
create function pg_temp.file(p_name text) returns void language sql as $$ insert into storage.objects(bucket_id,name,metadata) values('rose-executive-assets',p_name,jsonb_build_object('eTag','"'||md5(p_name)||'"','size',68,'mimetype','image/png')) $$;
create function pg_temp.ref(p_note text default 'Synthetic likeness authorization') returns uuid language plpgsql as $$ declare f text:='references/'||gen_random_uuid()||'.png'; begin
 perform pg_temp.file(f); return public.rose_exec_register_asset(f,'likeness',null,null,p_note); end $$;
-- A published product with a ShopMy link and no artwork.
create function pg_temp.camp(p_name text) returns uuid language plpgsql as $$ declare p uuid; c uuid; begin
 insert into public.shopping_offers(name,category,url,image,description,status) values(p_name,'fashion','https://example.com/'||gen_random_uuid(),'https://example.com/i.png','QA only','published') returning id into p;
 c:=public.rose_exec_enqueue(p); update public.rose_exec_tasks set status='done',output='{"caption":"Synthetic caption. Affiliate disclosure: Amanda may earn a commission."}' where campaign_id=c and kind in ('creative','copy');
 perform public.rose_exec_attach_affiliate(c,'https://go.shopmy.us/p/TEST-FIXTURE','Synthetic attribution; never a live link'); return c; end $$;
create function pg_temp.import(p_c uuid,p_people text,p_ref uuid,p_type text default 'photo',p_note text default 'Synthetic artwork provenance') returns uuid language plpgsql as $$ declare f text:='campaigns/'||p_c||'/'||gen_random_uuid()||'.png'; begin
 perform pg_temp.file(f); return public.rose_exec_import_artwork(f,p_c,p_ref,p_note,p_type,p_people); end $$;
create function pg_temp.attach(p_c uuid,p_a uuid) returns void language sql as $$ select public.rose_exec_attach_asset(p_c,p_a,'Synthetic visual inspection only') $$;
create function pg_temp.checked(p_c uuid,p_checks text[]) returns jsonb language sql as $$ select public.rose_exec_review_campaign(p_c,pg_temp.fp(p_c),'approved',(select jsonb_object_agg(k,true) from unnest(p_checks) k),'Synthetic combined review evidence only') $$;
create function pg_temp.approve(p_c uuid) returns jsonb language sql as $$ select pg_temp.checked(p_c,array['product_accuracy','image_type','claims_and_disclosure','affiliate_attribution','people_shown']
 ||case when public.rose_exec_publication_status(p_c)->'preview'->>'people'='amanda' then array['authorized_likeness'] else '{}' end) $$;
create function pg_temp.seen(p_a uuid) returns jsonb language sql as $$ select jsonb_build_object('note',source_note,'image_type',image_type,'people',people,'reference',reference_id) from public.rose_exec_assets where id=p_a $$;
create function pg_temp.correct(p_a uuid,p_change text,p_live boolean default false) returns jsonb language sql as $$ select public.rose_exec_correct_artwork(p_a,pg_temp.seen(p_a),p_change::jsonb,p_live) $$;
create function pg_temp.logged(p_a uuid,p_like text) returns boolean language sql as $$ select exists(select 1 from public.rose_exec_events where event in ('artwork_corrected','reference_use_changed') and detail like '%'||p_a||'%' and detail like p_like) $$;
insert into storage.objects(bucket_id,name,metadata) values('rose-executive-assets','references/00000000-0000-4000-8000-0000000000ff.png','{"eTag":"x"}') \g /dev/null
set session authorization authenticator; set role authenticated;
select pg_temp.become('one') \g /dev/null

do $$ declare c uuid:=pg_temp.camp('PEOPLE none'); a uuid; j jsonb; n integer; f text; begin
 perform pg_temp.want(pg_temp.state(c)='incomplete ["image"]','Start: '||pg_temp.state(c));
 a:=pg_temp.import(c,'none',null); perform pg_temp.want(pg_temp.state(c)='incomplete ["image"]','Imported is not attached: '||pg_temp.state(c));
 perform pg_temp.attach(c,a); perform pg_temp.want(pg_temp.state(c)='review_required []','Attached: '||pg_temp.state(c));
 j:=public.rose_exec_publication_status(c)->'preview'; perform pg_temp.want(j->>'people'='none' and j->>'image_type'='photo','Reviewer sees: '||j::text);
 perform pg_temp.must_fail(format('select pg_temp.checked(%L,%L)',c,'{product_accuracy,authorized_likeness,image_type,claims_and_disclosure,affiliate_attribution}'),'%every check: people_shown%');
 perform pg_temp.must_fail(format('select pg_temp.checked(%L,%L)',c,'{people_shown,image_type,claims_and_disclosure,affiliate_attribution}'),'%every check: product_accuracy%');
 perform pg_temp.approve(c); perform pg_temp.want(pg_temp.state(c)='ready []','Approved: '||pg_temp.state(c));
 perform pg_temp.want((select not checks ? 'authorized_likeness' and checks->'people_shown'='true' and binding->'likeness'='null' from public.rose_exec_reviews where campaign_id=c),'The likeness question was recorded although nobody is shown');
 perform pg_temp.publish(c); perform pg_temp.want(pg_temp.public(c)->>'image_type'='photo' and not pg_temp.public(c) ? 'people','Public answer');
 -- Repeats after a lost reply: no second record, no lost approval.
 select count(*) into n from public.rose_exec_events where campaign_id=c; f:=pg_temp.fp(c);
 perform public.rose_exec_import_artwork((select object_path from public.rose_exec_assets where id=a),c,null,'Synthetic artwork provenance','photo','none'); perform pg_temp.attach(c,a);
 perform public.rose_exec_attach_affiliate(c,'https://go.shopmy.us/p/TEST-FIXTURE','Synthetic attribution; never a live link');
 perform pg_temp.want(pg_temp.site(c)='live' and pg_temp.fp(c)=f and n=(select count(*) from public.rose_exec_events where campaign_id=c) and (select count(*)=1 from public.rose_exec_assets where campaign_id=c),'A repeat changed something');
 perform pg_temp.must_fail(format('select public.rose_exec_import_artwork(%L,%L,null,''Synthetic artwork provenance'',''ai'',''none'')',(select object_path from public.rose_exec_assets where id=a),c),'%provenance differs%');
end $$;
select 'PASS: product-only artwork goes from import to the website without a likeness reference, and repeats change nothing';

do $$ declare c uuid:=pg_temp.camp('PEOPLE amanda'); r uuid:=pg_temp.ref(); a uuid; begin
 perform pg_temp.must_fail(format('select pg_temp.import(%L,''amanda'',null)',c),'%likeness reference%');
 perform pg_temp.must_fail(format('select pg_temp.import(%L,''none'',%L)',c,r),'%has no likeness reference%');
 a:=pg_temp.import(c,'amanda',r,'ai'); perform pg_temp.attach(c,a);
 perform pg_temp.must_fail(format('select pg_temp.checked(%L,%L)',c,'{product_accuracy,people_shown,image_type,claims_and_disclosure,affiliate_attribution}'),'%every check: authorized_likeness%');
 perform pg_temp.approve(c); perform pg_temp.want(pg_temp.state(c)='ready []' and (select binding->'likeness'->>'asset'=r::text and binding->'artwork'->>'people'='amanda' from public.rose_exec_reviews where campaign_id=c),'Not approved');
end $$;
select 'PASS: with Amanda shown the reference and the likeness check stay required';

do $$ declare c uuid:=pg_temp.camp('PEOPLE wrong'); bad text; r uuid:=pg_temp.ref(); f text; a uuid; begin
 foreach bad in array array['','None','someone','another','amanda ','none,amanda'] loop
  perform pg_temp.must_fail(format('select pg_temp.import(%L,%L,null)',c,bad),'%anyone else cannot be used%'); perform pg_temp.must_fail(format('select pg_temp.import(%L,%L,%L)',c,bad,r),'%anyone else cannot be used%'); end loop;
 perform pg_temp.must_fail(format('select pg_temp.import(%L,null,null)',c),'%anyone else cannot be used%');
 perform pg_temp.must_fail(format('select pg_temp.import(%L,''none'',null,''drawing'')',c),'%how the image was made%'); perform pg_temp.must_fail(format('select pg_temp.import(%L,''none'',null,null)',c),'%how the image was made%');
 perform pg_temp.must_fail(format('select pg_temp.import(%L,''none'',null,''photo'',''my      own      photo'')',c),'%readable characters%');
 perform pg_temp.must_fail(format('select public.rose_exec_import_artwork(''references/00000000-0000-4000-8000-0000000000ff.png'',%L,null,''Synthetic artwork provenance'',''photo'',''none'')',c),'%Invalid campaign file path%');
 perform pg_temp.must_fail(format('select public.rose_exec_import_artwork(''campaigns/%s/00000000-0000-4000-8000-000000000001.png'',%L,null,''Synthetic artwork provenance'',''photo'',''none'')',c,c),'%Private upload not found%');
 -- A record written around the functions: the table refuses contradictions, and the gate the rest.
 f:='campaigns/'||c||'/direct.png'; perform pg_temp.file(f);
 perform pg_temp.must_fail(format('insert into public.rose_exec_assets(object_path,kind,campaign_id,source_revision,reference_id,source_note,people) select %L,''campaign_image'',id,(product->>''source_updated_at'')::timestamptz,%L,''Synthetic artwork provenance'',''none'' from public.rose_exec_campaigns where id=%L',f,r,c),'%people_check%');
 perform pg_temp.must_fail(format('insert into public.rose_exec_assets(object_path,kind,campaign_id,source_revision,source_note,people) select %L,''campaign_image'',id,(product->>''source_updated_at'')::timestamptz,''Synthetic artwork provenance'',''other'' from public.rose_exec_campaigns where id=%L',f,c),'%people_check%');
 perform pg_temp.must_fail('insert into public.rose_exec_assets(object_path,kind,source_note,people) values(''references/x'',''likeness'',''Synthetic likeness authorization'',''none'')','%people_check%');
 insert into public.rose_exec_assets(object_path,kind,campaign_id,source_revision,source_note,image_type) select f,'campaign_image',id,(product->>'source_updated_at')::timestamptz,'Synthetic artwork provenance','photo' from public.rose_exec_campaigns where id=c returning id into a;
 perform pg_temp.must_fail(format('select pg_temp.attach(%L,%L)',c,a),'%Likeness reference missing%');
 update public.rose_exec_tasks set status='done',output=jsonb_build_object('asset_id',a,'evidence','Synthetic visual inspection only') where campaign_id=c and kind='image';
 perform pg_temp.want(pg_temp.state(c)='incomplete ["evidence"]' and pg_temp.fp(c) is null,'No answer and no reference was accepted: '||pg_temp.state(c));
 perform pg_temp.must_fail(format('update public.rose_exec_assets set people=''none'' where id=%L',a),'permission denied%'); perform pg_temp.must_fail(format('delete from public.rose_exec_assets where id=%L',a),'permission denied%');
end $$;
select 'PASS: a missing, invalid or contradictory answer is refused, also when written directly';

do $$ declare c uuid:=pg_temp.camp('PEOPLE old rule'); r uuid:=pg_temp.ref(); f text; a uuid; begin
 f:='campaigns/'||c||'/'||gen_random_uuid()||'.png'; perform pg_temp.file(f);
 perform pg_temp.must_fail(format('select public.rose_exec_register_asset(%L,''campaign_image'',%L,null,''Synthetic artwork provenance'')',f,c),'%likeness reference is required%');
 perform pg_temp.must_fail(format('select public.rose_exec_register_asset(%L,''campaign_image'',%L,%L,''my      own      photo'')',f,c,r),'%readable characters%');
 a:=public.rose_exec_register_asset(f,'campaign_image',c,r,'Synthetic artwork provenance'); perform public.rose_exec_set_image_type(a,'photo'); perform pg_temp.attach(c,a);
 perform pg_temp.want(public.rose_exec_publication_status(c)->'preview'->'people'='null','An answer was invented');
 perform pg_temp.review(c); perform pg_temp.want(pg_temp.state(c)='ready []','Old approval no longer works');
 -- Recording the answer later: product-only drops the link, voids the approval, and needs a new look.
 perform pg_temp.want(pg_temp.correct(a,'{"people":"none"}')='{"changed":true,"attach_again":true,"review_again":true}','Reply');
 perform pg_temp.want(pg_temp.state(c)='incomplete ["image"]' and (select reference_id is null from public.rose_exec_assets where id=a) and pg_temp.logged(a,'%Before: {"people": null, "reference": "'||r||'"} After: {"people": "none", "reference": null}%'),'Not recorded: '||pg_temp.state(c));
 perform pg_temp.attach(c,a); perform pg_temp.want(pg_temp.state(c)='review_outdated []','Old approval counts again: '||pg_temp.state(c));
 perform pg_temp.approve(c); perform pg_temp.want(pg_temp.state(c)='ready []','Cannot be finished');
end $$;
select 'PASS: artwork without an answer keeps the earlier rule, and recording the answer needs a new review';

do $$ declare c uuid:=pg_temp.camp('PEOPLE live'); d uuid:=pg_temp.camp('PEOPLE live two'); r uuid:=pg_temp.ref(); r2 uuid:=pg_temp.ref('Synthetic second likeness'); a uuid; b uuid; j jsonb; f text; n integer; change text; begin
 a:=pg_temp.import(c,'amanda',r); b:=pg_temp.import(d,'amanda',r); perform pg_temp.attach(c,a); perform pg_temp.attach(d,b); perform pg_temp.approve(c); perform pg_temp.approve(d); perform pg_temp.publish(c);
 f:=pg_temp.fp(c); select count(*) into n from public.rose_exec_events;
 foreach change in array array['{"note":"Synthetic corrected provenance"}','{"image_type":"layout"}','{"people":"none"}',format('{"reference":%s}',to_jsonb(r2)),'{"reference":null}'] loop
  j:=pg_temp.correct(a,change); perform pg_temp.want(j='{"changed":false,"confirm":["PEOPLE live"]}' and pg_temp.site(c)='live' and pg_temp.fp(c)=f,'Not asked first: '||change||' '||j::text); end loop;
 j:=pg_temp.correct(r,'{"note":"Synthetic corrected permission"}'); perform pg_temp.want(j='{"changed":false,"confirm":["PEOPLE live"]}','Reference note: '||j::text);
 perform pg_temp.want(n=(select count(*) from public.rose_exec_events),'Asking was logged as a change');
 perform pg_temp.want(pg_temp.correct(a,'{"image_type":"photo","people":"amanda"}')='{"changed":false}','Same values');
 j:=pg_temp.correct(r,'{"note":"  Synthetic corrected permission\n"}',true); perform pg_temp.want(j='{"changed":true,"attach_again":false,"review_again":true}','Reference note confirmed: '||j::text);
 perform pg_temp.want(pg_temp.public(c) is null and pg_temp.site(c)='lapsed' and pg_temp.state(c)='review_outdated []' and pg_temp.state(d)='review_outdated []' and pg_temp.label(c)='queued' and pg_temp.label(d)='queued','Still approved: '||pg_temp.site(c)||pg_temp.state(c)||pg_temp.state(d));
 perform pg_temp.want((select count(distinct campaign_id)=2 from public.rose_exec_events where event='artwork_corrected' and campaign_id in (c,d) and detail like 'likeness '||r||'%ad01%Before: {"note": "Synthetic likeness authorization"} After: {"note": "Synthetic corrected permission"}%'),'Old value not logged for both campaigns');
 -- Writing the old text back does not bring the approval back: the review result was emptied.
 perform pg_temp.correct(r,'{"note":"Synthetic likeness authorization"}',true); perform pg_temp.want(not pg_temp.live(c) and pg_temp.public(c) is null,'The approval came back');
 -- Replace the reference, then unlink it.
 perform pg_temp.approve(d); perform pg_temp.want(pg_temp.correct(b,format('{"reference":%s}',to_jsonb(r2)))->>'attach_again'='true' and pg_temp.state(d)='incomplete ["image"]','Replacing');
 perform pg_temp.attach(d,b); perform pg_temp.approve(d); perform pg_temp.want((public.rose_exec_publication_status(d)->>'ready')::boolean,'Replaced reference unusable');
 perform pg_temp.correct(b,'{"reference":null}'); perform pg_temp.want(pg_temp.state(d)='incomplete ["image"]','Unlinking'); perform pg_temp.must_fail(format('select pg_temp.attach(%L,%L)',d,b),'%Likeness reference missing%');
 perform pg_temp.want((select count(*)=4 from storage.objects o join public.rose_exec_assets x on x.object_path=o.name where x.id in (a,b,r,r2)),'A record or file is gone');
end $$;
select 'PASS: corrections warn before a published campaign comes down, cancel approvals, and log the old value';

do $$ declare c uuid:=pg_temp.camp('PEOPLE disabled'); d uuid:=pg_temp.camp('PEOPLE disabled two'); r uuid:=pg_temp.ref(); r2 uuid:=pg_temp.ref('Synthetic second likeness'); a uuid; b uuid; begin
 a:=pg_temp.import(c,'amanda',r); b:=pg_temp.import(d,'amanda',r); perform pg_temp.attach(c,a); perform pg_temp.approve(c); perform pg_temp.publish(c);
 perform pg_temp.want(public.rose_exec_set_reference_use(r,false)='{"changed":true,"used_by":2}' and public.rose_exec_set_reference_use(r,false)='{"changed":false,"used_by":2}','Reply');
 perform pg_temp.want(pg_temp.site(c)='live' and pg_temp.public(c) is not null,'Disabling took a published campaign down');
 perform pg_temp.must_fail(format('select pg_temp.import(%L,''amanda'',%L)',d,r),'%not disabled%'); perform pg_temp.must_fail(format('select pg_temp.attach(%L,%L)',d,b),'%disabled for new use%');
 perform pg_temp.correct(b,format('{"reference":%s}',to_jsonb(r2))); perform pg_temp.must_fail(format('select pg_temp.correct(%L,%L)',b,format('{"reference":%s}',to_jsonb(r))),'%cannot be used%');
 -- Once the old approval is cancelled, the disabled reference cannot support a new one.
 perform pg_temp.correct(a,'{"note":"Synthetic corrected provenance"}',true); perform pg_temp.want(pg_temp.state(c)='incomplete ["reference_disabled"]' and pg_temp.fp(c) is null,'Disabled: '||pg_temp.state(c));
 perform pg_temp.must_fail(format('select public.rose_exec_review_campaign(%L,public.rose_exec_binding_fingerprint(''{}''),''approved'',''{}'',''Synthetic combined review evidence only'')',c),'%');
 perform public.rose_exec_set_reference_use(r,true); perform pg_temp.want(pg_temp.state(c)='review_outdated []' and pg_temp.logged(r,'%allowed to disabled for new use%2 artwork%') and pg_temp.logged(r,'%disabled since%to allowed%'),'Allowing again: '||pg_temp.state(c));
 perform pg_temp.must_fail(format('select public.rose_exec_set_reference_use(%L,false)',a),'%Unknown reference%'); perform pg_temp.must_fail(format('select public.rose_exec_set_reference_use(%L,null)',r),'%Choose whether%');
end $$;
select 'PASS: a disabled reference is refused for new use and new approvals, and keeps what was approved';

do $$ declare c uuid:=pg_temp.camp('PEOPLE refused'); r uuid:=pg_temp.ref(); a uuid:=pg_temp.import(c,'amanda',r); old jsonb:=pg_temp.seen(a); who text; n integer; begin
 perform pg_temp.become('two'); perform pg_temp.correct(a,'{"note":"Synthetic note by the second"}'); perform pg_temp.become('one'); select count(*) into n from public.rose_exec_events;
 perform pg_temp.must_fail(format('select public.rose_exec_correct_artwork(%L,%L,''{"note":"Synthetic note by the first one"}'')',a,old),'%changed after you opened it%');
 perform pg_temp.must_fail(format('select public.rose_exec_correct_artwork(%L,null,''{"note":"Synthetic note by the first one"}'')',a),'%changed after you opened it%');
 -- The first administrator repeating what is already stored is told so, not refused.
 perform pg_temp.want(public.rose_exec_correct_artwork(a,old,'{"note":"Synthetic note by the second"}')='{"changed":false}','Repeat');
 perform pg_temp.must_fail(format('select pg_temp.correct(%L,''{"note":"too short"}'')',a),'%readable%'); perform pg_temp.must_fail(format('select pg_temp.correct(%L,''{"note":null}'')',a),'%readable%');
 perform pg_temp.must_fail(format('select pg_temp.correct(%L,''{"image_type":null}'')',a),'%how the image was made%'); perform pg_temp.must_fail(format('select pg_temp.correct(%L,''{"people":null}'')',a),'%anyone else%'); perform pg_temp.must_fail(format('select pg_temp.correct(%L,''{"people":"friend"}'')',a),'%anyone else%');
 perform pg_temp.must_fail(format('select pg_temp.correct(%L,''{"object_path":"x"}'')',a),'%Nothing to correct%'); perform pg_temp.must_fail(format('select pg_temp.correct(%L,''{}'')',a),'%Nothing to correct%'); perform pg_temp.must_fail(format('select pg_temp.correct(%L,''[]'')',a),'%Nothing to correct%');
 perform pg_temp.must_fail(format('select pg_temp.correct(%L,''{"reference":"not a reference"}'')',a),'%cannot be used%'); perform pg_temp.must_fail(format('select pg_temp.correct(%L,%L)',a,jsonb_build_object('reference',a)),'%cannot be used%');
 perform pg_temp.must_fail(format('select pg_temp.correct(%L,''{"people":"none"}'')',r),'%Only the note%'); perform pg_temp.must_fail(format('select pg_temp.correct(%L,''{"image_type":"ai"}'')',r),'%Only the note%');
 perform pg_temp.must_fail('select public.rose_exec_correct_artwork(gen_random_uuid(),''{}'',''{"note":"x"}'')','%Unknown artwork%');
 perform pg_temp.correct(a,'{"people":"none"}'); perform pg_temp.must_fail(format('select pg_temp.correct(%L,''{"people":"amanda"}'')',a),'%choose the authorized likeness%'); perform pg_temp.correct(a,format('{"people":"amanda","reference":%s}',to_jsonb(r)));
 foreach who in array array['stranger','nobody'] loop perform pg_temp.become(who); -- not an administrator, or no user
  perform pg_temp.must_fail(format('select public.rose_exec_correct_artwork(%L,''{}'',''{"note":"Synthetic note by a stranger"}'',true)',a),'%signed-in administrator%'); perform pg_temp.must_fail(format('select public.rose_exec_set_reference_use(%L,false)',r),'%signed-in administrator%');
  perform pg_temp.must_fail(format('select public.rose_exec_import_artwork(''campaigns/x.png'',%L,null,''Synthetic artwork provenance'',''photo'',''none'')',c),'%administrator access required%'); end loop;
end $$;
set role anon;
select pg_temp.must_fail('select public.rose_exec_correct_artwork(null,null,null)','permission denied%'),pg_temp.must_fail('select public.rose_exec_set_reference_use(null,false)','permission denied%'),pg_temp.must_fail('select public.rose_exec_import_artwork(null,null,null,null,null,null)','permission denied%'),pg_temp.must_fail('select people from public.rose_exec_assets','permission denied%') \g /dev/null
set role authenticated;
select 'PASS: stale, invalid and unauthorized corrections are refused';

-- The product changes, evidence is lost, or a step is repeated.
do $$ declare c uuid; a uuid; begin
 perform pg_temp.become('one'); c:=pg_temp.camp('PEOPLE transitions'); perform pg_temp.must_fail(format('select pg_temp.publish(%L)',c),'%');
 a:=pg_temp.import(c,'none',null); perform pg_temp.must_fail(format('select pg_temp.approve(%L)',c),'%incomplete%'); perform pg_temp.attach(c,a); perform pg_temp.approve(c);
 update public.shopping_offers set description='Synthetic, edited after approval' where id=pg_temp.product(c);
 perform pg_temp.want(pg_temp.state(c)='incomplete ["product"]','Edited product: '||pg_temp.state(c)); perform pg_temp.must_fail(format('select pg_temp.attach(%L,%L)',c,a),'%Product details changed%');
 perform public.rose_exec_enqueue(pg_temp.product(c)); perform pg_temp.want(not pg_temp.live(c),'Stale approval'); perform pg_temp.must_fail(format('select pg_temp.attach(%L,%L)',c,a),'%Current campaign image not found%');
end $$;
reset role; reset session authorization;
do $$ declare c uuid; a uuid; r uuid; begin
 perform pg_temp.become('one'); r:=pg_temp.ref(); c:=pg_temp.camp('PEOPLE file gone'); a:=pg_temp.import(c,'amanda',r); perform pg_temp.attach(c,a); perform pg_temp.approve(c); perform public.rose_exec_tick();
 perform pg_temp.want(pg_temp.label(c)='ready','Not ready before'); delete from storage.objects where name=(select object_path from public.rose_exec_assets where id=r);
 perform pg_temp.want(pg_temp.state(c)='incomplete ["evidence"]','Lost reference file: '||pg_temp.state(c)); perform public.rose_exec_tick(); perform pg_temp.want(pg_temp.label(c)<>'ready','Label stays ready');
end $$;
select 'PASS: an edited product, a lost file and steps out of order stop the campaign';
rollback;
