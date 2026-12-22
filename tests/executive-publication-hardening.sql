-- Regressions for the independent QA findings on the publication gate. Rolls back; synthetic data only.
-- Each check runs in its own savepoint and reports separately. M1 and the lock tests are in tests/db.
begin;
set local lock_timeout='3s';
\ir db/gate-fixture.sql
create temp table result(id serial,name text,problem text) on commit drop;
create function pg_temp.run(p_name text,p_sql text) returns void language plpgsql as $$ declare m text; begin
 begin
  perform set_config('request.jwt.claim.sub',(select user_id::text from public.shop_admins order by user_id limit 1),true);
  execute p_sql; raise exception 'undo' using errcode='P0099';
 exception when sqlstate 'P0099' then m:=null; when others then m:=sqlerrm; end;
 insert into result(name,problem) values(p_name,m); end $$;

select pg_temp.run('M2 shopper-visible field '||f||' changes silently',format($t$do $x$ declare c uuid:=pg_temp.make('m2'); begin
 perform pg_temp.review(c); perform pg_temp.want(pg_temp.live(c),'not ready to begin with');
 update public.shopping_offers set %s where id=(select product_id from public.rose_exec_campaigns where id=c);
 perform pg_temp.want(not pg_temp.live(c),'still ready'); perform public.rose_exec_tick(); perform pg_temp.want(pg_temp.label(c)<>'ready','label still ready after worker');
end $x$$t$,v)) from (values('brand_logo',$$brand_logo='https://example.com/other.png'$$),('code',$$code='SAVE99'$$),('promo_genre',$$promo_genre='x'$$),('featured',$$featured=true$$),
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
select case when problem is null then 'PASS: ' else 'FAIL: ' end||name||coalesce(' -> '||problem,'') from result order by id;
do $$ begin if exists(select 1 from result where problem is not null) then raise exception 'Publication gate hardening failed'; end if; end $$;
rollback;
