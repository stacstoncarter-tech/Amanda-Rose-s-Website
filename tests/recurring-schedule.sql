-- Synthetic data. Run by tests/db/recurring-schedule.sh in a disposable database.
\set ON_ERROR_STOP 1
create table creator_content(id uuid primary key default gen_random_uuid(),name text,status text not null,publish_at timestamptz,unpublish_at timestamptz);
create table shopping_offers(like creator_content including all);
create table rose_schedule_rules(id uuid primary key default gen_random_uuid(),item_type text not null,item_id uuid not null,frequency text not null,interval_count integer default 1,next_at timestamptz not null,last_at timestamptz,active boolean not null default true,unique(item_type,item_id));
-- Refuses to create the function where it is missing.
\set ON_ERROR_STOP 0
\i database/recurring_schedule_keep_drafts.sql
rollback;
\set ON_ERROR_STOP 1
do $t$ begin assert to_regprocedure('public.rose_advance_schedule_rules()') is null,'a missing function was created'; end $t$;
create function rose_advance_schedule_rules() returns integer language sql security definer set search_path to 'public' as 'select -1';
revoke all on function rose_advance_schedule_rules() from public;
\i database/recurring_schedule_keep_drafts.sql
do $t$ begin assert (select prosecdef and proconfig=array['search_path=public'] and not exists(select 1 from aclexplode(proacl) where grantee=0) from pg_proc where proname='rose_advance_schedule_rules'),'permissions changed'; end $t$;
do $t$
declare k text; tab text; f text; n integer; a record; b record; r record; x uuid; step interval; begin
 foreach k in array array['content','product'] loop foreach f in array array['weekly','monthly'] loop
  tab:=case k when 'content' then 'creator_content' else 'shopping_offers' end; step:=case f when 'weekly' then interval '7 days' else interval '1 month' end;
  -- Draft whose dates have ended: untouched, however often the job runs, and its rule waits.
  execute format('insert into %I(name,status,publish_at,unpublish_at) values($1,$2,now()-interval ''3 days'',now()-interval ''1 day'') returning id',tab) into x using 'draft','draft';
  insert into rose_schedule_rules(item_type,item_id,frequency,next_at) values(k,x,f,now()-interval '3 days') returning * into r;
  execute format('select * from %I where id=$1',tab) into a using x;
  for i in 1..3 loop select rose_advance_schedule_rules() into n; assert n=0,k||' draft was counted'; end loop;
  execute format('select * from %I where id=$1',tab) into b using x; assert a=b,k||' draft was changed';
  assert (select s=r from rose_schedule_rules s where id=r.id),k||' draft rule was changed';
  -- A person publishes it again: it carries on, once, with the same length of time on show.
  execute format('update %I set status=''published'' where id=$1',tab) using x;
  select rose_advance_schedule_rules() into n; assert n=1,k||' republished item did not move';
  execute format('select * from %I where id=$1',tab) into b using x;
  assert b.status='published' and b.publish_at>now() and b.publish_at<=now()+step and b.unpublish_at-b.publish_at=interval '2 days',k||' wrong new dates';
  assert (select next_at=b.publish_at and last_at=r.next_at from rose_schedule_rules where id=r.id),k||' rule not advanced';
  select rose_advance_schedule_rules() into n; assert n=0,k||' moved twice';
  -- Still showing, or without an end date: left alone.
  execute format('update %I set publish_at=now()-interval ''1 day'',unpublish_at=now()+interval ''1 day'' where id=$1',tab) using x; update rose_schedule_rules set next_at=now()-interval '1 day' where id=r.id;
  select rose_advance_schedule_rules() into n; assert n=0,k||' moved while showing';
  execute format('update %I set unpublish_at=null where id=$1',tab) using x; select rose_advance_schedule_rules() into n; assert n=0,k||' without an end moved';
  delete from rose_schedule_rules where id=r.id;
  -- An empty interval never empties the dates.
  execute format('insert into %I(name,status,publish_at,unpublish_at) values($1,$2,now()-interval ''3 days'',now()-interval ''1 day'') returning id',tab) into x using 'none','published';
  insert into rose_schedule_rules(item_type,item_id,frequency,interval_count,next_at) values(k,x,f,null,now()-interval '3 days');
  select rose_advance_schedule_rules() into n; execute format('select * from %I where id=$1',tab) into b using x;
  assert n=0 and b.unpublish_at<now() and b.publish_at is not null,k||' empty interval changed the dates'; delete from rose_schedule_rules where item_id=x;
 end loop; end loop;
 -- A draft or a missing item must not lend its dates to the next rule, or stop it.
 insert into rose_schedule_rules(item_type,item_id,frequency,next_at) values('product',gen_random_uuid(),'weekly',now()-interval '9 days');
 insert into creator_content(name,status,publish_at,unpublish_at) values('d','draft',now()-interval '9 days',now()-interval '8 days'),('p','published',now()-interval '5 days',now()-interval '4 days');
 insert into rose_schedule_rules(item_type,item_id,frequency,next_at) select 'content',id,'weekly',publish_at from creator_content where name in ('d','p') order by name;
 select rose_advance_schedule_rules() into n; assert n=1,'expected only the published item to move';
 assert (select status='draft' and publish_at<now() from creator_content where name='d') and (select publish_at>now() from creator_content where name='p'),'mixed run';
end $t$;
\echo PASS recurring items: drafts stay drafts, published items move on, both item types, weekly and monthly
