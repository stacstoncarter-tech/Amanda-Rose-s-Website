-- READ-ONLY look at the image queue: the $0 limits, the switches and the last results. One SELECT; it changes nothing.
-- Paste all of it into the SQL editor and run it as "postgres". First row: OVERALL.
--   STOP = switch the engine off and find out why.  LOOK = a person should read this row.  PASS / NOTE = fine.
-- It cannot see Cloudflare's own plan or usage. Compare row 4 with Workers AI in Cloudflare's dashboard.
with l as (select * from public.rose_image_limits where provider='cloudflare'),e as (select * from public.rose_image_engines where kind='cloudflare'),
s as (select coalesce(paused,false) as paused from public.rose_exec_settings where id),
u as (select coalesce(sum(neurons) filter(where day=public.rose_image_day(clock_timestamp())),0) as today,coalesce(sum(calls) filter(where day=public.rose_image_day(clock_timestamp())),0) as calls,coalesce(sum(neurons),0) as ever,coalesce(sum(calls),0) as ever_calls,coalesce(max(neurons),0) as highest from public.rose_image_usage),
w as (select x.*,exists(select 1 from public.shop_admins a where a.user_id=x.user_id) as admin from public.rose_image_workers x),
job as (select case when to_regclass('cron.job') is null then 'pg_cron is not here' else coalesce(substring(query_to_xml('select schedule||case when active then '''' else '' but switched off'' end as v from cron.job where jobname=''rose-image-worker''',false,true,'')::text from '<v>([^<]*)</v>'),'not scheduled') end as v),
q as (select count(*) filter(where status='queued') as waiting,count(*) filter(where status='running') as running,count(*) filter(where status='succeeded') as made,count(*) filter(where status='failed') as failed,count(*) filter(where status in ('stale','cancelled')) as dropped,
  count(*) filter(where status='failed' and finished_at>clock_timestamp()-interval '1 day') as failed_today,count(*) filter(where status='queued' and next_attempt_at<clock_timestamp()-interval '30 minutes') as late,
  (select string_agg(c||' x'||n,', ' order by c) from (select error_code c,count(*) n from public.rose_image_jobs where error_code is not null and created_at>clock_timestamp()-interval '7 days' group by 1) z) as codes from public.rose_image_jobs),
rows(n,item,result,detail) as (
 select 1,'Likeness photos stay here',case when likeness_transfer then 'STOP' else 'PASS' end,case when likeness_transfer then 'Sending likeness photos to Cloudflare is ON. Note: '||coalesce(likeness_transfer_note,'none') else 'No likeness photo can be sent' end from l
 union all select 2,'Daily limit',case when daily_neurons>2000 then 'LOOK' else 'PASS' end,daily_neurons||' neurons a day, about '||daily_neurons/110||' images. Cloudflare gives 10,000 a day free; this database never allows more than 5,000' from l
 union all select 3,'Never above the free allowance',case when highest>5000 then 'STOP' else 'PASS' end,'Highest day so far: '||highest||' neurons, counted before each call' from u
 union all select 4,'Counted today (UTC) and in total','NOTE',today||' neurons in '||calls||' calls today; '||ever||' in '||ever_calls||' calls in total. Cloudflare must not show more than this, unless the account is used elsewhere too' from u
 union all select 5,'Engine',case when enabled and on_now>1 then 'STOP' when enabled then 'NOTE' else 'PASS' end,case when enabled then 'ON'||case when automatic then ', automatic' else ', on request only' end else 'Off' end||'. Free plan: '||coalesce(free_plan_confirmation,'not confirmed')||'. Terms: '||coalesce(terms_confirmation,'not confirmed') from (select *,count(*) filter(where enabled) over() as on_now from e) z
 union all select 6,'Test pattern engine',case when enabled then 'STOP' else 'PASS' end,case when enabled then 'It is on. It must stay off here' else 'Off' end from public.rose_image_engines where kind='test'
 union all select 7,'Provider pause',case when stopped_until>clock_timestamp() and stop_reason='provider_configuration' then 'STOP' when stopped_until>clock_timestamp() then 'LOOK' else 'PASS' end,
  case when stopped_until>clock_timestamp() then 'No calls until '||to_char(stopped_until at time zone 'UTC','YYYY-MM-DD HH24:MI "UTC"')||': '||coalesce(stop_reason,'?')||case when stop_reason='provider_configuration' then '. Cloudflare refused the token or the account' else '' end else 'None' end from l
 union all select 8,'Worker account',case when count(*) filter(where admin)>0 or count(*) filter(where active)>1 then 'STOP' when count(*) filter(where active)=0 then 'LOOK' else 'PASS' end,
  count(*) filter(where active)||' active, last seen '||coalesce(to_char(max(last_seen_at) at time zone 'UTC','YYYY-MM-DD HH24:MI "UTC"'),'never')||case when count(*) filter(where admin)>0 then '. ONE IS ALSO AN ADMINISTRATOR' else '' end from w
 union all select 9,'Requests',case when late>0 and exists(select 1 from e where enabled) and not (select paused from s) and not exists(select 1 from l where stopped_until>clock_timestamp()) then 'STOP' when failed_today>0 then 'LOOK' else 'PASS' end,
  format('%s waiting (%s for over 30 minutes), %s running, %s made, %s failed (%s in the last day), %s dropped. Codes this week: %s',waiting,late,running,made,failed,failed_today,dropped,coalesce(codes,'none')) from q
 union all select 10,'Drafts from the worker','NOTE',count(*)||' attached or saved, all private, typed AI and unreviewed until a person decides' from public.rose_image_jobs where asset_id is not null
 union all select 11,'Every worker picture is typed AI',case when count(*)=0 then 'PASS' else 'STOP' end,count(*)||' with another type' from public.rose_image_jobs j join public.rose_exec_assets a on a.id=j.asset_id where a.image_type is distinct from 'ai'
 union all select 12,'Schedule','NOTE',v||case when (select paused from s) then '. The Executive worker is paused, so nothing is made' else '' end from job
)
select result,item,detail from (select 0 as n,'OVERALL' as item,case when bool_or(result='STOP') then 'STOP' when bool_or(result='LOOK') then 'LOOK' else 'PASS' end as result,'Checked '||to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD HH24:MI "UTC"') as detail from rows
 union all select n,item,result,detail from rows) x order by n;
