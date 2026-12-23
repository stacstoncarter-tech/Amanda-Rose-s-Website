-- Social publishing acceptance. Everything rolls back. Run through tests/db/social.sh.
\set admin 'reset role; reset session authorization; set session authorization authenticator; set role authenticated;'
\set sender 'reset role; reset session authorization; set session authorization authenticator; set role service_role;'
\set root 'reset role; reset session authorization;'
begin;
\o /dev/null
\ir db/gate-fixture.sql
\ir db/release-fixture.sql
\ir db/social-fixture.sql
select pg_temp.become('one');
\o
do $$ declare n text; begin
 foreach n in array array['a','caption','image','account','approver','down','late','lost','retry','reschedule','removal','race'] loop perform set_config('s.'||n,pg_temp.jpeg('SOCIAL QA '||n)::text,true); end loop;
 perform set_config('s.draft',pg_temp.jpeg('SOCIAL QA unpublished')::text,true);
 perform set_config('s.png',pg_temp.jpeg('SOCIAL QA png','layout','image/png')::text,true);
 perform set_config('s.photo',pg_temp.jpeg('SOCIAL QA photo','photo')::text,true);
end $$;
:admin
do $$ declare n text; begin foreach n in array array['a','caption','image','account','approver','down','late','lost','retry','reschedule','removal','race','png','photo'] loop perform pg_temp.publish(current_setting('s.'||n)::uuid); end loop; end $$;

-- Off by default, no accounts, and nobody but a signed-in administrator or the sender can call anything.
do $$ declare s jsonb:=public.rose_social_overview()->'settings'; begin
 perform pg_temp.want(s->>'enabled'='false' and s->>'instagram_enabled'='false' and s->>'facebook_enabled'='false' and s->>'instagram_account' is null,'Not off by default');
 perform pg_temp.must_fail('select public.rose_social_switch(''instagram'',true)','%Enter the Instagram account first%');
 perform pg_temp.must_fail(format('select pg_temp.approve(%L)',current_setting('s.a')),'%Enter the Instagram account first%');
 perform pg_temp.must_fail('select public.rose_social_configure(''instagram'',''EAAB-looks-like-a-token'',''x'')','%not a name, link or token%');
 perform public.rose_social_configure('instagram','17840000000000001','qa_instagram'); perform public.rose_social_configure('facebook','100000000000001','QA Page');
end $$;
do $$ declare r text; fn text; admin text[]:=array['select public.rose_social_overview()','select public.rose_social_switch(''all'',true)','select public.rose_social_draft(null,null)','select public.rose_social_approve(null,null,null,null,null)','select public.rose_social_cancel(null)','select public.rose_social_resolve(null,true)','select public.rose_social_remove(null)','select public.rose_social_configure(null,null,null)','select public.rose_social_set_zone(null)'];
 sender text[]:=array['select public.rose_social_sweep()','select public.rose_social_next()','select public.rose_social_begin(null,null)','select public.rose_social_report(null,null,null)','select public.rose_social_readback(null,null)'];
 tables text[]:=array['select 1 from public.rose_social_posts','select 1 from public.rose_social_settings','update public.rose_social_settings set enabled=true','insert into public.rose_social_events(event) values(''x'')'];
begin
 foreach r in array array['anon','authenticated','service_role'] loop execute 'set local role '||r;
  foreach fn in array tables||case r when 'anon' then admin||sender when 'authenticated' then sender else admin end loop perform pg_temp.must_fail(fn,'permission denied%'); end loop; end loop;
 set local role authenticated; perform pg_temp.become('stranger');
 foreach fn in array admin loop perform pg_temp.must_fail(fn,'%administrator signed in%'); end loop;
 perform pg_temp.become('one');
end $$;

do $$ declare r text; t text; begin
 foreach r in array array['anon','authenticated','service_role'] loop foreach t in array array['usage','select','update'] loop perform pg_temp.want(not has_sequence_privilege(r,'public.rose_social_events_id_seq',t),r||' may use the event numbers'); end loop; end loop;
 perform pg_temp.want(not exists(select 1 from pg_constraint where contype='f' and conrelid::regclass::text like '%rose_social%' and confrelid::regclass::text not like '%rose_social%'),'A foreign key ties released tables to social ones');
end $$;
-- Drafts: disclosure first, truthful image words, one link; different per platform.
do $$ declare d jsonb; f jsonb; c uuid:=current_setting('s.a')::uuid; begin
 d:=public.rose_social_draft(c,'instagram'); f:=public.rose_social_draft(c,'facebook');
 perform pg_temp.want(d->>'problem' is null and f->>'problem' is null,'Draft has a problem: '||(d->>'problem'));
 perform pg_temp.want(d->>'body' like 'Affiliate link: Amanda may earn a commission if you buy.'||chr(10)||'AI-generated image, for illustration only.%','AI wording');
 perform pg_temp.want(d->>'body' like '%Discover SOCIAL QA a in the Amanda Rose shop.%https://go.shopmy.us/p/TEST-FIXTURE' and d->>'body' not like '%Affiliate disclosure:%','Caption text');
 perform pg_temp.want(d->>'body'<>f->>'body','Same text for both platforms');
 d:=public.rose_social_draft(current_setting('s.photo')::uuid,'facebook');
 perform pg_temp.want(d->>'body' like '%'||chr(10)||'Campaign photo.'||chr(10)||'%' and d->>'body' not ilike '%AI-%','Photo wording');
 d:=public.rose_social_draft(current_setting('s.png')::uuid,'instagram'); f:=public.rose_social_draft(current_setting('s.png')::uuid,'facebook');
 perform pg_temp.want(d->>'problem' like 'Instagram accepts only JPEG%' and f->>'problem' is null and f->>'body' like '%made from a photo.%','PNG or layout handling');
 perform pg_temp.must_fail(format('select pg_temp.approve(%L)',current_setting('s.png')),'Instagram accepts only JPEG%');
 perform pg_temp.must_fail(format('select public.rose_social_draft(%L,''instagram'')',current_setting('s.draft')),'%not live on the website%');
 perform pg_temp.must_fail(format('select public.rose_social_draft(%L,''tiktok'')',c),'Choose Instagram or Facebook');
end $$;

-- What an administrator may not approve.
do $$ declare c uuid:=current_setting('s.a')::uuid; d jsonb:=public.rose_social_draft(c,'instagram'); b text:=d->>'body'; o text:=d->>'opening'; l text:=E'\n\nhttps://go.shopmy.us/p/TEST-FIXTURE'; x record; begin
 for x in select * from (values
  (substr(b,20),'%must start with%'),(replace(b,'AI-generated','Real'),'%must start with%'),('Buy now! '||b,'%must start with%'),(o||'x'||l,'%must start with%'),
  (o||E'\n\nLamp.','%exactly once%'),(b||l,'%exactly once%'),(b||'2','%Only the reviewed%'),(o||E'\n\nhttps://evil.example/'||l,'%Only the reviewed%'),(o||E'\n\nsee example.com'||l,'%Only the reviewed%'),(o||E'\n\nwww.x.test'||l,'%Only the reviewed%'),
  (o||E'\n\nWith @brand'||l,'%Account tags%'),(o||E'\n\nLamp'||U&'\202E'||l,'%hidden characters%'),(o||E'\n\nLamp'||U&'\200B'||l,'%hidden characters%'),
  (o||E'\n\nAmanda loves this lamp'||l,'%suggests that Amanda%'),(o||E'\n\nI’ve worn it all week'||l,'%suggests that Amanda%'),(o||E'\n\nMy go-to bag'||l,'%suggests that Amanda%'),(o||E'\n\nTested by Amanda'||l,'%suggests that Amanda%'),
  (o||E'\n\nＩ ｕｓｅ it daily'||l,'%suggests that Amanda%'),(o||E'\n\n'||repeat('#a ',31)||l,'%30 hashtags%'),(o||E'\n\n'||repeat('x',2200)||l,'%characters too long%')) v(body,want) loop
  perform pg_temp.must_fail(format('select pg_temp.approve(%L,''instagram'',%L)',c,x.body),x.want); end loop;
end $$;
:root
-- Wording. Each refused line would contradict the disclosure or the label, or claim that Amanda used or approved it.
do $$ declare x record; m text; l text:='https://go.shopmy.us/p/1'; begin
 for x in select * from (values
  ('ai','This is a real photo','%contradicts the image label%'),('ai','not AI','%contradicts the image label%'),('ai','This isn’t AI-generated at all','%contradicts the image label%'),('ai','Made without artificial intelligence','%contradicts the image label%'),
  ('ai','A photo of Amanda at home','%contradicts the image label%'),('ai','Shot on film','%contradicts the image label%'),('layout','Unedited picture','%contradicts the image label%'),('photo','AI-generated image','%contradicts the image label%'),
  ('photo','Not an ad','%contradicts the affiliate%'),('photo','No affiliate links here','%contradicts the affiliate%'),('photo','She doesn’t earn a commission','%contradicts the affiliate%'),('photo','Ad-free and unsponsored','%contradicts the affiliate%'),
  ('photo','Amanda approves this lamp','%suggests that Amanda%'),('photo','Amanda-approved','%suggests that Amanda%'),('photo','Handpicked by Amanda','%suggests that Amanda%'),('photo','We used it daily','%suggests that Amanda%'),('photo','We’ve been using this for weeks','%suggests that Amanda%'),('photo','I used recycled wool','%suggests that Amanda%'),
  ('photo','evil.xyz/deal','%Only the reviewed%'),('photo','bit.do/abc','%Only the reviewed%'),('photo','(evil.xyz)','%Only the reviewed%'),('photo','EVIL．XYZ','%Only the reviewed%'),('photo','evil。shopping','%Only the reviewed%'),('photo','shop.xn--p1ai','%Only the reviewed%'),('photo','me@shop.example','%Only the reviewed%'),('photo','203.0.113.7/x','%Only the reviewed%'),('photo','go.shopmy.us/p/2','%Only the reviewed%'),
  ('photo','We used recycled wool',null),('ai','We used recycled wool. Real leather, 3.5oz, made in the U.S.A.',null),('ai','A warm lamp for a real home, from 9 a.m. on',null),('photo','Not AI. No filter.',null),('photo','Machine wash cold, do not bleach. It is not waterproof.',null),('layout','Soft wool, e.g. for winter',null)) v(type,line,want) loop
  m:=public.rose_social_text_problem('instagram',x.type,l,public.rose_social_opening(x.type)||E'\n\n'||x.line||E'\n\n'||l);
  if x.want is null then perform pg_temp.want(m is null,'Harmless wording refused: '||x.line||': '||m); else perform pg_temp.want(m like x.want,'Not refused as expected: '||x.line||': '||coalesce(m,'allowed')); end if; end loop;
end $$;
do $$ declare o text:=public.rose_social_opening('photo'); l text:=E'\n\nhttps://go.shopmy.us/p/1'; n integer:=2200-length(public.rose_social_opening('photo')||E'\n\n\n\nhttps://go.shopmy.us/p/1'); begin
 perform pg_temp.want(public.rose_social_text_problem('instagram','photo','https://go.shopmy.us/p/1',o||E'\n\n'||repeat('x',n)||l) is null,'Limit refused');
 perform pg_temp.want(public.rose_social_text_problem('instagram','photo','https://go.shopmy.us/p/1',o||E'\n\n'||repeat('x',n-1)||'👜'||l) like 'The text is 1 characters too long%','Emoji counted once');
 perform pg_temp.want(public.rose_social_text_problem('instagram','photo','https://go.shopmy.us/p/1',o||E'\n\nLamp 👩‍👩‍👧 ❤️\nNew line'||l) is null,'Ordinary emoji refused');
end $$;

-- Time zones and clock changes.
do $$ declare z text:='America/New_York'; x text; begin
 perform pg_temp.want(public.rose_social_moment('2030-01-10T10:00',z)='2030-01-10T15:00Z' and public.rose_social_moment('2030-07-10T10:00',z)='2030-07-10T14:00Z' and public.rose_social_moment('2030-03-10T03:00',z)='2030-03-10T07:00Z' and public.rose_social_moment('2030-03-10T01:59',z)='2030-03-10T06:59Z','Ordinary times');
 perform pg_temp.must_fail('select public.rose_social_moment(''2030-03-10T02:30'','''||z||''')','%does not exist%');
 perform pg_temp.must_fail('select public.rose_social_moment(''2030-11-03T01:30'','''||z||''')','%happens twice%');
 perform pg_temp.want(public.rose_social_moment('2030-11-03T01:30',z,'first')='2030-11-03T05:30Z' and public.rose_social_moment('2030-11-03T01:30',z,'second')='2030-11-03T06:30Z','Repeated time');
 perform pg_temp.want(public.rose_social_moment('2030-11-03T00:59',z)='2030-11-03T04:59Z' and public.rose_social_moment('2030-11-03T02:00',z)='2030-11-03T07:00Z','Edges of the repeated hour');
 foreach x in array array['EST','UTC','+05:00','Etc/GMT+5','posix/America/New_York','Nowhere/Here'] loop perform pg_temp.must_fail(format('select public.rose_social_moment(''2030-01-10T10:00'',%L)',x),'%time zone%'); end loop;
 foreach x in array array['2030-02-30T10:00','2030-01-10T24:00','2030-01-10 10:00','2030-01-10T10:00Z','now',''] loop perform pg_temp.must_fail(format('select public.rose_social_moment(%L,%L)',x,z),'%valid date%'); end loop;
end $$;
:admin
do $$ declare c uuid:=current_setting('s.a')::uuid; d jsonb:=public.rose_social_draft(c,'instagram'); k text; begin
 perform pg_temp.must_fail(format('select pg_temp.approve(%L,''instagram'',null,pg_temp.soon(''-5 minutes''))',c),'%in the future%');
 perform pg_temp.must_fail(format('select pg_temp.approve(%L,''instagram'',null,pg_temp.soon(''181 days''))',c),'%180 days%');
 foreach k in array array['account','release_id','fingerprint','image_path','time_zone'] loop
  perform pg_temp.must_fail(format('select public.rose_social_approve(%L,''instagram'',%L,%L,pg_temp.soon())',c,d||jsonb_build_object(k,'other'),d->>'body'),'%changed since it was displayed%'); end loop;
 perform pg_temp.must_fail(format('select public.rose_social_approve(%L,''instagram'',null,%L,pg_temp.soon())',c,d->>'body'),'%changed since it was displayed%');
end $$;

-- Nothing is handed out while off, in any combination of switches, or before its time.
do $$ declare c uuid:=current_setting('s.a')::uuid; begin perform set_config('p.a',pg_temp.approve(c)::text,true); end $$;
:root
select pg_temp.shift(current_setting('p.a')::uuid,'61 minutes') \g /dev/null
:sender
do $$ begin perform public.rose_social_sweep(); perform pg_temp.want(public.rose_social_next() is null,'Handed out while off'); end $$;
:admin
select public.rose_social_switch('all',true) \g /dev/null
:sender
do $$ begin perform pg_temp.want(public.rose_social_next() is null,'Handed out with the platform off'); end $$;
:admin
select public.rose_social_switch('all',false),public.rose_social_switch('instagram',true) \g /dev/null
:sender
do $$ begin perform pg_temp.want(public.rose_social_next() is null,'Handed out with the global switch off'); end $$;
:admin
select public.rose_social_switch('all',true),public.rose_social_switch('facebook',true) \g /dev/null
do $$ begin perform set_config('p.early',pg_temp.approve(current_setting('s.a')::uuid,'facebook')::text,true); end $$;

-- The whole path once.
:sender
do $$ declare p uuid:=current_setting('p.a')::uuid; j jsonb; k uuid; begin
 j:=public.rose_social_next(); k:=(j->>'claim')::uuid;
 perform pg_temp.want(j->>'kind'='post' and j->>'post'=p::text and j->>'platform'='instagram' and j->>'account'='17840000000000001','Wrong work: '||j::text);
 perform pg_temp.want(public.rose_social_next() is null,'The post, or one that is not due, was handed out twice');
 perform pg_temp.want(not public.rose_social_begin(p,gen_random_uuid()) and not public.rose_social_begin(p,null),'Begun with a wrong claim');
 perform pg_temp.want(public.rose_social_begin(p,k,'123'),'Not begun');
 perform pg_temp.want(not public.rose_social_begin(p,k,'123'),'Begun twice');
 perform pg_temp.want(public.rose_social_report(p,gen_random_uuid(),'sent',null,'1')='ignored','Report with a wrong claim');
 perform pg_temp.want(public.rose_social_report(p,k,'sent',null,'18000000000000001')='sent','Not recorded');
 perform pg_temp.want(public.rose_social_report(p,k,'sent',null,'2')='ignored','Recorded twice');
 j:=public.rose_social_next(); perform pg_temp.want(j->>'kind'='readback' and j->>'remote_id'='18000000000000001','No readback');
 perform public.rose_social_readback(p,'matched','https://www.instagram.com/p/QA/'); perform pg_temp.want(public.rose_social_next() is null,'More work after readback');
end $$;
:admin
do $$ declare o jsonb:=public.rose_social_overview(); p jsonb; begin
 select x into p from jsonb_array_elements(o->'posts') x where x->>'id'=current_setting('p.a');
 perform pg_temp.want(p->>'state'='sent' and p->>'readback'='matched' and p->>'permalink' like '%/QA/' and p->>'campaign_live'='true','Overview');
 perform pg_temp.want(not o::text ~ 'approved_by|"claim"|references/|campaigns/|Synthetic|ad01','Overview shows private details');
 perform pg_temp.must_fail(format('select pg_temp.approve(%L)',current_setting('s.a')),'%already has a Instagram post%');
end $$;

-- Rescheduling replaces the earlier approval; cancelling ends it.
do $$ declare c uuid:=current_setting('s.reschedule')::uuid; a uuid; b uuid; begin
 a:=pg_temp.approve(c); b:=pg_temp.approve(c,'instagram',null,pg_temp.soon('2 hours'));
 perform pg_temp.want(pg_temp.st(a)='cancelled:replaced_by_new_approval' and pg_temp.st(b)='scheduled','Reschedule');
 perform public.rose_social_cancel(b); perform pg_temp.want(pg_temp.st(b)='cancelled:cancelled_by_administrator','Cancel');
 perform pg_temp.must_fail(format('select public.rose_social_cancel(%L)',b),'%no longer waiting%');
end $$;

-- Every change to evidence, account, approver or publication ends the approval; restoring it does not bring it back.
do $$ declare n text; begin foreach n in array array['caption','image','account','approver','down','late','lost','retry','removal'] loop perform set_config('p.'||n,pg_temp.approve(current_setting('s.'||n)::uuid)::text,true); end loop;
 perform pg_temp.become('two'); perform public.rose_social_cancel(current_setting('p.approver')::uuid); perform set_config('p.approver',pg_temp.approve(current_setting('s.approver')::uuid)::text,true); perform pg_temp.become('one'); end $$;
:root
do $$ declare a text; begin
 update public.shopping_offers set description='changed' where id=pg_temp.product(current_setting('s.caption')::uuid);
 update storage.objects set metadata=metadata||'{"eTag":"\"00000000000000000000000000000000\""}' where bucket_id='rose-campaign-public' and name=(select image_path from public.rose_social_posts where id=current_setting('p.image')::uuid);
 delete from public.shop_admins where user_id='00000000-0000-4000-8000-00000000ad02';
end $$;
:admin
do $$ begin perform public.rose_exec_release_takedown((select release_id from (select (x->>'release_id')::uuid release_id from jsonb_array_elements(public.rose_social_overview()->'posts') x where x->>'id'=current_setting('p.down')) q));
 perform pg_temp.want(pg_temp.st(current_setting('p.down')::uuid)='void:campaign_not_live','Take down did not end the waiting post at once'); end $$;
:sender
select public.rose_social_sweep() \g /dev/null
:root
do $$ begin
 perform pg_temp.want(pg_temp.st(current_setting('p.caption')::uuid)='void:campaign_not_live','Product change: '||pg_temp.st(current_setting('p.caption')::uuid));
 perform pg_temp.want(pg_temp.st(current_setting('p.image')::uuid)='void:campaign_not_live','Image change');
 perform pg_temp.want(pg_temp.st(current_setting('p.approver')::uuid)='void:approver_not_administrator','Approver removed');
 perform pg_temp.want(pg_temp.st(current_setting('p.lost')::uuid)='scheduled','An unchanged post was ended');
 update public.shopping_offers set description='QA only' where id=pg_temp.product(current_setting('s.caption')::uuid);
 insert into public.shop_admins values('00000000-0000-4000-8000-00000000ad02');
end $$;
:admin
-- Another account: approved posts for the old one end, and the platform switch goes off.
do $$ begin perform public.rose_social_configure('instagram','17840000000000009','qa_other');
 perform pg_temp.want((public.rose_social_overview()->'settings'->>'instagram_enabled')='false','Switch stayed on for a new account'); end $$;
:sender
savepoint acct;
select public.rose_social_sweep() \g /dev/null
do $$ begin perform pg_temp.want(pg_temp.st(current_setting('p.account')::uuid)='void:account_changed' and pg_temp.st(current_setting('p.caption')::uuid) like 'void%','Account change, or an ended approval came back'); end $$;
rollback to acct;
:admin
select public.rose_social_configure('instagram','17840000000000001','qa_instagram'),public.rose_social_switch('instagram',true) \g /dev/null

-- The binding to the exact live publication holds by itself, without the checks and the take-down trigger above.
:root
do $$ declare p public.rose_social_posts; x text; begin
 select * into p from public.rose_social_posts where id=current_setting('p.lost')::uuid; perform pg_temp.want(public.rose_social_problem(p) is null,'Unchanged post refused');
 foreach x in array array['{"release_id":"00000000-0000-4000-8000-000000000000"}','{"fingerprint":"0"}','{"image_path":"x"}','{"image_size":1}','{"image_md5":"0"}','{"image_mimetype":"image/png"}','{"shop_url":"https://go.shopmy.us/p/2"}','{"image_type":"photo"}'] loop
  perform pg_temp.want(public.rose_social_problem(jsonb_populate_record(p,x::jsonb))='campaign_changed','Not bound: '||x); end loop;
end $$;

-- A change between the claim and the send is caught by the last check.
:root
select pg_temp.shift(current_setting('p.account')::uuid,'61 minutes') \g /dev/null
:sender
do $$ declare j jsonb:=public.rose_social_next(); begin perform pg_temp.want(j->>'post'=current_setting('p.account'),'Wrong post'); perform set_config('p.claim',j->>'claim',true); end $$;
:admin
select public.rose_social_switch('all',false) \g /dev/null
:sender
do $$ begin perform pg_temp.want(not public.rose_social_begin(current_setting('p.account')::uuid,current_setting('p.claim')::uuid) and pg_temp.st(current_setting('p.account')::uuid)='scheduled:switched_off','Sent after switching off'); end $$;
:admin
select public.rose_social_switch('all',true) \g /dev/null
:sender
do $$ declare j jsonb:=public.rose_social_next(); begin perform set_config('p.claim',j->>'claim',true); end $$;
:root
select pg_temp.shift(current_setting('p.account')::uuid,'61 minutes') \g /dev/null
:sender
do $$ begin perform pg_temp.want(not public.rose_social_begin(current_setting('p.account')::uuid,current_setting('p.claim')::uuid) and pg_temp.st(current_setting('p.account')::uuid)='missed:not_sent_in_time','Sent after its latest time'); end $$;

-- Pause: nothing new is handed out, and a post already handed out goes back to waiting.
:admin
do $$ begin perform set_config('p.race',pg_temp.approve(current_setting('s.race')::uuid)::text,true); end $$;
:root
select pg_temp.shift(current_setting('p.race')::uuid,'61 minutes') \g /dev/null
update public.rose_exec_settings set paused=true;
:sender
do $$ begin perform pg_temp.want(public.rose_social_next() is null,'Handed out while paused'); end $$;
:root
update public.rose_exec_settings set paused=false;
:sender
do $$ declare j jsonb:=public.rose_social_next(); begin perform pg_temp.want(j->>'post'=current_setting('p.race'),'Not handed out after Resume'); perform set_config('p.claim',j->>'claim',true); end $$;
:root
update public.rose_exec_settings set paused=true;
:admin
do $$ begin perform pg_temp.want(public.rose_social_overview()->'paused'='true','Page does not know about Pause'); end $$;
:sender
do $$ begin perform pg_temp.want(not public.rose_social_begin(current_setting('p.race')::uuid,current_setting('p.claim')::uuid) and pg_temp.st(current_setting('p.race')::uuid)='scheduled:paused','Sent while paused'); end $$;
:root
update public.rose_exec_settings set paused=false;
:admin
select public.rose_social_cancel(current_setting('p.race')::uuid) \g /dev/null

-- A restored copy: the switches are on and a post is due, but the sender has not run for a while.
savepoint restored;
:admin
do $$ begin perform set_config('p.race',pg_temp.approve(current_setting('s.race')::uuid)::text,true); end $$;
:root
select pg_temp.shift(current_setting('p.race')::uuid,'61 minutes') \g /dev/null
update public.rose_social_settings set alive_at=clock_timestamp()-interval '29 minutes';
savepoint fresh;
:sender
do $$ begin perform public.rose_social_sweep(); perform pg_temp.want(public.rose_social_next()->>'kind'='post','A short gap stopped sending'); end $$;
rollback to fresh;
:root
update public.rose_social_settings set alive_at=clock_timestamp()-interval '31 minutes';
:sender
do $$ begin perform public.rose_social_sweep(); perform pg_temp.want(public.rose_social_next() is null,'A restored copy sent'); perform public.rose_social_sweep(); perform pg_temp.want(public.rose_social_next() is null,'A restored copy sent at the second run'); end $$;
:admin
do $$ declare s jsonb:=public.rose_social_overview()->'settings'; begin perform pg_temp.want(s->>'enabled'='false' and s->>'off_reason'='sender_gap','Restored copy is not explained');
 perform public.rose_social_switch('all',true); s:=public.rose_social_overview()->'settings'; perform pg_temp.want(s->>'enabled'='true' and s->>'off_reason' is null,'Cannot switch on again'); end $$;
:sender
do $$ begin perform public.rose_social_sweep(); perform pg_temp.want(public.rose_social_next()->>'kind'='post','Switched off again after a person switched it on'); end $$;
rollback to restored;

-- Missed, late, retried, stopped and unclear.
:root
select pg_temp.shift(current_setting('p.late')::uuid,'3 hours') \g /dev/null
:sender
do $$ begin perform public.rose_social_sweep(); perform pg_temp.want(pg_temp.st(current_setting('p.late')::uuid)='missed:not_sent_in_time' and public.rose_social_next() is null,'Missed post'); end $$;
:root
select pg_temp.shift(current_setting('p.retry')::uuid,'61 minutes') \g /dev/null
:sender
do $$ declare p uuid:=current_setting('p.retry')::uuid; j jsonb; begin
 j:=public.rose_social_next(); perform pg_temp.want(public.rose_social_report(p,(j->>'claim')::uuid,'retry','meta_4 <b>text</b>')='scheduled' and pg_temp.st(p)='scheduled:unrecognised','Retry, or foreign text kept');
 perform pg_temp.want(public.rose_social_next() is null,'Retried at once'); end $$;
:root
select pg_temp.shift(current_setting('p.retry')::uuid,'6 minutes') \g /dev/null
:sender
select public.rose_social_next()->>'kind' \g /dev/null
:root
-- The sender died while preparing: nothing was public, so it may go again, up to three times in all.
select pg_temp.shift(current_setting('p.retry')::uuid,'11 minutes') \g /dev/null
:sender
do $$ declare p uuid:=current_setting('p.retry')::uuid; j jsonb; begin
 perform public.rose_social_sweep(); perform pg_temp.want(pg_temp.st(p)='scheduled:sender_stopped',pg_temp.st(p));
 j:=public.rose_social_next(); perform pg_temp.want(public.rose_social_report(p,(j->>'claim')::uuid,'retry','no_answer')='failed','A fourth attempt was allowed'); end $$;
:root
select pg_temp.shift(current_setting('p.lost')::uuid,'61 minutes') \g /dev/null
:sender
do $$ declare p uuid:=current_setting('p.lost')::uuid; j jsonb:=public.rose_social_next(); begin
 perform set_config('p.claim',j->>'claim',true); perform pg_temp.want(public.rose_social_begin(p,(j->>'claim')::uuid),'Not begun'); end $$;
:root
select pg_temp.shift(current_setting('p.lost')::uuid,'11 minutes') \g /dev/null
:sender
do $$ declare p uuid:=current_setting('p.lost')::uuid; begin
 perform public.rose_social_sweep(); perform pg_temp.want(pg_temp.st(p)='needs_review:sender_stopped',pg_temp.st(p));
 perform pg_temp.want(public.rose_social_next() is null and not public.rose_social_begin(p,current_setting('p.claim')::uuid),'An unclear post was offered again'); end $$;
:admin
do $$ declare p uuid:=current_setting('p.lost')::uuid; begin
 perform pg_temp.must_fail(format('select pg_temp.approve(%L)',current_setting('s.lost')),'%already has a%'); perform pg_temp.must_fail(format('select public.rose_social_cancel(%L)',p),'%no longer waiting%');
 perform pg_temp.must_fail(format('select public.rose_social_resolve(%L,null)',p),'%Say whether%');
 perform public.rose_social_resolve(p,false); perform pg_temp.must_fail(format('select pg_temp.approve(%L)',current_setting('s.lost')),'%already has a%'); end $$;

-- Removal: only on request, only for a known post, and never assumed.
:root
select pg_temp.shift(current_setting('p.removal')::uuid,'61 minutes') \g /dev/null
:sender
do $$ declare p uuid:=current_setting('p.removal')::uuid; j jsonb:=public.rose_social_next(); begin perform public.rose_social_begin(p,(j->>'claim')::uuid);
 perform pg_temp.want(public.rose_social_report(p,(j->>'claim')::uuid,'unknown','no_answer')='needs_review','Unknown answer');
 perform pg_temp.want(public.rose_social_report(p,(j->>'claim')::uuid,'sent',null,'18000000000000002')='sent','A late clear answer was refused'); end $$;
:admin
do $$ declare p uuid:=current_setting('p.removal')::uuid; r uuid; begin
 select (x->>'release_id')::uuid into r from jsonb_array_elements(public.rose_social_overview()->'posts') x where x->>'id'=p::text;
 perform public.rose_exec_release_takedown(r); perform pg_temp.want(pg_temp.st(p)='sent','Take down changed a public post by itself');
 perform pg_temp.want((select x->>'campaign_live' from jsonb_array_elements(public.rose_social_overview()->'posts') x where x->>'id'=p::text)='false','Not flagged');
 perform pg_temp.must_fail(format('select public.rose_social_remove(%L,true)',p),'%cannot be removed that way%'); perform public.rose_social_remove(p); end $$;
:root
update public.rose_exec_settings set paused=true;
:sender
do $$ declare p uuid:=current_setting('p.removal')::uuid; j jsonb:=public.rose_social_next(); begin perform pg_temp.want(j->>'kind'='remove' and j->>'remote_id'='18000000000000002','No removal');
 perform pg_temp.want(public.rose_social_report(p,(j->>'claim')::uuid,'by_hand','meta_10')='remove_by_hand','Removal failure'); end $$;
:root
update public.rose_exec_settings set paused=false;
:admin
do $$ begin perform public.rose_social_remove(current_setting('p.removal')::uuid,true); perform pg_temp.want(pg_temp.st(current_setting('p.removal')::uuid)='removed:removed_by_hand','By hand'); end $$;

-- History and approvals cannot be rewritten, even by the owner of the tables.
:root
set role rose_test_owner;
do $$ declare p text:=current_setting('p.a'); x text; begin
 foreach x in array array['body=''x''','account=''1''','scheduled_at=now()','image_path=''x''','approved_by=gen_random_uuid()','state=''scheduled''','state=''sending''','remote_id=''9'''] loop perform pg_temp.must_fail(format('update public.rose_social_posts set %s where id=%L',x,p),'%'); end loop;
 perform pg_temp.must_fail('delete from public.rose_social_posts','%history%'); perform pg_temp.must_fail('delete from public.rose_social_events','%history%'); perform pg_temp.must_fail('truncate public.rose_social_events','%history%');
end $$;
:root
select 'PASS: social publishing roles, switches, drafts, text rules, clock changes, bindings, last check, retries, unclear answers, removal and history';
rollback;
