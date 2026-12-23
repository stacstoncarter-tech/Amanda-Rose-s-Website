-- Fail-closed combined review and publication readiness for Executive campaigns.
-- Apply after executive_agent.sql, executive_agent_assets.sql and executive_agent_mobile_capture.sql.
-- Reverse with executive_publication_gate_rollback.sql. Nothing here publishes, exposes private
-- artwork, or changes catalog rows. Administrator attestation is not independent provider proof.
--
-- Privileges: evidence and the review ledger are read only by SECURITY DEFINER helpers that clients
-- cannot execute. The public status functions run as the caller: rose_exec_assert_admin decides access
-- exactly as it does for the existing executive functions (postgres, supabase_admin, service_role, a
-- trusted definer wrapper, or a signed-in administrator). Only a signed-in administrator can review.
-- search_path names pg_temp last: an empty path still searches pg_temp FIRST for type names, which
-- would let a caller's temporary domain run code as the owner. Definer code does not call the older
-- rose_exec helpers, whose path is empty.
--
-- CONSUMERS: anything that publishes MUST check "releasable" from rose_exec_publication_status at the
-- moment of publishing. "ready" only means the evidence is approved; the product may still be a draft or
-- scheduled. rose_exec_campaigns.status is a display label that can lag both.
--
-- PRE-RELEASE CHECKS
-- 1. Before applying: select jobname,username,command,active from cron.job where command ilike '%rose_exec_tick%';
--    After applying: confirm rose_exec_settings.last_tick advances on a scheduled run that processes at
--    least one campaign, and that cron.job_run_details shows that run succeeded.
-- 2. select column_name,data_type,is_generated from information_schema.columns where table_schema='public' and table_name='shopping_offers';
--    select tgname from pg_trigger where tgrelid='public.shopping_offers'::regclass and not tgisinternal;
--    Approval covers every column not excluded in rose_exec_publication_binding. Adding a non-empty column
--    later, or having one that changes by itself (a view counter, for example), drops approvals.
-- 3. Does anything update shopping_offers.updated_at? Shop Manager does not send it, so this file does not
--    rely on it. Record the answer: the trigger list above, plus
--    select p.oid::regprocedure from pg_proc p where p.prosrc ilike '%shopping_offers%' and p.prosrc ilike '%updated_at%';
-- 4. After a scheduled run: select * from public.rose_exec_worker_failures; it should be empty. last_tick still
--    advances when individual products fail.
--
-- IMAGE TYPE: visitors are told how a campaign image was made, so an administrator records one of three types
-- with the artwork: 'photo' (a real photo), 'layout' (made from a real photo or product image, no AI) or 'ai'
-- (any part made or changed with AI). There is no default. Artwork without a type, which includes everything
-- registered before this file, cannot be reviewed or published. The database cannot tell whether the type is
-- true: the administrator who records it and the one who reviews it both attest to it.
--
-- NEVER wrap rose_exec_review_campaign in a SECURITY DEFINER function: it trusts the signed-in user it
-- sees, so a wrapper could let someone else's action count as that administrator's review.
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
-- Lets each worker run recheck a bounded batch of ready campaigns, least recently checked first.
alter table public.rose_exec_campaigns add column if not exists gate_checked_at timestamptz;
-- How the artwork was made. Null means not recorded. The rollback keeps this column.
alter table public.rose_exec_assets add column if not exists image_type text constraint rose_exec_assets_image_type_check
 check(image_type is null or (kind='campaign_image' and image_type in ('photo','layout','ai')));
-- Products the worker could not process. One row per product and step, removed when the step succeeds, so
-- a problem is logged once and the product moves to the back of the queue instead of blocking it.
create table if not exists public.rose_exec_worker_failures(
 product_id uuid not null, step text not null, error text not null, attempts integer not null default 1,
 first_at timestamptz not null default clock_timestamp(), last_at timestamptz not null default clock_timestamp(), primary key(product_id,step)
);
alter table public.rose_exec_worker_failures enable row level security;
revoke all on public.rose_exec_worker_failures from public,anon,authenticated,service_role;
grant select,insert,update,delete on public.rose_exec_worker_failures to authenticated,service_role;
drop policy if exists rose_exec_admin on public.rose_exec_worker_failures;
create policy rose_exec_admin on public.rose_exec_worker_failures for all to authenticated
 using(exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid())))
 with check(exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid())));
alter table public.rose_exec_reviews enable row level security;
-- Readable by administrators; written only by rose_exec_review_campaign.
revoke all on public.rose_exec_reviews from public,anon,authenticated,service_role;
revoke all on sequence public.rose_exec_reviews_id_seq from public,anon,authenticated,service_role;
grant select on public.rose_exec_reviews to authenticated,service_role;
drop policy if exists rose_exec_review_admin_read on public.rose_exec_reviews;
create policy rose_exec_review_admin_read on public.rose_exec_reviews for select to authenticated
 using(exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid())));

-- Null instead of an error for a damaged timestamp, so one bad row cannot break the others.
create or replace function public.rose_exec_safe_time(p_text text) returns timestamptz
language plpgsql stable security invoker set search_path=pg_catalog,pg_temp as $$
begin
 if p_text is null or p_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}' then return null; end if;
 return p_text::timestamptz;
exception when others then return null;
end $$;
-- Evidence must be readable: whitespace and invisible characters do not count, and at least ten letters
-- or digits are required.
create or replace function public.rose_exec_plain_text(p_text text) returns text
language sql immutable security invoker set search_path=pg_catalog,pg_temp as $$
 select btrim(regexp_replace(coalesce(p_text,''),'[[:space:]\u00a0\u00ad\u034f\u115f\u1160\u1680\u17b4\u17b5\u180b-\u180f\u2000-\u200f\u2028-\u202f\u205f-\u206f\u2800\u3000\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff0-\ufff8]+',' ','g'));
$$;
create or replace function public.rose_exec_evidence_ok(p_text text) returns boolean
language sql immutable security invoker set search_path=pg_catalog,pg_temp as $$
 select length(public.rose_exec_plain_text(p_text))>=20 and length(regexp_replace(public.rose_exec_plain_text(p_text),'[^[:alnum:]]','','g'))>=10;
$$;
-- Product content with storage differences removed: Shop Manager saves missing text as '', trims it, fills
-- absent price fields with null and normalises line endings. Differences in line breaks and repeated spaces
-- are deliberately ignored even though a page that preserves whitespace could show them. The price-check
-- time is bookkeeping, but the storefront shows a price only when it is a valid date, so whether there is
-- one counts as content; which date it is does not.
create or replace function public.rose_exec_content(p_value jsonb) returns jsonb
language plpgsql immutable security invoker set search_path=pg_catalog,pg_temp as $$
declare k text; v jsonb; r jsonb:='{}'; t text;
begin
 if p_value is null or jsonb_typeof(p_value)<>'object' then return coalesce(p_value,'{}'::jsonb); end if;
 for k,v in select * from jsonb_each(p_value) loop
  if v in ('null'::jsonb,'[]'::jsonb) then continue; end if;
  if k='import_price_checked_at' and v#>>'{}' ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])(T([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9]([.][0-9]+)?)?(Z|[+-][0-9]{2}:[0-9]{2})?)?$' then v:='true'::jsonb; end if;
  if jsonb_typeof(v)='string' then
   t:=btrim(regexp_replace(v#>>'{}','[[:space:]]+',' ','g')); if t='' then continue; end if; v:=to_jsonb(t);
  elsif jsonb_typeof(v)='object' then v:=public.rose_exec_content(v); if v='{}'::jsonb then continue; end if;
  end if;
  r:=r||jsonb_build_object(k,v);
 end loop;
 return r;
end $$;
-- Does a campaign's product snapshot still describe the live product? Timestamps alone do not matter.
create or replace function public.rose_exec_same_product(p_snapshot jsonb,p_offer public.shopping_offers) returns boolean
language sql stable security invoker set search_path=pg_catalog,pg_temp as $$
 select coalesce(p_offer.id is not null and p_offer.category<>'codes' and public.rose_exec_safe_time(p_snapshot->>'source_updated_at') is not null
  and (p_snapshot-'source_updated_at'=x.live or public.rose_exec_content(p_snapshot-'source_updated_at')=public.rose_exec_content(x.live)),false)
 from (select jsonb_build_object('name',p_offer.name,'category',p_offer.category,'url',p_offer.url,'image',p_offer.image,'description',p_offer.description,'catalog',p_offer.catalog) as live) x;
$$;
-- The same answer for queries over many products: null when the comparison itself fails (for example on a
-- catalog nested thousands of levels deep), so one product cannot stop the others. Callers must handle null.
create or replace function public.rose_exec_try_same_product(p_snapshot jsonb,p_offer public.shopping_offers) returns boolean
language plpgsql stable security invoker set search_path=pg_catalog,pg_temp as $$
begin return public.rose_exec_same_product(p_snapshot,p_offer);
exception when others then return null; end $$;
-- Drafts are allowed: preparation precedes publication. Ended, expired or unknown states are not.
create or replace function public.rose_exec_offer_available(p_offer jsonb) returns boolean
language sql stable security invoker set search_path=pg_catalog,pg_temp set timezone='UTC' as $$
 select coalesce(p_offer->>'category'<>'codes' and p_offer->>'status' in ('draft','published')
  and (p_offer->>'expires' is null or public.rose_exec_safe_time(p_offer->>'expires')>=current_date::timestamptz)
  and (p_offer->>'unpublish_at' is null or public.rose_exec_safe_time(p_offer->>'unpublish_at')>now()),false);
$$;

-- Everything a reviewer approves. Null unless every source is present and current.
-- 'live' holds every catalog column except identity, bookkeeping, derived search fields, the homepage
-- placement column ("featured") and publication timing, so publishing a reviewed draft keeps the approval while any other change (including columns
-- added later) requires a new review. Timing is enforced by rose_exec_offer_available instead.
-- The fixed time zone keeps the text identical across sessions.
create or replace function public.rose_exec_publication_binding(p_campaign uuid) returns jsonb
language sql stable security invoker set search_path=pg_catalog,pg_temp set timezone='UTC' as $$
 select jsonb_build_object(
  'campaign',c.id,'product_id',p.id,'revision',extract(epoch from public.rose_exec_safe_time(c.product->>'source_updated_at'))::text,
  'live',public.rose_exec_content(to_jsonb(p)-array['id','featured','status','publish_at','unpublish_at','created_at','updated_at','catalog_brand_name','catalog_brand_slug','catalog_search_document']),
  'creative',cr.output,'copy',cp.output,'affiliate',f.output,'image',i.output,
  'artwork',jsonb_build_object('asset',a.id,'path',a.object_path,'note',a.source_note,'type',a.image_type,'object',o.id,'version',to_jsonb(o)->>'version','etag',to_jsonb(o)->'metadata'->>'eTag','updated',extract(epoch from o.updated_at)::text),
  'likeness',jsonb_build_object('asset',r.id,'path',r.object_path,'note',r.source_note,'object',ro.id,'version',to_jsonb(ro)->>'version','etag',to_jsonb(ro)->'metadata'->>'eTag','updated',extract(epoch from ro.updated_at)::text))
 from public.rose_exec_campaigns c
 join public.shopping_offers p on p.id=c.product_id and public.rose_exec_offer_available(to_jsonb(p)) and public.rose_exec_same_product(c.product,p)
 join public.rose_exec_tasks cr on cr.campaign_id=c.id and cr.kind='creative' and cr.status='done'
 join public.rose_exec_tasks cp on cp.campaign_id=c.id and cp.kind='copy' and cp.status='done' and public.rose_exec_plain_text(cp.output->>'caption')<>''
 join public.rose_exec_tasks f on f.campaign_id=c.id and f.kind='affiliate' and f.status='done'
  and f.output->>'verification_method'='administrator_attestation' and public.rose_exec_evidence_ok(f.output->>'evidence')
  and f.output->>'url' ~* '^https://([a-z0-9-]+[.])?shopmy[.]us/[^[:space:]]+$'
 join public.rose_exec_tasks i on i.campaign_id=c.id and i.kind='image' and i.status='done' and public.rose_exec_evidence_ok(i.output->>'evidence')
 join public.rose_exec_assets a on a.id::text=i.output->>'asset_id' and a.kind='campaign_image' and a.campaign_id=c.id and a.source_revision=public.rose_exec_safe_time(c.product->>'source_updated_at')
  and public.rose_exec_evidence_ok(a.source_note) and a.image_type in ('photo','layout','ai')
 join public.rose_exec_assets r on r.id=a.reference_id and r.kind='likeness' and public.rose_exec_evidence_ok(r.source_note)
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

-- Live status and publication preview, never taken from the stored label. Internal: no access check.
create or replace function public.rose_exec_publication_state(p_campaign uuid) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare c public.rose_exec_campaigns; p public.shopping_offers; b jsonb; v public.rose_exec_reviews; fp text; missing text[]:='{}'; k text; is_ready boolean; is_approved boolean; hold text[]:='{}';
begin
 select * into c from public.rose_exec_campaigns where id=p_campaign;
 if not found then return jsonb_build_object('campaign_id',p_campaign,'ready',false,'approved',false,'releasable',false,'release_blockers',jsonb_build_array('not_ready'),'state','unknown','missing',jsonb_build_array('campaign')); end if;
 select * into p from public.shopping_offers where id=c.product_id and category<>'codes';
 b:=public.rose_exec_publication_binding(p_campaign);
 fp:=public.rose_exec_binding_fingerprint(b);
 is_approved:=public.rose_exec_publication_approved(p_campaign);
 is_ready:=public.rose_exec_publication_ready(p_campaign);
 select * into v from public.rose_exec_reviews where campaign_id=p_campaign order by id desc limit 1;
 if c.status='archived' then missing:=missing||'campaign'::text; end if;
 if not public.rose_exec_same_product(c.product,p) then missing:=missing||'product'::text;
 elsif not public.rose_exec_offer_available(to_jsonb(p)) then missing:=missing||'product_unavailable'::text; end if;
 foreach k in array array['creative','copy','affiliate','image'] loop
  if not exists(select 1 from public.rose_exec_tasks t where t.campaign_id=c.id and t.kind=k and t.status='done') then missing:=missing||k; end if;
 end loop;
 if exists(select 1 from public.rose_exec_tasks t join public.rose_exec_assets a on a.id::text=t.output->>'asset_id' where t.campaign_id=c.id and t.kind='image' and t.status='done' and a.image_type is null) then missing:=missing||'image_type'::text; end if;
 if b is null and cardinality(missing)=0 then missing:=missing||'evidence'::text; end if;
 if not is_ready then hold:=hold||'not_ready'::text; end if;
 if p.status is distinct from 'published' then hold:=hold||'not_published'::text; end if;
 if p.publish_at>now() then hold:=hold||'scheduled'::text; end if;
 if not public.rose_exec_offer_available(to_jsonb(p)) then hold:=hold||'unavailable'::text; end if;
 return jsonb_build_object('campaign_id',c.id,'ready',is_ready,'approved',is_approved,'releasable',cardinality(hold)=0,'release_blockers',to_jsonb(hold),'fingerprint',fp,'missing',to_jsonb(missing),
  'state',case when is_ready then 'ready' when is_approved then 'on_hold' when b is null then 'incomplete' when v.id is null then 'review_required'
   when v.fingerprint=fp and v.decision='rejected' then 'rejected' else 'review_outdated' end,
  'review',case when v.id is null then null else jsonb_build_object('decision',v.decision,'evidence',v.evidence,'created_at',v.created_at,'matches',coalesce(v.fingerprint=fp,false)) end,
  'preview',case when b is null then null else jsonb_build_object('product_id',c.product_id,'name',c.product->>'name','offer_status',p.status,'retailer_url',c.product->>'url',
   'affiliate_url',b->'affiliate'->>'url','caption',b->'copy'->>'caption','artwork_path',b->'artwork'->>'path','artwork_asset',b->'artwork'->>'asset','image_type',b->'artwork'->>'type') end,
  'publication',jsonb_build_object('available',false,'owner_decisions',jsonb_build_array('public_artwork_hosting','affiliate_link_placement')));
end $$;
-- Entry for signed-in administrators, who may not execute the internal function themselves.
create or replace function public.rose_exec_publication_admin(p_campaign uuid) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
begin
 if not exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid())) then raise exception 'Executive administrator access required' using errcode='42501'; end if;
 return public.rose_exec_publication_state(p_campaign);
end $$;
create or replace function public.rose_exec_publication_status(p_campaign uuid) returns jsonb
language plpgsql stable security invoker set search_path=pg_catalog,pg_temp as $$
begin
 perform public.rose_exec_assert_admin();
 if current_user in ('postgres','service_role','supabase_admin') then return public.rose_exec_publication_state(p_campaign); end if;
 return public.rose_exec_publication_admin(p_campaign);
end $$;
create or replace function public.rose_exec_publication_queue(p_campaigns uuid[]) returns jsonb
language plpgsql stable security invoker set search_path=pg_catalog,pg_temp as $$
declare x uuid; result jsonb:='[]';
begin
 perform public.rose_exec_assert_admin();
 if p_campaigns is null or cardinality(p_campaigns)>100 then raise exception 'Request 1 to 100 campaigns'; end if;
 -- One unreadable campaign is reported as not ready; the rest are still returned.
 foreach x in array p_campaigns loop
  begin result:=result||jsonb_build_array(public.rose_exec_publication_status(x));
  exception when others then result:=result||jsonb_build_array(jsonb_build_object('campaign_id',x,'ready',false,'approved',false,'releasable',false,'release_blockers',jsonb_build_array('not_ready'),'state','unknown','missing',jsonb_build_array('evidence')));
  end;
 end loop;
 return result;
end $$;

-- The only way to complete quality. A signed-in administrator reviews the exact evidence they were shown.
create or replace function public.rose_exec_review_campaign(p_campaign uuid,p_fingerprint text,p_decision text,p_checks jsonb,p_evidence text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare me uuid:=(select auth.uid()); c public.rose_exec_campaigns; b jsonb; fp text; q uuid; k text; checks jsonb:='{}'; rid bigint; offer_state text;
begin
 if me is null or not exists(select 1 from public.shop_admins a where a.user_id=me) then raise exception 'A signed-in administrator must review' using errcode='42501'; end if;
 if p_decision is null or p_decision not in ('approved','rejected') then raise exception 'Choose approve or reject'; end if;
 if not public.rose_exec_evidence_ok(p_evidence) or length(p_evidence)>1500 then raise exception 'Document the combined review (20 to 1500 readable characters)'; end if;
 foreach k in array array['product_accuracy','authorized_likeness','image_type','claims_and_disclosure','affiliate_attribution'] loop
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
 return public.rose_exec_publication_state(c.id);
end $$;

-- Records how campaign artwork was made. Artwork records cannot be edited otherwise. Correcting a recorded
-- type also takes the artwork off the campaign and empties the review result, so it has to be looked at,
-- attached and reviewed again, even if the type is changed back.
create or replace function public.rose_exec_set_image_type(p_asset uuid,p_type text) returns text
language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $$
declare me uuid:=(select auth.uid()); c uuid; before text;
begin
 if me is null or not exists(select 1 from public.shop_admins a where a.user_id=me) then raise exception 'A signed-in administrator must record the image type' using errcode='42501'; end if;
 if p_type is null or p_type not in ('photo','layout','ai') then raise exception 'Choose how the image was made: a real photo, a layout made from a photo, or AI'; end if;
 select campaign_id into c from public.rose_exec_assets where id=p_asset and kind='campaign_image';
 if not found then raise exception 'Unknown campaign artwork'; end if;
 perform 1 from public.rose_exec_campaigns where id=c for update;
 select image_type into before from public.rose_exec_assets where id=p_asset for update;
 if before is not distinct from p_type then return p_type; end if;
 update public.rose_exec_assets set image_type=p_type where id=p_asset;
 insert into public.rose_exec_events(campaign_id,event,detail) values(c,'image_type_recorded','Artwork '||p_asset||': '||coalesce(before,'not recorded')||' to '||p_type||', by administrator '||me||'.');
 if before is not null and exists(select 1 from public.rose_exec_tasks t where t.campaign_id=c and t.kind='image' and t.output->>'asset_id'=p_asset::text) then
  update public.rose_exec_tasks set status='blocked',output='{}'::jsonb,reason='The image type was corrected; look at the artwork and attach it again',updated_at=clock_timestamp() where campaign_id=c and kind='image';
  update public.rose_exec_tasks set status='queued',output='{}'::jsonb,reason='The image type was corrected; combined review required',updated_at=clock_timestamp() where campaign_id=c and kind='quality';
 end if;
 return p_type;
end $$;

-- Guards apply to every writer, including direct administrator table updates.
-- Runs first and as the caller, so refusals never depend on the campaign's state.
create or replace function public.rose_exec_guard_caller() returns trigger language plpgsql volatile security invoker set search_path=pg_catalog,pg_temp as $$
begin perform public.rose_exec_assert_admin(); return case when tg_op='DELETE' then old else new end; end $$;
create or replace function public.rose_exec_guard_campaign() returns trigger language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $$
begin
 -- Only a move to ready, or a change of product while ready, needs the check; bookkeeping does not.
 if new.status='ready' and (tg_op='INSERT' or old.status<>'ready' or new.id is distinct from old.id or new.product_id is distinct from old.product_id or new.product is distinct from old.product) then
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
create or replace function public.rose_exec_demote_campaign() returns trigger language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $$
begin
 update public.rose_exec_campaigns c set status='queued',updated_at=clock_timestamp()
  where c.status='ready' and c.id in (case when tg_op<>'INSERT' then old.campaign_id end,case when tg_op<>'DELETE' then new.campaign_id end)
   and not public.rose_exec_publication_approved(c.id);
 return null;
end $$;
-- Triggers fire in name order: a_caller precedes the guards.
drop trigger if exists rose_exec_a_caller on public.rose_exec_campaigns;
create trigger rose_exec_a_caller before insert or update on public.rose_exec_campaigns for each row execute function public.rose_exec_guard_caller();
drop trigger if exists rose_exec_a_caller on public.rose_exec_tasks;
create trigger rose_exec_a_caller before insert or update or delete on public.rose_exec_tasks for each row execute function public.rose_exec_guard_caller();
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
 if not public.rose_exec_evidence_ok(p_evidence) then raise exception 'Document actual verification and provenance'; end if;
 if p_kind='affiliate' then perform public.rose_exec_attach_affiliate(p_campaign,p_url,p_evidence);
 elsif p_kind='image' then raise exception 'Register and attach private campaign artwork instead of an image URL';
 elsif p_kind='quality' then raise exception 'Use rose_exec_review_campaign for the combined review';
 else raise exception 'Unsupported external output'; end if;
end $$;
-- Saving a product without changing its content (publishing, for example) no longer discards evidence or
-- blocks attaching it. A content change still resets everything.
create or replace function public.rose_exec_enqueue(p_product uuid) returns uuid language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
declare p public.shopping_offers%rowtype; c uuid; k text; snapshot jsonb; same boolean;
begin
 perform public.rose_exec_assert_admin();
 select * into p from public.shopping_offers where id=p_product and category<>'codes';
 if not found then raise exception 'Product not found or is a discount code'; end if;
 snapshot:=jsonb_build_object('name',p.name,'category',p.category,'url',p.url,'image',p.image,'description',p.description,'catalog',p.catalog,'source_updated_at',p.updated_at);
 insert into public.rose_exec_campaigns(product_id,product) values(p.id,snapshot)
 on conflict(product_id) do nothing returning id into c;
 if c is null then
  select id into c from public.rose_exec_campaigns where product_id=p.id for update;
  select status<>'archived' and public.rose_exec_try_same_product(product,p) into same from public.rose_exec_campaigns where id=c;
  -- Null: one side cannot be compared. If it is the live product (forced here by differing names), stop
  -- before changing anything, or every run would refresh it again. If only the old snapshot, replace it.
  if same is null and public.rose_exec_try_same_product(snapshot||jsonb_build_object('name',p.name||'?'),p) is null then
   raise exception 'Product details cannot be compared; the catalog data may be damaged or nested too deeply';
  end if;
  if same is not true then
   -- A new revision every time, because edits often leave updated_at alone: artwork registered for the
   -- previous content must not attach. Always later than any registered artwork, by at least the
   -- millisecond that browsers compare.
   snapshot:=snapshot||jsonb_build_object('source_updated_at',greatest(p.updated_at,clock_timestamp(),
    (select max(a.source_revision)+interval '1 millisecond' from public.rose_exec_assets a where a.campaign_id=c)));
   update public.rose_exec_campaigns set product=snapshot,status='queued',updated_at=now() where id=c;
   update public.rose_exec_tasks set status='queued',reason='Source changed; re-verify campaign',output='{}'::jsonb,updated_at=now() where campaign_id=c;
   insert into public.rose_exec_events(campaign_id,event,detail) values(c,'campaign_refreshed','Catalog revision changed; previous evidence invalidated.');
  end if;
  return c;
 end if;
 foreach k in array array['creative','copy','affiliate','image','quality','distribution'] loop
  insert into public.rose_exec_tasks(campaign_id,kind,agent_id) values(c,k,public.rose_exec_specialist(k));
 end loop;
 insert into public.rose_exec_events(campaign_id,event,detail) values(c,'campaign_queued','Executive delegated campaign for '||p.name);
 return c;
end $$;
create or replace function public.rose_exec_current_campaign(p_campaign uuid)
returns public.rose_exec_campaigns language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
declare c public.rose_exec_campaigns;
begin
 perform public.rose_exec_assert_admin();
 select * into c from public.rose_exec_campaigns where id=p_campaign for update;
 if not found or c.status='archived' then raise exception 'Unknown or archived campaign'; end if;
 if not exists(select 1 from public.shopping_offers o where o.id=c.product_id and public.rose_exec_same_product(c.product,o)) then
  raise exception 'Product details changed after this campaign was prepared. In the Executive Command Center press "Assign to executive again" on this campaign, then attach the evidence again';
 end if;
 return c;
end $$;
-- Records a worker failure; the activity log gets one entry when it starts or its error changes.
create or replace function public.rose_exec_worker_failed(p_product uuid,p_step text,p_error text) returns void language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
declare before text; e text:=left(p_error,300);
begin
 perform public.rose_exec_assert_admin();
 select error into before from public.rose_exec_worker_failures where product_id=p_product and step=p_step;
 insert into public.rose_exec_worker_failures(product_id,step,error) values(p_product,p_step,e)
  on conflict(product_id,step) do update set error=excluded.error,attempts=rose_exec_worker_failures.attempts+1,last_at=clock_timestamp();
 if before is distinct from e then
  insert into public.rose_exec_events(campaign_id,event,detail) values((select id from public.rose_exec_campaigns where product_id=p_product),'worker_failed',
   'Product '||p_product||' could not be processed ('||p_step||'): '||e||'. Other products continue; it is retried on later runs.');
 end if;
end $$;
-- Each product runs in its own savepoint, and the queries that select products must not call anything that
-- can fail on one row. Permission errors still stop the run: they affect every product.
create or replace function public.rose_exec_tick() returns jsonb language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
declare s public.rose_exec_settings%rowtype; c public.rose_exec_campaigns%rowtype; t public.rose_exec_tasks%rowtype; p record; n integer:=0; new_count integer:=0; failed integer:=0; name text; cat text; new_state text; gate jsonb;
begin
 perform public.rose_exec_assert_admin();
 if not pg_try_advisory_xact_lock(76230291) then return jsonb_build_object('status','busy'); end if;
 select * into s from public.rose_exec_settings where id=true for update;
 if s.paused then return jsonb_build_object('status','paused'); end if;
 -- New products only: do not flood the queue with the entire existing catalog.
 for p in select o.id from public.shopping_offers o where o.category<>'codes' and o.created_at>=s.capture_from
  and not exists(select 1 from public.rose_exec_campaigns x where x.product_id=o.id)
  order by (select f.last_at from public.rose_exec_worker_failures f where f.product_id=o.id and f.step='enqueue') nulls first,o.created_at,o.id limit 25 loop
  begin
   perform public.rose_exec_enqueue(p.id);
   delete from public.rose_exec_worker_failures where product_id=p.id and step='enqueue';
   new_count:=new_count+1;
  exception when insufficient_privilege then raise;
   when others then failed:=failed+1; perform public.rose_exec_worker_failed(p.id,'enqueue',sqlerrm);
  end;
 end loop;
 -- Recheck up to 50 ready labels, least recently checked first. Live status does not wait for this.
 for p in select x.id,x.product_id from public.rose_exec_campaigns x where x.status='ready'
  order by (select f.last_at from public.rose_exec_worker_failures f where f.product_id=x.product_id and f.step='recheck') nulls first,x.gate_checked_at nulls first,x.id limit 50 for update skip locked loop
  begin
   if coalesce((public.rose_exec_publication_status(p.id)->>'ready')::boolean,false) then
    update public.rose_exec_campaigns set gate_checked_at=clock_timestamp() where id=p.id;
   else
    update public.rose_exec_campaigns set status='queued',gate_checked_at=clock_timestamp(),updated_at=clock_timestamp() where id=p.id;
   end if;
   delete from public.rose_exec_worker_failures where product_id=p.product_id and step='recheck';
  exception when insufficient_privilege then raise;
   when others then failed:=failed+1; perform public.rose_exec_worker_failed(p.product_id,'recheck',sqlerrm);
    -- A label that cannot be verified is withdrawn.
    begin update public.rose_exec_campaigns set status='queued',gate_checked_at=clock_timestamp(),updated_at=clock_timestamp() where id=p.id;
    exception when insufficient_privilege then raise; when others then null; end;
  end;
 end loop;
 -- Reconcile changed source snapshots; preserve campaign ID and invalidate old verification.
 -- A product that cannot be compared is also selected: rose_exec_enqueue then fails inside its savepoint
 -- before changing anything, which records the failure instead of refreshing on every run.
 for p in select o.id from public.shopping_offers o join public.rose_exec_campaigns x on x.product_id=o.id
  where o.category<>'codes' and (x.status='archived' or public.rose_exec_try_same_product(x.product,o) is not true)
  order by (select f.last_at from public.rose_exec_worker_failures f where f.product_id=o.id and f.step='refresh') nulls first,o.updated_at,o.id limit 25 loop
  begin
   perform public.rose_exec_enqueue(p.id);
   delete from public.rose_exec_worker_failures where product_id=p.id and step='refresh';
  exception when insufficient_privilege then raise;
   when others then failed:=failed+1; perform public.rose_exec_worker_failed(p.id,'refresh',sqlerrm);
  end;
 end loop;
 for c in select x.* from public.rose_exec_campaigns x where x.status<>'archived' and not exists(select 1 from public.shopping_offers o where o.id=x.product_id and o.category<>'codes')
  order by (select f.last_at from public.rose_exec_worker_failures f where f.product_id=x.product_id and f.step='archive') nulls first,x.id limit 25 for update skip locked loop
  begin
   update public.rose_exec_campaigns set status='archived',updated_at=now() where id=c.id;
   insert into public.rose_exec_events(campaign_id,event,detail) values(c.id,'source_removed','Catalog product removed or changed to a code.');
   delete from public.rose_exec_worker_failures where product_id=c.product_id and step='archive';
  exception when insufficient_privilege then raise;
   when others then failed:=failed+1; perform public.rose_exec_worker_failed(c.product_id,'archive',sqlerrm);
  end;
 end loop;
 for c in select x.* from public.rose_exec_campaigns x where x.status in ('queued','processing','blocked') and
  (x.status<>'blocked' or exists(select 1 from public.rose_exec_tasks y where y.campaign_id=x.id and y.status='queued'))
  order by (select f.last_at from public.rose_exec_worker_failures f where f.product_id=x.product_id and f.step='process') nulls first,x.updated_at,x.id limit 50 for update skip locked loop
  begin
   name:=c.product->>'name'; cat:=c.product->>'category';
   gate:=public.rose_exec_publication_status(c.id);
   if not exists(select 1 from public.shopping_offers o where o.id=c.product_id and public.rose_exec_same_product(c.product,o)) then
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
      'requirements','Confirm authorized likeness and source image rights; record truthfully whether the finished image is a real photo, a layout made from a photo, or made or changed with AI; do not imply actual use.'));
    when 'copy' then
     perform public.rose_exec_task_state(t.id,'done','Disclosure-ready draft created',jsonb_build_object('caption','Discover '||name||' in the Amanda Rose shop. Affiliate disclosure: Amanda may earn a commission if you purchase through an affiliate link.','note','Use only after affiliate verification; no claims of personal experience.'));
    when 'affiliate' then perform public.rose_exec_task_state(t.id,'blocked','Requires authorized ShopMy connection and verified commissionable link');
    when 'image' then perform public.rose_exec_task_state(t.id,'blocked','Requires an authorized likeness reference and finished campaign artwork with its image type');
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
   delete from public.rose_exec_worker_failures where product_id=c.product_id and step='process';
   n:=n+1;
  exception when insufficient_privilege then raise;
   when others then failed:=failed+1; perform public.rose_exec_worker_failed(c.product_id,'process',sqlerrm);
  end;
 end loop;
 -- Forget failures that no longer apply, such as an edit that was undone before it was retried.
 delete from public.rose_exec_worker_failures where last_at<clock_timestamp()-interval '1 day';
 update public.rose_exec_settings set last_tick=now() where id=true;
 return jsonb_build_object('status','ran','enqueued',new_count,'processed',n,'failed',failed);
end $$;

-- Remove quality results and readiness that no valid combined review supports. What was there, including
-- people's notes, is first copied to the administrator-only activity log; the rollback does not put it back.
do $$
declare c record; ok boolean;
begin
 for c in select x.id,x.status as label,t.id as task,t.status,t.reason,t.output from public.rose_exec_campaigns x
  left join public.rose_exec_tasks t on t.campaign_id=x.id and t.kind='quality' where x.status='ready' or t.status='done' order by x.id for update of x loop
  begin ok:=public.rose_exec_publication_approved(c.id); exception when others then ok:=false; end;
  if ok then continue; end if;
  insert into public.rose_exec_events(campaign_id,event,detail) values(c.id,'review_gate_reset',
   'No valid combined review supported this campaign, so its approval was cleared. Before: '||jsonb_build_object('campaign_status',c.label,'quality_status',c.status,'quality_reason',c.reason,'quality_output',c.output)::text);
  update public.rose_exec_campaigns set status='queued',updated_at=clock_timestamp() where id=c.id and status='ready';
  update public.rose_exec_tasks set status='queued',output='{}'::jsonb,reason='No valid combined review; review again',updated_at=clock_timestamp() where id=c.task and status='done';
 end loop;
end $$;

-- Captions drafted earlier called every image digitally generated. The label shown with the image says how it was made.
-- After the reset above, whose log entry must hold the old campaign label.
update public.rose_exec_tasks set output=jsonb_set(output,'{caption}',to_jsonb(replace(output->>'caption',' Digitally generated product illustration where applicable.',''))),updated_at=clock_timestamp()
 where kind='copy' and output->>'caption' like '% Digitally generated product illustration where applicable.%';

revoke all on function public.rose_exec_worker_failed(uuid,text,text),public.rose_exec_try_same_product(jsonb,public.shopping_offers),public.rose_exec_guard_caller(),public.rose_exec_publication_state(uuid),public.rose_exec_publication_admin(uuid),
 public.rose_exec_evidence_ok(text),public.rose_exec_content(jsonb),public.rose_exec_same_product(jsonb,public.shopping_offers),public.rose_exec_plain_text(text),public.rose_exec_safe_time(text),public.rose_exec_offer_available(jsonb),
 public.rose_exec_valid_review(uuid),public.rose_exec_publication_approved(uuid),public.rose_exec_publication_binding(uuid),public.rose_exec_binding_fingerprint(jsonb),
 public.rose_exec_publication_ready(uuid),public.rose_exec_guard_campaign(),public.rose_exec_guard_task(),public.rose_exec_demote_campaign(),
 public.rose_exec_publication_status(uuid),public.rose_exec_publication_queue(uuid[]),public.rose_exec_review_campaign(uuid,text,text,jsonb,text),public.rose_exec_set_image_type(uuid,text)
 from public,anon,authenticated,service_role;
-- The worker and older entry points run as the caller and need these; they only compare their arguments.
grant execute on function public.rose_exec_plain_text(text),public.rose_exec_evidence_ok(text),public.rose_exec_safe_time(text),public.rose_exec_content(jsonb),
 public.rose_exec_same_product(jsonb,public.shopping_offers),public.rose_exec_worker_failed(uuid,text,text),public.rose_exec_try_same_product(jsonb,public.shopping_offers) to authenticated,service_role;
grant execute on function public.rose_exec_publication_state(uuid) to service_role;
grant execute on function public.rose_exec_publication_admin(uuid) to authenticated;
grant execute on function public.rose_exec_publication_status(uuid),public.rose_exec_publication_queue(uuid[]) to authenticated,service_role;
grant execute on function public.rose_exec_review_campaign(uuid,text,text,jsonb,text),public.rose_exec_set_image_type(uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;
