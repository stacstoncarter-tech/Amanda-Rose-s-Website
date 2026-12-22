-- Fail-closed combined review and publication readiness for Executive campaigns.
-- Apply after executive_agent.sql, executive_agent_assets.sql and executive_agent_mobile_capture.sql.
-- Reverse with executive_publication_gate_rollback.sql. Nothing here publishes, exposes private
-- artwork, or changes catalog rows. Administrator attestation is not independent provider proof.
--
-- Privileges: the evidence binding must read storage metadata and the review ledger, which client
-- roles cannot be trusted to supply. Those helpers run only inside SECURITY DEFINER entry points
-- owned by the migration role, and are executable by nobody else. Because current_user is the
-- owner inside such functions, callers are identified by auth.uid() or the active role setting.
-- search_path names pg_temp last: an empty path still searches pg_temp FIRST for type names, which
-- would let a caller's temporary domain run code as the owner. For the same reason definer code here
-- does not call the older rose_exec helpers, whose path is empty.
-- PRE-RELEASE CHECK: pg_cron must run the worker as postgres, supabase_admin or service_role
-- (select username from cron.job where jobname='rose-executive-worker'); any other role is refused.
--
-- CONSUMERS MUST USE rose_exec_publication_status (live). rose_exec_campaigns.status is only a label:
-- product, storage, expiry and administrator-membership changes reach it on the next worker run.
--
-- Locking: campaign row first, then its tasks. A direct update of a task row already holds that row
-- before its trigger can lock the campaign, so it may deadlock with a review or attachment of the same
-- row; PostgreSQL then aborts one side cleanly and nothing partial is saved.
begin;
set local lock_timeout='3s';

create table if not exists public.rose_exec_reviews(
 id bigint generated always as identity primary key,
 campaign_id uuid not null references public.rose_exec_campaigns(id),
 decision text not null check(decision in ('approved','rejected')),
 fingerprint text not null check(fingerprint ~ '^[0-9a-f]{64}$'),
 binding jsonb not null check(jsonb_typeof(binding)='object'),
 checks jsonb not null check(jsonb_typeof(checks)='object'),
 evidence text not null check(length(trim(evidence)) between 20 and 1500 and evidence ~ '[^[:space:]]'),
 offer_status text not null,
 reviewer uuid not null,
 created_at timestamptz not null default clock_timestamp()
);
create index if not exists rose_exec_reviews_campaign_idx on public.rose_exec_reviews(campaign_id,id desc);
alter table public.rose_exec_reviews enable row level security;
-- Readable by administrators; written only by rose_exec_review_campaign.
revoke all on public.rose_exec_reviews from public,anon,authenticated,service_role;
revoke all on sequence public.rose_exec_reviews_id_seq from public,anon,authenticated,service_role;
grant select on public.rose_exec_reviews to authenticated,service_role;
drop policy if exists rose_exec_review_admin_read on public.rose_exec_reviews;
create policy rose_exec_review_admin_read on public.rose_exec_reviews for select to authenticated
 using(exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid())));

create or replace function public.rose_exec_caller_allowed() returns boolean
language sql stable security invoker set search_path=pg_catalog,pg_temp as $$
 select exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid()))
  or current_setting('role',true) in ('postgres','supabase_admin','service_role')
  or (coalesce(current_setting('role',true),'none')='none' and session_user in ('postgres','supabase_admin'));
$$;

-- Whitespace, including invisible Unicode spacing, is not evidence.
create or replace function public.rose_exec_plain_text(p_text text) returns text
language sql immutable security invoker set search_path=pg_catalog,pg_temp as $$
 select btrim(regexp_replace(coalesce(p_text,''),'[[:space:]\u00a0\u00ad\u1680\u180e\u2000-\u200f\u2028-\u202f\u205f-\u2064\u2800\u3000\u3164\ufeff]+',' ','g'));
$$;
-- Null instead of an error for a damaged timestamp, so one bad row cannot break the others.
create or replace function public.rose_exec_safe_time(p_text text) returns timestamptz
language plpgsql stable security invoker set search_path=pg_catalog,pg_temp as $$
begin
 if p_text is null or p_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' then return null; end if;
 return p_text::timestamptz;
exception when others then return null;
end $$;
-- Drafts are allowed: preparation precedes publication. Ended, expired or unknown states are not.
create or replace function public.rose_exec_offer_available(p_offer jsonb) returns boolean
language sql stable security invoker set search_path=pg_catalog,pg_temp set timezone='UTC' as $$
 select coalesce(p_offer->>'category'<>'codes' and p_offer->>'status' in ('draft','published')
  and (p_offer->>'expires' is null or public.rose_exec_safe_time(p_offer->>'expires')>=current_date::timestamptz)
  and (p_offer->>'unpublish_at' is null or public.rose_exec_safe_time(p_offer->>'unpublish_at')>now()),false);
$$;

-- Everything a reviewer approves. Null unless every source is present and current.
-- 'live' holds every catalog column except identity, bookkeeping, derived search fields and publication
-- timing, so publishing a reviewed draft keeps the approval while any other change (including columns
-- added later) requires a new review. Timing is enforced by rose_exec_offer_available instead.
-- The fixed time zone keeps the text identical across sessions.
create or replace function public.rose_exec_publication_binding(p_campaign uuid) returns jsonb
language sql stable security invoker set search_path=pg_catalog,pg_temp set timezone='UTC' as $$
 select jsonb_build_object(
  'campaign',c.id,'product_id',p.id,'product',c.product-'source_updated_at','revision',extract(epoch from public.rose_exec_safe_time(c.product->>'source_updated_at'))::text,
  'live',to_jsonb(p)-array['id','status','publish_at','unpublish_at','created_at','updated_at','catalog_brand_name','catalog_brand_slug','catalog_search_document'],
  'creative',cr.output,'copy',cp.output,'affiliate',f.output,'image',i.output,
  'artwork',jsonb_build_object('asset',a.id,'path',a.object_path,'note',a.source_note,'object',o.id,'version',to_jsonb(o)->>'version','etag',to_jsonb(o)->'metadata'->>'eTag','updated',extract(epoch from o.updated_at)::text),
  'likeness',jsonb_build_object('asset',r.id,'path',r.object_path,'note',r.source_note,'object',ro.id,'version',to_jsonb(ro)->>'version','etag',to_jsonb(ro)->'metadata'->>'eTag','updated',extract(epoch from ro.updated_at)::text))
 from public.rose_exec_campaigns c
 join public.shopping_offers p on p.id=c.product_id and public.rose_exec_offer_available(to_jsonb(p))
  and c.product-'source_updated_at'=jsonb_build_object('name',p.name,'category',p.category,'url',p.url,'image',p.image,'description',p.description,'catalog',p.catalog)
 join public.rose_exec_tasks cr on cr.campaign_id=c.id and cr.kind='creative' and cr.status='done'
 join public.rose_exec_tasks cp on cp.campaign_id=c.id and cp.kind='copy' and cp.status='done' and public.rose_exec_plain_text(cp.output->>'caption')<>''
 join public.rose_exec_tasks f on f.campaign_id=c.id and f.kind='affiliate' and f.status='done'
  and f.output->>'verification_method'='administrator_attestation' and length(public.rose_exec_plain_text(f.output->>'evidence'))>=20
  and f.output->>'url' ~* '^https://([a-z0-9-]+[.])?shopmy[.]us/[^[:space:]]+$'
 join public.rose_exec_tasks i on i.campaign_id=c.id and i.kind='image' and i.status='done' and length(public.rose_exec_plain_text(i.output->>'evidence'))>=20
 join public.rose_exec_assets a on a.id::text=i.output->>'asset_id' and a.kind='campaign_image' and a.campaign_id=c.id and a.source_revision=public.rose_exec_safe_time(c.product->>'source_updated_at')
  and length(public.rose_exec_plain_text(a.source_note))>=20
 join public.rose_exec_assets r on r.id=a.reference_id and r.kind='likeness' and length(public.rose_exec_plain_text(r.source_note))>=20
 join storage.buckets b on b.id='rose-executive-assets' and b.public is false
 join storage.objects o on o.bucket_id=b.id and o.name=a.object_path and o.updated_at is not null
 join storage.objects ro on ro.bucket_id=b.id and ro.name=r.object_path and ro.updated_at is not null
 where c.id=p_campaign and c.status<>'archived';
$$;
create or replace function public.rose_exec_binding_fingerprint(p_binding jsonb) returns text
language sql immutable security invoker set search_path=pg_catalog,pg_temp as $$
 select encode(sha256(convert_to(p_binding::text,'UTF8')),'hex');
$$;
-- The latest review if it approves exactly the current evidence, its reviewer is still an administrator,
-- and a product that was public when reviewed has not been withdrawn. A draft that is published and later
-- returned to draft after review looks like the draft that was reviewed, and stays approved.
-- Restoring byte-identical evidence makes the same approval valid again until the worker clears it.
create or replace function public.rose_exec_valid_review(p_campaign uuid) returns bigint
language sql stable security invoker set search_path=pg_catalog,pg_temp as $$
 select v.id from (select * from public.rose_exec_reviews x where x.campaign_id=p_campaign order by x.id desc limit 1) v
 join public.shop_admins m on m.user_id=v.reviewer
 join public.rose_exec_campaigns c on c.id=v.campaign_id
 join public.shopping_offers p on p.id=c.product_id and (v.offer_status<>'published' or p.status='published')
 where v.decision='approved' and v.fingerprint=public.rose_exec_binding_fingerprint(public.rose_exec_publication_binding(p_campaign));
$$;
-- Approved: valid review plus the quality task completed by that same review.
create or replace function public.rose_exec_publication_approved(p_campaign uuid) returns boolean
language sql stable security invoker set search_path=pg_catalog,pg_temp as $$
 select exists(select 1 from public.rose_exec_tasks t where t.campaign_id=p_campaign and t.kind='quality' and t.status='done'
  and t.output->>'review_id'=public.rose_exec_valid_review(p_campaign)::text);
$$;
-- Ready: approved, and not held or archived by an administrator.
create or replace function public.rose_exec_publication_ready(p_campaign uuid) returns boolean
language sql stable security invoker set search_path=pg_catalog,pg_temp as $$
 select public.rose_exec_publication_approved(p_campaign)
  and exists(select 1 from public.rose_exec_campaigns c where c.id=p_campaign and c.status not in ('blocked','archived'));
$$;

-- Read-only status and publication preview. Always computed live, never from the stored campaign label.
create or replace function public.rose_exec_publication_status(p_campaign uuid) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare c public.rose_exec_campaigns; p public.shopping_offers; b jsonb; v public.rose_exec_reviews; fp text; missing text[]:='{}'; k text; is_ready boolean; is_approved boolean; is_current boolean;
begin
 if not public.rose_exec_caller_allowed() then raise exception 'Executive administrator access required' using errcode='42501'; end if;
 select * into c from public.rose_exec_campaigns where id=p_campaign;
 if not found then return jsonb_build_object('campaign_id',p_campaign,'ready',false,'state','unknown','missing',jsonb_build_array('campaign')); end if;
 select * into p from public.shopping_offers where id=c.product_id and category<>'codes';
 is_current:=p.id is not null and public.rose_exec_safe_time(c.product->>'source_updated_at') is not null
  and c.product-'source_updated_at'=jsonb_build_object('name',p.name,'category',p.category,'url',p.url,'image',p.image,'description',p.description,'catalog',p.catalog);
 b:=public.rose_exec_publication_binding(p_campaign);
 fp:=public.rose_exec_binding_fingerprint(b);
 is_approved:=public.rose_exec_publication_approved(p_campaign);
 is_ready:=public.rose_exec_publication_ready(p_campaign);
 select * into v from public.rose_exec_reviews where campaign_id=p_campaign order by id desc limit 1;
 if c.status='archived' then missing:=missing||'campaign'::text; end if;
 if is_current is not true then missing:=missing||'product'::text;
 elsif not public.rose_exec_offer_available(to_jsonb(p)) then missing:=missing||'product_unavailable'::text; end if;
 foreach k in array array['creative','copy','affiliate','image'] loop
  if not exists(select 1 from public.rose_exec_tasks t where t.campaign_id=c.id and t.kind=k and t.status='done') then missing:=missing||k; end if;
 end loop;
 if b is null and cardinality(missing)=0 then missing:=missing||'evidence'::text; end if;
 return jsonb_build_object('campaign_id',c.id,'ready',is_ready,'approved',is_approved,'fingerprint',fp,'missing',to_jsonb(missing),
  'state',case when is_ready then 'ready' when is_approved then 'on_hold' when b is null then 'incomplete' when v.id is null then 'review_required'
   when v.fingerprint=fp and v.decision='rejected' then 'rejected' else 'review_outdated' end,
  'review',case when v.id is null then null else jsonb_build_object('decision',v.decision,'evidence',v.evidence,'created_at',v.created_at,'matches',coalesce(v.fingerprint=fp,false)) end,
  'preview',case when b is null then null else jsonb_build_object('product_id',c.product_id,'name',c.product->>'name','offer_status',p.status,'retailer_url',c.product->>'url',
   'affiliate_url',b->'affiliate'->>'url','caption',b->'copy'->>'caption','artwork_path',b->'artwork'->>'path','artwork_asset',b->'artwork'->>'asset') end,
  'publication',jsonb_build_object('available',false,'owner_decisions',jsonb_build_array('public_artwork_hosting','affiliate_link_placement')));
end $$;
create or replace function public.rose_exec_publication_queue(p_campaigns uuid[]) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare x uuid; result jsonb:='[]';
begin
 if not public.rose_exec_caller_allowed() then raise exception 'Executive administrator access required' using errcode='42501'; end if;
 if p_campaigns is null or cardinality(p_campaigns)>100 then raise exception 'Request 1 to 100 campaigns'; end if;
 -- One unreadable campaign is reported as not ready; the rest are still returned.
 foreach x in array p_campaigns loop
  begin result:=result||jsonb_build_array(public.rose_exec_publication_status(x));
  exception when others then result:=result||jsonb_build_array(jsonb_build_object('campaign_id',x,'ready',false,'approved',false,'state','unknown','missing',jsonb_build_array('evidence')));
  end;
 end loop;
 return result;
end $$;

-- The only way to complete quality. A signed-in administrator reviews the exact evidence they were shown.
create or replace function public.rose_exec_review_campaign(p_campaign uuid,p_fingerprint text,p_decision text,p_checks jsonb,p_evidence text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare me uuid:=(select auth.uid()); c public.rose_exec_campaigns; b jsonb; fp text; q uuid; k text; checks jsonb:='{}'; rid bigint; offer_state text; note text:=public.rose_exec_plain_text(p_evidence);
begin
 if me is null or not exists(select 1 from public.shop_admins a where a.user_id=me) then raise exception 'A signed-in administrator must review' using errcode='42501'; end if;
 if p_decision is null or p_decision not in ('approved','rejected') then raise exception 'Choose approve or reject'; end if;
 if length(note)<20 or length(p_evidence)>1500 then raise exception 'Document the combined review (20 to 1500 characters)'; end if;
 foreach k in array array['product_accuracy','authorized_likeness','claims_and_disclosure','affiliate_attribution'] loop
  if p_decision='approved' and (p_checks->k) is distinct from 'true'::jsonb then raise exception 'Approval requires every check: %',k; end if;
  checks:=checks||jsonb_build_object(k,coalesce(p_checks->k='true'::jsonb,false));
 end loop;
 select * into c from public.rose_exec_campaigns where id=p_campaign for update;
 if not found or c.status='archived' then raise exception 'Unknown or archived campaign'; end if;
 -- The campaign lock already excludes every task writer (see rose_exec_guard_task).
 select status into offer_state from public.shopping_offers where id=c.product_id for share;
 b:=public.rose_exec_publication_binding(p_campaign);
 if b is null then raise exception 'Campaign evidence is incomplete or out of date'; end if;
 fp:=public.rose_exec_binding_fingerprint(b);
 if p_fingerprint is distinct from fp then raise exception 'Campaign changed since it was displayed; refresh and review again'; end if;
 insert into public.rose_exec_reviews(campaign_id,decision,fingerprint,binding,checks,evidence,offer_status,reviewer)
  values(c.id,p_decision,fp,b,checks,btrim(p_evidence,E' \t\r\n'),offer_state,me) returning id into rid;
 select id into q from public.rose_exec_tasks where campaign_id=c.id and kind='quality';
 if q is null then raise exception 'Quality task missing'; end if;
 update public.rose_exec_tasks set status=case p_decision when 'approved' then 'done' else 'blocked' end,updated_at=clock_timestamp(),
  reason=case p_decision when 'approved' then 'Combined review approved for the current evidence' else 'Combined review rejected; correct the evidence and review again' end,
  output=jsonb_build_object('decision',p_decision,'review_id',rid,'fingerprint',fp,'evidence',btrim(p_evidence,E' \t\r\n'),'recorded_at',clock_timestamp())
  where id=q;
 insert into public.rose_exec_events(campaign_id,event,detail) values(c.id,'combined_review_'||p_decision,'Administrator review '||rid||' recorded; nothing was published.');
 update public.rose_exec_campaigns set status=case p_decision when 'approved' then 'ready' else 'blocked' end,updated_at=clock_timestamp() where id=c.id;
 return public.rose_exec_publication_status(c.id);
end $$;

-- Guards apply to every writer, including direct administrator table updates.
-- Permission is checked first so other callers always get the same refusal, whatever the campaign's state.
create or replace function public.rose_exec_guard_campaign() returns trigger language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $$
begin
 if not public.rose_exec_caller_allowed() then raise exception 'Executive administrator access required' using errcode='42501'; end if;
 if new.status='ready' then
  if tg_op='INSERT' then raise exception 'A new campaign cannot be ready'; end if;
  -- The updated campaign row is already locked here, which excludes uncommitted task changes.
  if new.id is distinct from old.id or new.product_id is distinct from old.product_id or new.product is distinct from old.product or not public.rose_exec_publication_approved(old.id) then
   raise exception 'Ready requires an approved combined review of the current evidence';
  end if;
 end if;
 return new;
end $$;
create or replace function public.rose_exec_guard_task() returns trigger language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $$
begin
 if not public.rose_exec_caller_allowed() then raise exception 'Executive administrator access required' using errcode='42501'; end if;
 -- Always lock the campaign, whatever its label: this closes the gap between editing evidence in one
 -- transaction and marking the campaign ready in another.
 perform 1 from public.rose_exec_campaigns c
  where c.id in (case when tg_op<>'INSERT' then old.campaign_id end,case when tg_op<>'DELETE' then new.campaign_id end) order by c.id for update;
 if tg_op='DELETE' then return old; end if;
 if new.status='done' and new.kind='distribution' then raise exception 'No verified publishing adapter exists; distribution cannot be completed'; end if;
 if new.status='done' and new.kind='quality' and (new.output->>'review_id') is distinct from coalesce(public.rose_exec_valid_review(new.campaign_id)::text,'none') then
  raise exception 'Quality requires an approved combined review of the current evidence';
 end if;
 return new;
end $$;
create or replace function public.rose_exec_demote_campaign() returns trigger language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $$
begin
 update public.rose_exec_campaigns c set status='queued',updated_at=clock_timestamp()
  where c.status='ready' and c.id in (case when tg_op<>'INSERT' then old.campaign_id end,case when tg_op<>'DELETE' then new.campaign_id end)
   and not public.rose_exec_publication_approved(c.id);
 return null;
end $$;
drop trigger if exists rose_exec_guard_campaign on public.rose_exec_campaigns;
create trigger rose_exec_guard_campaign before insert or update on public.rose_exec_campaigns for each row execute function public.rose_exec_guard_campaign();
drop trigger if exists rose_exec_guard_task on public.rose_exec_tasks;
create trigger rose_exec_guard_task before insert or update or delete on public.rose_exec_tasks for each row execute function public.rose_exec_guard_task();
drop trigger if exists rose_exec_demote_campaign on public.rose_exec_tasks;
create trigger rose_exec_demote_campaign after insert or update or delete on public.rose_exec_tasks for each row execute function public.rose_exec_demote_campaign();

-- Legacy entry point: affiliate keeps its signature but uses the attested path; URL-only images and
-- free-text quality can no longer complete a task.
create or replace function public.rose_exec_record_output(p_campaign uuid,p_kind text,p_url text,p_evidence text) returns void language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
begin
 perform public.rose_exec_assert_admin();
 if length(public.rose_exec_plain_text(p_evidence))<20 then raise exception 'Document actual verification and provenance'; end if;
 if p_kind='affiliate' then perform public.rose_exec_attach_affiliate(p_campaign,p_url,p_evidence);
 elsif p_kind='image' then raise exception 'Register and attach private campaign artwork instead of an image URL';
 elsif p_kind='quality' then raise exception 'Use rose_exec_review_campaign for the combined review';
 else raise exception 'Unsupported external output'; end if;
end $$;
create or replace function public.rose_exec_tick() returns jsonb language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
declare s public.rose_exec_settings%rowtype; c public.rose_exec_campaigns%rowtype; t public.rose_exec_tasks%rowtype; p record; n integer:=0; new_count integer:=0; name text; cat text; new_state text; gate jsonb;
begin
 perform public.rose_exec_assert_admin();
 if not pg_try_advisory_xact_lock(76230291) then return jsonb_build_object('status','busy'); end if;
 select * into s from public.rose_exec_settings where id=true for update;
 if s.paused then return jsonb_build_object('status','paused'); end if;
 -- New products only: do not flood the queue with the entire existing catalog.
 for p in select o.id from public.shopping_offers o where o.category<>'codes' and o.created_at>=s.capture_from
  and not exists(select 1 from public.rose_exec_campaigns x where x.product_id=o.id)
  order by o.created_at,o.id limit 25 loop
  perform public.rose_exec_enqueue(p.id); new_count:=new_count+1;
 end loop;
 -- A ready campaign must still match its combined review; otherwise it returns to the queue.
 update public.rose_exec_campaigns x set status='queued',updated_at=clock_timestamp()
  where x.status='ready' and not coalesce((public.rose_exec_publication_status(x.id)->>'ready')::boolean,false);
 -- Reconcile changed source snapshots; preserve campaign ID and invalidate old verification.
 for p in select o.id from public.shopping_offers o join public.rose_exec_campaigns x on x.product_id=o.id
  where o.category<>'codes' and (x.status='archived' or public.rose_exec_safe_time(x.product->>'source_updated_at') is null
   -- Publishing may only move updated_at. Keep complete, reviewable evidence; otherwise refresh as before.
   or (o.updated_at is distinct from public.rose_exec_safe_time(x.product->>'source_updated_at') and coalesce(public.rose_exec_publication_status(x.id)->>'state','') not in ('ready','on_hold','review_required'))
   or (x.product-'source_updated_at') is distinct from jsonb_build_object('name',o.name,'category',o.category,'url',o.url,'image',o.image,'description',o.description,'catalog',o.catalog))
  order by o.updated_at,o.id limit 25 loop
  perform public.rose_exec_enqueue(p.id);
 end loop;
 for c in select x.* from public.rose_exec_campaigns x where x.status<>'archived' and not exists(select 1 from public.shopping_offers o where o.id=x.product_id and o.category<>'codes') limit 25 for update skip locked loop
  update public.rose_exec_campaigns set status='archived',updated_at=now() where id=c.id;
  insert into public.rose_exec_events(campaign_id,event,detail) values(c.id,'source_removed','Catalog product removed or changed to a code.');
 end loop;
 for c in select x.* from public.rose_exec_campaigns x where x.status in ('queued','processing','blocked') and
  (x.status<>'blocked' or exists(select 1 from public.rose_exec_tasks y where y.campaign_id=x.id and y.status='queued'))
  order by x.updated_at,x.id limit 50 for update skip locked loop
  name:=c.product->>'name'; cat:=c.product->>'category';
  gate:=public.rose_exec_publication_status(c.id);
  if not exists(select 1 from public.shopping_offers o where o.id=c.product_id and o.updated_at=public.rose_exec_safe_time(c.product->>'source_updated_at'))
   and coalesce(gate->>'state','') not in ('ready','on_hold','review_required') then
   update public.rose_exec_campaigns set status='archived',updated_at=now() where id=c.id;
   insert into public.rose_exec_events(campaign_id,event,detail) values(c.id,'source_changed','Product removed or edited; campaign archived to prevent stale publication.');
   continue;
  end if;
  -- Quality evidence only counts while it matches the current combined review.
  if exists(select 1 from public.rose_exec_tasks y where y.campaign_id=c.id and y.kind='quality' and y.status='done')
   and not coalesce((gate->>'approved')::boolean,false) then
   perform public.rose_exec_task_state(y.id,'queued','Reviewed evidence changed; combined review required','{}'::jsonb)
    from public.rose_exec_tasks y where y.campaign_id=c.id and y.kind='quality';
  end if;
  for t in select * from public.rose_exec_tasks where campaign_id=c.id and status<>'done'
   order by array_position(array['creative','copy','affiliate','image','quality','distribution'],kind) loop
   if not exists(select 1 from public.rose_exec_agents a where a.id=t.agent_id and active) then
    update public.rose_exec_tasks set agent_id=public.rose_exec_specialist(t.kind) where id=t.id;
   end if;
   case t.kind
   when 'creative' then
    perform public.rose_exec_task_state(t.id,'done','Three-view creative brief prepared',jsonb_build_object('product',name,'reference_image',c.product->>'image','category',cat,'shots',jsonb_build_array(
     case when cat='fashion' then 'Full-length editorial look: exact garments, color, cut and proportions' when cat='beauty' then 'Beauty portrait with accurate packaging and product placement' else 'Lifestyle composition with true product scale and identity' end,
     'Detail view: preserve materials, marks, and styling; no invented features','Everyday lifestyle view using authorized Amanda reference photos'),
     'requirements','Confirm authorized likeness and source image rights; label digitally generated imagery; do not imply actual use.'));
   when 'copy' then
    perform public.rose_exec_task_state(t.id,'done','Disclosure-ready draft created',jsonb_build_object('caption','Discover '||name||' in the Amanda Rose shop. Affiliate disclosure: Amanda may earn a commission if you purchase through an affiliate link. Digitally generated product illustration where applicable.','note','Use only after affiliate verification; no claims of personal experience.'));
   when 'affiliate' then perform public.rose_exec_task_state(t.id,'blocked','Requires authorized ShopMy connection and verified commissionable link');
   when 'image' then perform public.rose_exec_task_state(t.id,'blocked','Requires approved Amanda reference assets and real image generation provider/output');
   when 'quality' then
    if t.output->>'decision' is distinct from 'rejected' then
     perform public.rose_exec_task_state(t.id,'blocked','Requires combined review of the current image, product fidelity, authorized likeness and affiliate attribution');
    end if;
   when 'distribution' then perform public.rose_exec_task_state(t.id,'blocked','Requires verified website/social publishing adapters and confirmed publication receipts');
   end case;
  end loop;
  new_state:='blocked';
  -- An approved campaign that is blocked was held by an administrator; the worker never releases it.
  if c.status<>'blocked' and not exists(select 1 from public.rose_exec_tasks where campaign_id=c.id and kind<>'distribution' and status<>'done')
   and coalesce((public.rose_exec_publication_status(c.id)->>'ready')::boolean,false) then new_state:='ready'; end if;
  update public.rose_exec_campaigns set status=new_state,updated_at=now() where id=c.id;
  n:=n+1;
 end loop;
 update public.rose_exec_settings set last_tick=now() where id=true;
 return jsonb_build_object('status','ran','enqueued',new_count,'processed',n);
end $$;

-- Remove readiness granted before this gate existed.
update public.rose_exec_campaigns c set status='queued',updated_at=clock_timestamp()
 where c.status='ready' and not public.rose_exec_publication_approved(c.id);

revoke all on function public.rose_exec_caller_allowed(),public.rose_exec_plain_text(text),public.rose_exec_safe_time(text),public.rose_exec_offer_available(jsonb),
 public.rose_exec_valid_review(uuid),public.rose_exec_publication_approved(uuid),public.rose_exec_publication_binding(uuid),public.rose_exec_binding_fingerprint(jsonb),
 public.rose_exec_publication_ready(uuid),public.rose_exec_guard_campaign(),public.rose_exec_guard_task(),public.rose_exec_demote_campaign(),
 public.rose_exec_publication_status(uuid),public.rose_exec_publication_queue(uuid[]),public.rose_exec_review_campaign(uuid,text,text,jsonb,text)
 from public,anon,authenticated,service_role;
-- The worker and legacy entry point run as the caller and need these two pure text helpers.
grant execute on function public.rose_exec_plain_text(text),public.rose_exec_safe_time(text) to authenticated,service_role;
grant execute on function public.rose_exec_publication_status(uuid),public.rose_exec_publication_queue(uuid[]) to authenticated,service_role;
grant execute on function public.rose_exec_review_campaign(uuid,text,text,jsonb,text) to authenticated;
notify pgrst,'reload schema';
commit;
