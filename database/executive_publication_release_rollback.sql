-- Reverses executive_publication_release.sql. Run BEFORE executive_publication_gate_rollback.sql.
-- Every product page returns to its retailer link at once. The publication history is kept for audit.
-- DOES NOT DELETE FILES: Supabase blocks deleting stored files by SQL. The bucket is made private, so public
-- addresses stop working apart from copies already cached. Delete the files in the Storage dashboard;
-- reapplying is refused until the bucket is empty.
begin;
set local lock_timeout='3s';
update public.rose_exec_releases set state='down',end_reason='Website publishing was rolled back' where state<>'down';
update storage.buckets set public=false where id='rose-campaign-public';
drop policy if exists rose_campaign_public_insert on storage.objects;
drop policy if exists rose_campaign_public_delete on storage.objects;
drop policy if exists rose_campaign_public_read on storage.objects;
drop function if exists public.rose_public_campaign(uuid);
drop function if exists public.rose_exec_release_problems(uuid);
create or replace function public.rose_exec_publication_status(p_campaign uuid) returns jsonb
language plpgsql stable security invoker set search_path=pg_catalog,pg_temp as $$
begin
 perform public.rose_exec_assert_admin();
 if current_user in ('postgres','service_role','supabase_admin') then return public.rose_exec_publication_state(p_campaign); end if;
 return public.rose_exec_publication_admin(p_campaign);
end $$;
create or replace function public.rose_exec_guard_task() returns trigger language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $$
begin
 -- Always lock the campaign, whatever its label: this closes the gap between editing evidence in one
 -- transaction and marking the campaign ready in another.
 perform 1 from public.rose_exec_campaigns c
  where c.id in (case when tg_op<>'INSERT' then old.campaign_id end,case when tg_op<>'DELETE' then new.campaign_id end) order by c.id for update;
 if tg_op='DELETE' then return old; end if;
 if new.status='done' and new.kind='distribution' then raise exception 'No verified publishing adapter exists; distribution cannot be completed'; end if;
 if new.status='done' and new.kind='quality' and ((new.output->>'review_id')=public.rose_exec_valid_review(new.campaign_id)::text) is not true then
  raise exception 'Quality requires an approved combined review of the current evidence';
 end if;
 return new;
end $$;
drop function if exists public.rose_exec_release_info(uuid,jsonb);
drop function if exists public.rose_exec_release_takedown(uuid);
drop function if exists public.rose_exec_release_publish(uuid,text);
drop function if exists public.rose_exec_release_prepare(uuid,text);
drop function if exists public.rose_exec_release_check(uuid,text);
drop function if exists public.rose_exec_release_file_ok(public.rose_exec_releases);
drop function if exists public.rose_exec_release_reason();
drop function if exists public.rose_exec_release_receipt(public.rose_exec_releases);
drop trigger if exists rose_exec_release_guard on public.rose_exec_releases;
drop trigger if exists rose_exec_release_ended on public.rose_exec_releases;
drop function if exists public.rose_exec_release_guard();
drop function if exists public.rose_exec_release_ended();
drop function if exists public.rose_exec_release_actor();
notify pgrst,'reload schema';
commit;
