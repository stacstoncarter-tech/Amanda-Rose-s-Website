-- Regressions for the independent QA findings on the publication gate. Rolls back; synthetic data only.
-- Each check runs in its own savepoint and reports separately. M1 and the lock tests are in tests/db.
begin;
set local lock_timeout='3s';
\ir db/gate-fixture.sql

select pg_temp.run('M2 shopper-visible field '||f||' changes silently',format($t$do $x$ declare c uuid:=pg_temp.make('m2'); begin
 perform pg_temp.review(c); perform pg_temp.want(pg_temp.live(c),'not ready to begin with');
 update public.shopping_offers set %s where id=(select product_id from public.rose_exec_campaigns where id=c);
 perform pg_temp.want(not pg_temp.live(c),'still ready'); perform public.rose_exec_tick(); perform pg_temp.want(pg_temp.label(c)<>'ready','label still ready after worker');
end $x$$t$,v)) from (values('brand_logo',$$brand_logo='https://example.com/other.png'$$),('code',$$code='SAVE99'$$),('promo_genre',$$promo_genre='x'$$),('image',$$image='https://example.com/new.png'$$),
 ('expires (past)',$$expires=current_date-2$$),('unpublish_at (past)',$$unpublish_at=now()-interval '1 day'$$),('status (unknown)',$$status='withdrawn'$$)) x(f,v);
select pg_temp.run('M2 publishing a reviewed draft keeps approval',$t$do $x$ declare c uuid:=pg_temp.make('m2p'); p uuid; begin
 select product_id into p from public.rose_exec_campaigns where id=c; perform pg_temp.review(c);
 update public.shopping_offers set status='published',publish_at=now(),unpublish_at=now()+interval '30 days' where id=p; perform public.rose_exec_tick();
 perform pg_temp.want(pg_temp.live(c) and pg_temp.label(c)='ready','publishing dropped approval');
 -- Hosted tables may bump updated_at on every save.
 update public.shopping_offers set updated_at=clock_timestamp()+interval '1 second' where id=p; perform public.rose_exec_tick();
 perform pg_temp.want(pg_temp.live(c) and pg_temp.label(c)='ready','timestamp-only save dropped approval');
end $x$$t$);
select pg_temp.run('M2 publishing before review keeps complete evidence reviewable',$t$do $x$ declare c uuid:=pg_temp.make('m2q'); begin
 update public.shopping_offers set status='published',updated_at=clock_timestamp()+interval '1 second' where id=(select product_id from public.rose_exec_campaigns where id=c);
 perform public.rose_exec_tick(); perform public.rose_exec_tick(); perform pg_temp.review(c); perform pg_temp.want(pg_temp.live(c),'evidence was reset');
end $x$$t$);
select pg_temp.run('M2 withdrawing a product reviewed while public',$t$do $x$ declare c uuid:=pg_temp.make('m2w'); p uuid; begin
 select product_id into p from public.rose_exec_campaigns where id=c; update public.shopping_offers set status='published' where id=p; perform pg_temp.review(c);
 perform pg_temp.want(pg_temp.live(c),'not ready'); update public.shopping_offers set status='draft' where id=p; perform pg_temp.want(not pg_temp.live(c),'withdrawn product still ready');
end $x$$t$);
select pg_temp.run('M4 admin block holds and is reversible',$t$do $x$ declare c uuid:=pg_temp.make('m4'); begin
 perform pg_temp.review(c); update public.rose_exec_campaigns set status='blocked' where id=c; perform pg_temp.want(not pg_temp.live(c),'blocked campaign live-ready');
 update public.rose_exec_tasks set status='queued' where campaign_id=c and kind='distribution'; perform public.rose_exec_tick(); perform public.rose_exec_tick();
 perform pg_temp.want(pg_temp.label(c)='blocked' and not pg_temp.live(c),'worker released an administrator hold');
 update public.rose_exec_campaigns set status='ready' where id=c; perform pg_temp.want(pg_temp.live(c),'hold cannot be lifted');
end $x$$t$);
select pg_temp.run('M4 quality task must stay done',$t$do $x$ declare c uuid:=pg_temp.make('m4q'); begin
 perform pg_temp.review(c); update public.rose_exec_tasks set status='blocked' where campaign_id=c and kind='quality'; perform pg_temp.want(not pg_temp.live(c),'ready without quality');
 perform public.rose_exec_tick(); perform pg_temp.review(c); perform public.rose_exec_tick(); perform pg_temp.want(pg_temp.live(c) and pg_temp.label(c)='ready','ready is unreachable afterwards');
end $x$$t$);
select pg_temp.run('M4 removed reviewer voids approval',$t$do $x$ declare c uuid:=pg_temp.make('m4r'); other uuid:=gen_random_uuid(); begin
 insert into public.shop_admins(user_id) values(other); perform set_config('request.jwt.claim.sub',other::text,true); perform pg_temp.review(c); perform pg_temp.want(pg_temp.live(c),'not ready');
 delete from public.shop_admins where user_id=other; perform set_config('request.jwt.claim.sub',(select user_id::text from public.shop_admins order by user_id limit 1),true);
 perform pg_temp.want(not pg_temp.live(c),'former administrator still approves'); perform public.rose_exec_tick(); perform pg_temp.review(c); perform pg_temp.want(pg_temp.live(c),'new review cannot recover');
end $x$$t$);
select pg_temp.run('M6 client privileges on review sequence',$t$do $x$ declare r text; begin
 foreach r in array array['anon','authenticated','service_role'] loop perform pg_temp.want(not has_sequence_privilege(r,'public.rose_exec_reviews_id_seq','usage,select,update'),r||' can use the sequence'); end loop;
end $x$$t$);
select pg_temp.run('M7 whitespace is not evidence',$t$do $x$ declare c uuid:=pg_temp.make('m7'); w text; ok boolean; begin
 foreach w in array array[repeat(E'\n\t',15),repeat(U&'\00A0\200B',15)] loop ok:=false; begin perform pg_temp.review(c,'approved',w); exception when raise_exception then ok:=true; end; perform pg_temp.want(ok,'blank review accepted'); end loop;
 -- Refused when saved (executive_artwork_people.sql) or, before that file, saved but never reviewable.
 ok:=false; begin perform public.rose_exec_attach_affiliate(c,'https://go.shopmy.us/p/TEST-FIXTURE',repeat(E'\n\t',15)); exception when raise_exception then ok:=true; end;
 perform pg_temp.want(ok or public.rose_exec_publication_status(c)->>'fingerprint' is null,'blank attribution is reviewable');
end $x$$t$);
select pg_temp.run('M8 one damaged campaign does not break others',$t$do $x$ declare c uuid:=pg_temp.make('m8a'); d uuid:=pg_temp.make('m8b'); q jsonb; begin
 perform pg_temp.review(c); perform pg_temp.review(d); update public.rose_exec_campaigns set status='queued',product=product||'{"source_updated_at":"garbage"}' where id=d;
 q:=public.rose_exec_publication_queue(array[d,c]); perform pg_temp.want(jsonb_array_length(q)=2 and not (q->0->>'ready')::boolean and (q->1->>'ready')::boolean,'queue wrong: '||q::text);
 perform public.rose_exec_tick(); perform pg_temp.want(pg_temp.label(c)='ready' and pg_temp.label(d)='blocked','worker did not isolate and repair');
end $x$$t$);
select pg_temp.run('M9 non-admin refusals are identical',$t$do $x$ declare a uuid:=pg_temp.make('m9a'); b uuid:=pg_temp.make('m9b'); c uuid; m text; seen text[]:='{}'; begin
 perform pg_temp.review(a); perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true); set local role authenticated;
 foreach c in array array[a,b,gen_random_uuid()] loop
  begin insert into public.rose_exec_tasks(campaign_id,kind,status,output) values(c,'quality','done','{}'); exception when others then m:=sqlstate||sqlerrm; end; seen:=seen||m;
  begin insert into public.rose_exec_tasks(campaign_id,kind,status) values(c,'quality','queued'); exception when others then m:=sqlstate||sqlerrm; end; seen:=seen||m;
  begin insert into public.rose_exec_campaigns(product_id,product,status) values(c,'{}','ready'); exception when others then m:=sqlstate||sqlerrm; end; seen:=seen||m;
 end loop; reset role;
 perform pg_temp.want((select count(distinct x) from unnest(seen) x)=1 and seen[1] like '42501%','refusals differ: '||array_to_string(seen,' | '));
end $x$$t$);
select pg_temp.run('N1 homepage placement is not reviewed content',$t$do $x$ declare c uuid:=pg_temp.make('n1f'); begin
 perform pg_temp.review(c); update public.shopping_offers set featured=true where id=(select product_id from public.rose_exec_campaigns where id=c);
 perform pg_temp.want(pg_temp.live(c),'homepage placement dropped approval'); end $x$$t$);
select pg_temp.run('N2 releasable is separate from ready',$t$do $x$ declare c uuid:=pg_temp.make('n2'); p uuid; s jsonb; begin
 select product_id into p from public.rose_exec_campaigns where id=c; perform pg_temp.review(c);
 s:=public.rose_exec_publication_status(c); perform pg_temp.want((s->>'ready')::boolean and not (s->>'releasable')::boolean and s->'release_blockers'='["not_published"]','draft: '||s::text);
 update public.shopping_offers set status='published',publish_at=now()+interval '1 day' where id=p;
 s:=public.rose_exec_publication_status(c); perform pg_temp.want((s->>'ready')::boolean and not (s->>'releasable')::boolean and s->'release_blockers'='["scheduled"]','scheduled: '||s::text);
 update public.shopping_offers set publish_at=now()-interval '1 day' where id=p; s:=public.rose_exec_publication_queue(array[c])->0; perform pg_temp.want((s->>'releasable')::boolean and s->'release_blockers'='[]','public: '||s::text);
 update public.rose_exec_campaigns set status='blocked' where id=c; perform pg_temp.want(not (public.rose_exec_publication_status(c)->>'releasable')::boolean,'held campaign releasable'); update public.rose_exec_campaigns set status='ready' where id=c;
 update public.shopping_offers set unpublish_at=now()-interval '1 minute' where id=p; s:=public.rose_exec_publication_status(c); perform pg_temp.want(not (s->>'releasable')::boolean and s->'release_blockers' ? 'unavailable','ended: '||s::text);
 update public.shopping_offers set unpublish_at=null,expires=current_date-2 where id=p; perform pg_temp.want(not (public.rose_exec_publication_status(c)->>'releasable')::boolean,'expired product releasable');
end $x$$t$);
select pg_temp.run('N4 ready rechecks are bounded and rotate',$t$do $x$ declare c uuid; victim uuid; n int; begin
 update public.rose_exec_settings set capture_from=now()+interval '1 day'; update public.rose_exec_campaigns set status='blocked' where status='ready';
 for i in 1..60 loop c:=pg_temp.make('n4 '||i); perform pg_temp.review(c); end loop;
 update public.rose_exec_campaigns set gate_checked_at=null; perform public.rose_exec_tick();
 select count(gate_checked_at) into n from public.rose_exec_campaigns; perform pg_temp.want(n=50,'first run checked '||n);
 select id into victim from public.rose_exec_campaigns where gate_checked_at is null and status='ready' limit 1;
 update public.shopping_offers set brand_logo='https://example.com/x.png' where id=(select product_id from public.rose_exec_campaigns where id=victim);
 perform pg_temp.want(not pg_temp.live(victim),'live status waited for the worker'); perform public.rose_exec_tick();
 perform pg_temp.want(not exists(select 1 from public.rose_exec_campaigns where status='ready' and gate_checked_at is null) and pg_temp.label(victim)<>'ready','unchecked campaigns were not next');
end $x$$t$);
select pg_temp.run('N6 invisible and symbol-only text is not evidence',$t$do $x$ declare c uuid:=pg_temp.make('n6'); x int; ok boolean; begin
 foreach x in array array[8294,4447,65440,847,65024,9,12644,8203,46,8226] loop ok:=false; begin perform pg_temp.review(c,'approved',repeat(chr(x),30)); exception when raise_exception then ok:=true; end; perform pg_temp.want(ok,'accepted U+'||to_hex(x)); end loop;
 perform pg_temp.review(c,'approved','Vérifié: robe identique, couleur exacte'); perform pg_temp.want(pg_temp.live(c),'accented text refused');
end $x$$t$);
select pg_temp.run('Changed product names the remedy',$t$do $x$ declare c uuid:=pg_temp.make('msg'); m text; begin
 update public.shopping_offers set name='renamed',updated_at=clock_timestamp()+interval '1 second' where id=(select product_id from public.rose_exec_campaigns where id=c);
 begin perform public.rose_exec_attach_affiliate(c,'https://go.shopmy.us/p/TEST-FIXTURE','Synthetic attribution; never a live link'); exception when others then m:=sqlerrm; end;
 perform pg_temp.want(m like '%Assign to executive%','message was: '||coalesce(m,'accepted')); end $x$$t$);
select pg_temp.run('R1 quality cannot be completed without a review',$t$do $x$ declare c uuid:=pg_temp.make('r1'); d uuid:=pg_temp.make('r1b'); o jsonb; ok boolean; who text; begin
 -- Never reviewed, and reviewed but no longer valid.
 perform pg_temp.review(d); update public.shopping_offers set name='r1b changed' where id=(select product_id from public.rose_exec_campaigns where id=d);
 update public.rose_exec_tasks set status='queued' where campaign_id=d and kind='quality';
 foreach who in array array['authenticated','service_role'] loop execute format('set local role %I',who);
  foreach o in array array['{"review_id":"none"}','{"review_id":null}','{"review_id":""}','{}','{"review_id":0}','{"review_id":["none"]}']::jsonb[] loop
   foreach c in array array[c,d] loop ok:=false; begin update public.rose_exec_tasks set status='done',output=o where campaign_id=c and kind='quality'; exception when raise_exception then ok:=true; end;
    perform pg_temp.want(ok,who||' completed quality with '||o::text); end loop;
  end loop; reset role;
 end loop; end $x$$t$);
select pg_temp.run('R2 artwork of the previous product cannot attach after a silent edit',$t$do $x$ declare c uuid:=pg_temp.make('r2'); p uuid; a uuid; rev timestamptz; m text; bump interval; begin
 select product_id into p from public.rose_exec_campaigns where id=c;
 -- Silent edit, the same edit undone, and an updated_at ahead of the clock that never moves again.
 for i in 1..4 loop
  select id,source_revision into a,rev from public.rose_exec_assets where campaign_id=c order by source_revision desc limit 1;
  update public.shopping_offers set name=case i%2 when 1 then 'blue sofa' else 'r2' end,updated_at=case when i=3 then clock_timestamp()+interval '1 hour' else updated_at end where id=p;
  perform public.rose_exec_tick(); m:=null;
  begin perform public.rose_exec_attach_asset(c,a,'Synthetic visual inspection only'); exception when raise_exception then m:=sqlerrm; end;
  perform pg_temp.want(m='Current campaign image not found','step '||i||': '||coalesce(m,'old artwork attached'));
  -- Browsers compare whole milliseconds, so the stale warning needs a different one.
  perform pg_temp.want((select date_trunc('milliseconds',(product->>'source_updated_at')::timestamptz)>date_trunc('milliseconds',rev) from public.rose_exec_campaigns where id=c),'step '||i||': browser would not show it as stale');
  perform pg_temp.fill(p); perform pg_temp.review(c); perform pg_temp.want(pg_temp.live(c),'step '||i||': new artwork treated as stale');
 end loop; end $x$$t$);
select pg_temp.run('R2 one edit refreshes once and new artwork survives later runs and saves',$t$do $x$ declare c uuid:=pg_temp.make('r2b'); p uuid; s jsonb; n int; begin
 select product_id into p from public.rose_exec_campaigns where id=c; update public.shopping_offers set name='r2b edited' where id=p;
 perform public.rose_exec_tick(); select product into s from public.rose_exec_campaigns where id=c; perform pg_temp.fill(p); perform pg_temp.review(c);
 for i in 1..3 loop update public.shopping_offers set updated_at=clock_timestamp()+i*interval '1 minute' where id=p; perform public.rose_exec_tick(); perform public.rose_exec_enqueue(p); end loop;
 select count(*) into n from public.rose_exec_events where campaign_id=c and event='campaign_refreshed';
 perform pg_temp.want(n=1 and (select product=s from public.rose_exec_campaigns where id=c),'refreshed '||n||' times'); perform pg_temp.want(pg_temp.live(c) and pg_temp.label(c)='ready','evidence lost');
 -- The revision must read back identically in any session time zone.
 set local timezone='Asia/Kolkata'; perform pg_temp.want(pg_temp.live(c),'time zone changed the revision'); perform public.rose_exec_attach_asset(c,(select id from public.rose_exec_assets where campaign_id=c order by source_revision desc limit 1),'Synthetic second inspection only');
end $x$$t$);
select pg_temp.run('Price date: having one is reviewed, its value is not',$t$do $x$ declare c uuid; k text; v text; begin
 foreach k in array array['{"imported_price":"5","imported_currency":"USD"}','{"imported_price":"5","imported_currency":"USD","import_price_checked_at":"2026-12-01"}'] loop
  c:=pg_temp.make('pd'); update public.shopping_offers set catalog=k::jsonb where id=(select product_id from public.rose_exec_campaigns where id=c); perform public.rose_exec_tick(); perform pg_temp.fill((select product_id from public.rose_exec_campaigns where id=c)); perform pg_temp.review(c);
  foreach v in array array[null,'','2026-12-20T01:02:03.000Z','2026-12-20T01:02:03.123456+00:00','not a date','2026-12-20T99:99'] loop
   update public.shopping_offers set catalog=catalog||jsonb_build_object('import_price_checked_at',v) where id=(select product_id from public.rose_exec_campaigns where id=c);
   perform pg_temp.want(pg_temp.live(c)=(case when k like '%checked%' then coalesce(v,'') like '2026-12-20T01%' else coalesce(v,'')='' end),k||' -> '||coalesce(v,'null'));
  end loop;
 end loop; end $x$$t$);
select pg_temp.run('Only the homepage placement column is exempt',$t$do $x$ declare c uuid:=pg_temp.make('nf'); p uuid; begin
 select product_id into p from public.rose_exec_campaigns where id=c; perform pg_temp.review(c); update public.shopping_offers set featured=true where id=p; perform pg_temp.want(pg_temp.live(c),'placement dropped approval');
 update public.shopping_offers set catalog='{"deal":{"featured":"B"}}' where id=p; perform pg_temp.want(not pg_temp.live(c),'nested featured ignored');
 update public.shopping_offers set catalog='{"featured":"B"}' where id=p; perform pg_temp.want(not pg_temp.live(c),'catalog featured ignored'); end $x$$t$);
select pg_temp.run('F1 a product that cannot be compared is recorded once and the others continue ('||l||')',format($t$do $x$ declare b uuid:=pg_temp.make('deep'); g uuid:=pg_temp.make('good'); s jsonb; r jsonb; n int; w uuid; begin
 if %L='ready' then perform pg_temp.review(b); end if;
 update public.shopping_offers set catalog=(repeat('{"a":',5000)||'"x"'||repeat('}',5000))::jsonb where id=(select product_id from public.rose_exec_campaigns where id=b);
 update public.shopping_offers set name='good edited' where name='good'; insert into public.shopping_offers(name,category,url,created_at) values('new','fashion','https://example.com/new',now()+interval '1 minute') returning id into w;
 select product into s from public.rose_exec_campaigns where id=b; r:=public.rose_exec_tick(); perform pg_temp.want((r->>'failed')::int>0,'not reported: '||r::text);
 for i in 1..3 loop perform public.rose_exec_tick(); end loop;
 perform pg_temp.want((select product->>'name' from public.rose_exec_campaigns where id=g)='good edited' and exists(select 1 from public.rose_exec_campaigns where product_id=w),'others did not continue');
 perform pg_temp.want((select product=s and status<>'ready' from public.rose_exec_campaigns where id=b) and not exists(select 1 from public.rose_exec_events where campaign_id=b and event in ('campaign_refreshed','source_changed')),'uncomparable product was refreshed');
 select count(*) into n from public.rose_exec_events where campaign_id=b and event='worker_failed' and detail like '%%(refresh)%%'; perform pg_temp.want(n=1,'logged '||n||' times');
 select max(k) into n from (select count(*) k from public.rose_exec_events where campaign_id=b and event='worker_failed' group by detail) x; perform pg_temp.want(n=1,'a step logged '||n||' times');
 update public.shopping_offers set catalog='{"brand":"B"}' where id=(select product_id from public.rose_exec_campaigns where id=b); perform public.rose_exec_tick(); perform public.rose_exec_tick();
 perform pg_temp.want((select product->'catalog'->>'brand' from public.rose_exec_campaigns where id=b)='B' and not exists(select 1 from public.rose_exec_worker_failures where step in ('refresh','process')),'did not recover');
end $x$$t$,l)) from unnest(array['prepared','ready']) l;
select pg_temp.run('F1 a new uncomparable product recovers once its catalog is repaired',$t$do $x$ declare p uuid; c uuid; n int; begin
 insert into public.shopping_offers(name,category,url,catalog) values('new deep','fashion','https://example.com/newdeep',(repeat('{"a":',5000)||'"x"'||repeat('}',5000))::jsonb) returning id into p;
 c:=public.rose_exec_enqueue(p); perform public.rose_exec_tick(); perform public.rose_exec_tick(); update public.shopping_offers set catalog='{"brand":"B"}' where id=p;
 for i in 1..3 loop perform public.rose_exec_tick(); end loop; select count(*) into n from public.rose_exec_events where campaign_id=c and event='campaign_refreshed';
 perform pg_temp.want((select product->'catalog'->>'brand' from public.rose_exec_campaigns where id=c)='B' and n=1 and not exists(select 1 from public.rose_exec_worker_failures where product_id=p),'stuck or looping: '||n||' refreshes'); end $x$$t$);
create function pg_temp.fault() returns trigger language plpgsql as $$ begin
 if current_setting('rose_qa.fault',true)=tg_argv[0] and (case tg_table_name when 'rose_exec_campaigns' then to_jsonb(new)->'product'->>'name' else (select product->>'name' from public.rose_exec_campaigns where id::text=to_jsonb(new)->>'campaign_id') end) like 'bad%' then raise exception 'synthetic fault'; end if; return new; end $$;
create trigger qa_fault before insert on public.rose_exec_campaigns for each row execute function pg_temp.fault('enqueue');
create trigger qa_fault2 before update on public.rose_exec_campaigns for each row execute function pg_temp.fault('campaign');
create trigger qa_fault3 before update on public.rose_exec_tasks for each row execute function pg_temp.fault('task');
select pg_temp.run('R3 one bad product does not stop new products ('||n||' bad)',format($t$do $x$ declare good uuid; r jsonb; begin
 update public.rose_exec_settings set capture_from=now();
 insert into public.shopping_offers(name,category,url,image,created_at) select 'bad '||i,'fashion','https://example.com/bad'||i,'https://example.com/i.png',now()+i*interval '1 ms' from generate_series(1,%s) i;
 insert into public.shopping_offers(name,category,url,image,created_at) values('good','fashion','https://example.com/good','https://example.com/i.png',now()+interval '1 minute') returning id into good;
 perform set_config('rose_qa.fault','enqueue',true); r:=public.rose_exec_tick(); perform public.rose_exec_tick(); perform public.rose_exec_tick();
 perform pg_temp.want(exists(select 1 from public.rose_exec_campaigns where product_id=good and status='blocked'),'good product starved'); perform pg_temp.want((r->>'failed')::int=least(%s,25),'failures not returned: '||r::text);
 perform pg_temp.want((select count(*) from public.rose_exec_events where event='worker_failed' and detail like '%%synthetic fault%%')=%s,'logged '||(select count(*) from public.rose_exec_events where event='worker_failed'));
 perform set_config('rose_qa.fault','',true); for i in 1..3 loop perform public.rose_exec_tick(); end loop;
 perform pg_temp.want(not exists(select 1 from public.rose_exec_worker_failures) and not exists(select 1 from public.shopping_offers o where o.name like 'bad%%' and not exists(select 1 from public.rose_exec_campaigns x where x.product_id=o.id)),'did not recover');
end $x$$t$,n,n,n)) from unnest(array[1,30]) n;
select pg_temp.run('R3 '||f||' faults are isolated, logged once and fail closed',format($t$do $x$ declare b uuid:=pg_temp.make('bad'); g uuid:=pg_temp.make('good'); n int; begin
 perform pg_temp.review(b); perform pg_temp.review(g); update public.shopping_offers set name=name||' edited' where name in ('bad','good');
 perform set_config('rose_qa.fault',%L,true); for i in 1..3 loop perform public.rose_exec_tick(); end loop;
 perform pg_temp.want(pg_temp.label(g)='blocked' and (select product->>'name' from public.rose_exec_campaigns where id=g)='good edited','good product not refreshed'); perform pg_temp.want(not pg_temp.live(b),'bad product live');
 select max(k) into n from (select count(*) k from public.rose_exec_events where event='worker_failed' and campaign_id=b group by detail) x; perform pg_temp.want(n=1,'logged '||coalesce(n,0)||' times');
 perform set_config('rose_qa.fault','',true); perform public.rose_exec_tick(); perform public.rose_exec_tick(); perform pg_temp.want((select product->>'name' from public.rose_exec_campaigns where id=b)='bad edited' and not exists(select 1 from public.rose_exec_worker_failures),'did not recover');
end $x$$t$,f)) from unnest(array['campaign','task']) f;
select case when problem is null then 'PASS: ' else 'FAIL: ' end||name||coalesce(' -> '||problem,'') from result order by id;
do $$ begin if exists(select 1 from result where problem is not null) then raise exception 'Publication gate hardening failed'; end if; end $$;
rollback;
