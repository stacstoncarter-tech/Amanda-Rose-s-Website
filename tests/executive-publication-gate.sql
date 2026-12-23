-- Combined review and readiness acceptance. Everything rolls back; fixtures are synthetic metadata,
-- not real images or attribution. Requires executive_publication_gate.sql and one existing administrator.
begin;
set local lock_timeout='3s';
select set_config('rose_qa.admin',(select user_id::text from public.shop_admins order by user_id limit 1),true) is not null as admin_found;
select set_config('request.jwt.claim.sub',current_setting('rose_qa.admin'),true) is not null as signed_in;
-- must_fail runs SQL that has to be rejected with an expected message.
create function pg_temp.must_fail(p_sql text,p_like text) returns void language plpgsql as $$
declare m text; begin
 begin execute p_sql; exception when others then m:=sqlerrm; end;
 if m is null then raise exception 'Accepted but should fail: %',p_sql; end if;
 if m not ilike p_like then raise exception 'Wrong rejection "%" for %',m,p_sql; end if;
end $$;
do $$ declare p uuid; c uuid; begin
 insert into public.shopping_offers(name,category,url,image,description,status)
  values('EXEC GATE QA garment','fashion','https://example.com/gate-qa?variant=1','https://example.com/gate.png','QA only','draft') returning id into p;
 c:=public.rose_exec_enqueue(p); perform public.rose_exec_tick();
 perform set_config('rose_qa.p',p::text,true); perform set_config('rose_qa.c',c::text,true);
 insert into storage.objects(bucket_id,name,metadata) values
 ('rose-executive-assets','references/00000000-0000-4000-8000-0000000000a1.png','{"mimetype":"image/png","size":68,"eTag":"ref-1"}'),
 ('rose-executive-assets','campaigns/'||c||'/00000000-0000-4000-8000-0000000000a2.png','{"mimetype":"image/png","size":68,"eTag":"art-1"}'),
 ('rose-executive-assets','campaigns/'||c||'/00000000-0000-4000-8000-0000000000a3.png','{"mimetype":"image/png","size":68,"eTag":"art-2"}');
end $$;
set local role authenticated;
do $$
declare c uuid:=current_setting('rose_qa.c')::uuid; r uuid; a uuid; a2 uuid; s jsonb; old text; ok jsonb:='{"product_accuracy":true,"authorized_likeness":true,"image_type":true,"claims_and_disclosure":true,"affiliate_attribution":true}';
 note text:='Synthetic combined review evidence only'; call text;
begin
 s:=public.rose_exec_publication_status(c);
 if s->>'state'<>'incomplete' or (s->>'ready')::boolean or not (s->'missing' ? 'image') then raise exception 'Incomplete status wrong: %',s; end if;
 perform pg_temp.must_fail(format('select public.rose_exec_review_campaign(%L,%L,''approved'',%L,%L)',c,repeat('0',64),ok,note),'%incomplete%');
 perform pg_temp.must_fail(format('select public.rose_exec_record_output(%L,''image'',''https://example.com/a.jpg'',%L)',c,note),'%private campaign artwork%');
 perform pg_temp.must_fail(format('select public.rose_exec_record_output(%L,''quality'',null,%L)',c,note),'%combined review%');
 r:=public.rose_exec_register_asset('references/00000000-0000-4000-8000-0000000000a1.png','likeness',null,null,'Synthetic likeness authorization');
 a:=public.rose_exec_register_asset('campaigns/'||c||'/00000000-0000-4000-8000-0000000000a2.png','campaign_image',c,r,'Synthetic artwork provenance one');
 a2:=public.rose_exec_register_asset('campaigns/'||c||'/00000000-0000-4000-8000-0000000000a3.png','campaign_image',c,r,'Synthetic artwork provenance two');
 perform public.rose_exec_attach_asset(c,a,'Synthetic visual inspection only');
 -- Artwork without a recorded type, like everything registered before the gate, cannot be reviewed.
 perform public.rose_exec_record_output(c,'affiliate','https://go.shopmy.us/p/TEST-FIXTURE','Synthetic attribution; never a live link');
 perform public.rose_exec_tick();
 s:=public.rose_exec_publication_status(c);
 if s->>'state'<>'incomplete' or s->'missing'<>'["image_type"]' or s->>'fingerprint' is not null then raise exception 'Untyped artwork: %',s; end if;
 perform pg_temp.must_fail(format('select public.rose_exec_review_campaign(%L,null,''approved'',%L,%L)',c,ok,note),'%incomplete%');
 perform public.rose_exec_set_image_type(a,'layout'); perform public.rose_exec_set_image_type(a2,'layout'); s:=public.rose_exec_publication_status(c);
 if s->'preview'->>'image_type'<>'layout' then raise exception 'Type not shown to the reviewer: %',s; end if;
 if s->>'state'<>'review_required' or (s->>'ready')::boolean then raise exception 'Evidence alone must require review: %',s; end if;
 if s->'preview'->>'retailer_url'<>'https://example.com/gate-qa?variant=1' or s->'preview'->>'affiliate_url'<>'https://go.shopmy.us/p/TEST-FIXTURE' or (s->'publication'->>'available')::boolean then raise exception 'Preview contract wrong: %',s; end if;
 -- Direct administrator writes cannot forge readiness or a review.
 perform pg_temp.must_fail(format('update public.rose_exec_campaigns set status=''ready'' where id=%L',c),'%approved combined review%');
 perform pg_temp.must_fail(format('update public.rose_exec_tasks set status=''done'',output=''{"decision":"approved"}'' where campaign_id=%L and kind=''quality''',c),'%approved combined review%');
 perform pg_temp.must_fail(format('update public.rose_exec_tasks set status=''done'' where campaign_id=%L and kind=''distribution''',c),'%publishing adapter%');
 perform pg_temp.must_fail(format('insert into public.rose_exec_campaigns(product_id,product,status) values(gen_random_uuid(),''{}'',''ready'')'),'%cannot be ready%');
 perform pg_temp.must_fail(format('insert into public.rose_exec_reviews(campaign_id,decision,fingerprint,binding,checks,evidence,reviewer) values(%L,''approved'',%L,''{}'',''{}'',%L,gen_random_uuid())',c,s->>'fingerprint',note),'permission denied%');
 perform pg_temp.must_fail('select public.rose_exec_publication_binding(null)','permission denied%');
 perform pg_temp.must_fail('select public.rose_exec_publication_ready(null)','permission denied%');
 -- Review validation.
 perform pg_temp.must_fail(format('select public.rose_exec_review_campaign(%L,%L,''approved'',%L,%L)',c,s->>'fingerprint',ok-'authorized_likeness',note),'%every check%');
 perform pg_temp.must_fail(format('select public.rose_exec_review_campaign(%L,%L,''approved'',%L,%L)',c,s->>'fingerprint',ok-'image_type',note),'%every check: image_type%');
 perform pg_temp.must_fail(format('select public.rose_exec_review_campaign(%L,%L,''approved'',null,%L)',c,s->>'fingerprint',note),'%every check%');
 perform pg_temp.must_fail(format('select public.rose_exec_review_campaign(%L,%L,''approved'',%L,''short'')',c,s->>'fingerprint',ok),'%Document%');
 perform pg_temp.must_fail(format('select public.rose_exec_review_campaign(%L,null,''approved'',%L,%L)',c,ok,note),'%changed since%');
 s:=public.rose_exec_review_campaign(c,s->>'fingerprint','rejected','{}',note);
 perform public.rose_exec_tick();
 if s->>'state'<>'rejected' or (select status from public.rose_exec_campaigns where id=c)<>'blocked' or (select reason from public.rose_exec_tasks where campaign_id=c and kind='quality') not like '%rejected%' then raise exception 'Rejection not kept'; end if;
 s:=public.rose_exec_review_campaign(c,s->>'fingerprint','approved',ok,note);
 if not (s->>'ready')::boolean or (select status from public.rose_exec_campaigns where id=c)<>'ready' then raise exception 'Approved review not ready: %',s; end if;
 perform public.rose_exec_tick();
 if (select status from public.rose_exec_campaigns where id=c)<>'ready' then raise exception 'Worker dropped a valid approval'; end if;
 -- The binding must not depend on the session time zone.
 old:=s->>'fingerprint'; perform set_config('timezone','Asia/Kolkata',true);
 if public.rose_exec_publication_status(c)->>'fingerprint'<>old then raise exception 'Fingerprint depends on time zone'; end if;
 perform set_config('timezone','UTC',true);
 -- Replacing artwork invalidates the old review; the old fingerprint is refused.
 perform public.rose_exec_attach_asset(c,a2,'Synthetic second visual inspection');
 s:=public.rose_exec_publication_status(c);
 if (s->>'ready')::boolean or s->>'state'<>'review_outdated' or (select status from public.rose_exec_campaigns where id=c)='ready' then raise exception 'Artwork change kept approval'; end if;
 perform pg_temp.must_fail(format('select public.rose_exec_review_campaign(%L,%L,''approved'',%L,%L)',c,old,ok,note),'%changed since%');
 s:=public.rose_exec_review_campaign(c,s->>'fingerprint','approved',ok,note);
 -- Direct edits of reviewed evidence demote immediately.
 foreach call in array array[
  'update public.rose_exec_tasks set output=jsonb_set(output,''{url}'',''"https://go.shopmy.us/p/OTHER"'') where campaign_id=%L and kind=''affiliate''',
  'update public.rose_exec_tasks set output=jsonb_set(output,''{caption}'',''"Unreviewed claim"'') where campaign_id=%L and kind=''copy''',
  'update public.rose_exec_tasks set status=''blocked'' where campaign_id=%L and kind=''creative'''] loop
  execute format(call,c);
  if (public.rose_exec_publication_status(c)->>'ready')::boolean or (select status from public.rose_exec_campaigns where id=c)='ready' then raise exception 'Direct edit kept approval: %',call; end if;
  update public.rose_exec_tasks set status='done' where campaign_id=c and kind='creative';
  s:=public.rose_exec_review_campaign(c,public.rose_exec_publication_status(c)->>'fingerprint','approved',ok,note);
  if not (s->>'ready')::boolean then raise exception 'Re-review failed'; end if;
 end loop;
end $$;
reset role;
-- Replaced bytes, product edits (even without a new timestamp) and a public bucket all fail closed.
do $$ declare c uuid:=current_setting('rose_qa.c')::uuid; p uuid:=current_setting('rose_qa.p')::uuid; begin
 begin
  update storage.objects set metadata=metadata||'{"eTag":"swapped"}' where bucket_id='rose-executive-assets' and name like 'campaigns/'||c||'/%a3.png';
  if (public.rose_exec_publication_status(c)->>'ready')::boolean then raise exception 'Swapped artwork kept approval'; end if;
  perform public.rose_exec_tick();
  if (select status from public.rose_exec_campaigns where id=c)='ready' then raise exception 'Worker kept swapped artwork ready'; end if;
  raise exception 'undo' using errcode='P0099';
 exception when sqlstate 'P0099' then null; end;
 begin
  update storage.buckets set public=true where id='rose-executive-assets';
  if (public.rose_exec_publication_status(c)->>'ready')::boolean then raise exception 'Public bucket kept approval'; end if;
  raise exception 'undo' using errcode='P0099';
 exception when sqlstate 'P0099' then null; end;
 if not (public.rose_exec_publication_status(c)->>'ready')::boolean then raise exception 'Savepoint undo failed'; end if;
 update public.shopping_offers set url='https://example.com/other-product' where id=p;
 if (public.rose_exec_publication_status(c)->>'ready')::boolean then raise exception 'Silent product edit kept approval'; end if;
 perform public.rose_exec_tick();
 if (select status from public.rose_exec_campaigns where id=c)<>'blocked' or (select status from public.rose_exec_tasks where campaign_id=c and kind='image')='done' then raise exception 'Product edit did not reset evidence'; end if;
 if (select status from public.shopping_offers where id=p)<>'draft' then raise exception 'Unexpected publication'; end if;
 -- A trusted automation role without a signed-in administrator cannot approve.
 perform set_config('request.jwt.claim.sub','',true);
 perform pg_temp.must_fail(format('select public.rose_exec_review_campaign(%L,%L,''approved'',''{}'',''Synthetic automation approval'')',c,repeat('0',64)),'%signed-in administrator%');
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true) is not null as nonadmin;
set local role authenticated;
do $$ begin
 perform pg_temp.must_fail(format('select public.rose_exec_publication_status(%L)',current_setting('rose_qa.c')),'%administrator access%');
 perform pg_temp.must_fail(format('select public.rose_exec_publication_queue(array[%L]::uuid[])',current_setting('rose_qa.c')),'%administrator access%');
 perform pg_temp.must_fail(format('select public.rose_exec_review_campaign(%L,%L,''approved'',''{}'',''Synthetic outsider approval'')',current_setting('rose_qa.c'),repeat('0',64)),'%signed-in administrator%');
 if exists(select 1 from public.rose_exec_reviews) then raise exception 'Non-admin review leak'; end if;
end $$;
reset role;
do $$ declare f text; begin
 foreach f in array array['rose_exec_publication_status(uuid)','rose_exec_publication_queue(uuid[])','rose_exec_review_campaign(uuid,text,text,jsonb,text)','rose_exec_set_image_type(uuid,text)','rose_exec_publication_binding(uuid)','rose_exec_publication_ready(uuid)','rose_exec_publication_state(uuid)'] loop
  if has_function_privilege('anon','public.'||f,'execute') then raise exception 'Anonymous execute on %',f; end if;
 end loop;
 if has_table_privilege('anon','public.rose_exec_reviews','select') or has_table_privilege('authenticated','public.rose_exec_reviews','insert,update,delete') or has_table_privilege('service_role','public.rose_exec_reviews','insert,update,delete') then raise exception 'Review ledger grant'; end if;
end $$;
select 'PASS: combined review binding, legacy and direct-write rejection, invalidation, time zone, rejection, automation and access control' as result;
rollback;
