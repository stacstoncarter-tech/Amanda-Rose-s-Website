-- PROPOSED, NOT APPLIED. Recurring schedules no longer republish an item that someone moved back to draft.
-- Only published items get their next dates. A draft keeps its status and dates; its recurring rule waits,
-- and carries on after an administrator publishes the item again.
-- Changes one function. Same name, owner and permissions. No table or row is changed by this file.
-- Before applying: save the current definition with the release notes. That is the quickest way back, because the
-- earlier version was never in this repository: select pg_get_functiondef('public.rose_advance_schedule_rules()'::regprocedure);
-- Apply it on its own as postgres, before the final backup of the campaign release, then run the pre-flight again.
begin;
set local lock_timeout='3s';
-- Only replaces the existing function, so its owner and permissions are kept. A new one would be open to visitors.
do $check$ begin
 if to_regprocedure('public.rose_advance_schedule_rules()') is null then raise exception 'rose_advance_schedule_rules() does not exist here. Nothing was changed'; end if;
end $check$;
create or replace function public.rose_advance_schedule_rules()
 returns integer
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare r record; next_time timestamptz; changed integer:=0; finish_at timestamptz; start_at timestamptz;
begin
 for r in select * from public.rose_schedule_rules where active and next_at<=now() for update skip locked loop
  -- Drafts are not found here, so they are skipped below. The lock stops a change to draft from slipping in between.
  if r.item_type='content' then
   select publish_at,unpublish_at into start_at,finish_at from public.creator_content where id=r.item_id and status='published' for update;
  else
   select publish_at,unpublish_at into start_at,finish_at from public.shopping_offers where id=r.item_id and status='published' for update;
  end if;
  if start_at is null or finish_at is null or finish_at>now() then continue; end if;
  next_time:=r.next_at;
  for i in 1..240 loop
   exit when next_time>now();
   next_time:=case when r.frequency='weekly' then next_time+make_interval(weeks=>r.interval_count) else next_time+make_interval(months=>r.interval_count) end;
  end loop;
  -- An empty interval gives no date. Without this check the item would lose its end date and stay visible.
  if next_time is null or next_time<=now() then continue; end if;
  if r.item_type='content' then
   update public.creator_content set publish_at=next_time,unpublish_at=next_time+(finish_at-start_at) where id=r.item_id;
  else
   update public.shopping_offers set publish_at=next_time,unpublish_at=next_time+(finish_at-start_at) where id=r.item_id;
  end if;
  update public.rose_schedule_rules set last_at=r.next_at,next_at=next_time where id=r.id;
  changed:=changed+1;
 end loop;
 return changed;
end $function$;
commit;
