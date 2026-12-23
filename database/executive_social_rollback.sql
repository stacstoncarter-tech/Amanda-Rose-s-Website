-- Reverses executive_social.sql. Run BEFORE executive_publication_release_rollback.sql.
-- Posts already on Instagram or Facebook are NOT removed. The history is kept, because it is the only record that
-- stops a campaign from being posted twice after reapplying. Sending is off afterwards, also after reapplying.
begin;
set local lock_timeout='3s';
do $$ begin
 if exists(select 1 from public.rose_social_posts where state in ('sending','removing')) then raise exception 'A post is being sent or removed right now. Wait ten minutes, let the sender run once, and try again'; end if;
end $$;
update public.rose_social_settings set enabled=false,instagram_enabled=false,facebook_enabled=false;
with v as (update public.rose_social_posts set state='cancelled',reason='social_publishing_rolled_back' where state in ('scheduled','preparing') returning id)
 insert into public.rose_social_events(post_id,event,reason) select id,'cancelled','social_publishing_rolled_back' from v;
drop trigger if exists rose_social_release_down on public.rose_exec_releases;
do $$ declare f regprocedure; begin
 for f in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace and proname like 'rose\_social\_%' and proname<>'rose_social_guard' order by (prorettype='public.rose_exec_releases'::regtype) loop execute format('drop function %s',f); end loop;
end $$;
notify pgrst,'reload schema';
commit;
