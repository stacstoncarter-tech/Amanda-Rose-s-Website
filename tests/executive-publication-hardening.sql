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
 perform public.rose_exec_attach_affiliate(c,'https://go.shopmy.us/p/TEST-FIXTURE',repeat(E'\n\t',15)); perform pg_temp.want(public.rose_exec_publication_status(c)->>'fingerprint' is null,'blank attribution is reviewable');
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
select case when problem is null then 'PASS: ' else 'FAIL: ' end||name||coalesce(' -> '||problem,'') from result order by id;
do $$ begin if exists(select 1 from result where problem is not null) then raise exception 'Publication gate hardening failed'; end if; end $$;
rollback;
