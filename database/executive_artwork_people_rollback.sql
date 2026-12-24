-- Reverses executive_artwork_people.sql. Run it BEFORE the release or gate rollback.
-- NOTHING IS DELETED: the columns, every record, file and log entry stay, and applying the file again uses them.
-- AFTERWARDS the earlier rule applies to all artwork. Product-only artwork is blocked, and approvals of artwork with a
-- recorded answer about people no longer match, so those published campaigns leave the product page. Take them
-- down first if you can. Approvals of older artwork stay valid.
-- A reference that was disabled can be used again, because the earlier version does not know about it.
begin;
set local lock_timeout='3s';
drop function if exists public.rose_exec_import_artwork(text,uuid,uuid,text,text,text);
drop function if exists public.rose_exec_correct_artwork(uuid,jsonb,jsonb,boolean);
drop function if exists public.rose_exec_set_reference_use(uuid,boolean);
alter table public.rose_exec_assets drop constraint if exists rose_exec_assets_check;
-- Not checked for rows that are already there: product-only records are kept.
alter table public.rose_exec_assets add constraint rose_exec_assets_check check((kind='campaign_image' and campaign_id is not null and source_revision is not null and reference_id is not null)
    or (kind in ('likeness','pose') and campaign_id is null and source_revision is null and reference_id is null)) not valid;
do $$ begin
 if not exists(select 1 from public.rose_exec_assets where kind='campaign_image' and reference_id is null) then alter table public.rose_exec_assets validate constraint rose_exec_assets_check; end if;
end $$;
-- Exactly as in executive_agent_assets.sql and executive_publication_gate.sql.
create or replace function public.rose_exec_register_asset(p_path text,p_kind text,p_campaign uuid,p_reference uuid,p_note text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare c public.rose_exec_campaigns; asset uuid; rev timestamptz; existing public.rose_exec_assets;
begin
 perform public.rose_exec_assert_admin();
 if p_kind is null or p_kind not in ('likeness','pose','campaign_image') then raise exception 'Invalid asset type'; end if;
 if p_note is null or length(trim(p_note)) not between 20 and 1500 then raise exception 'Document source and authorized use'; end if;
 if p_kind='campaign_image' then
  c:=public.rose_exec_current_campaign(p_campaign);rev:=(c.product->>'source_updated_at')::timestamptz;
  if not exists(select 1 from public.rose_exec_assets a join storage.objects o on o.bucket_id='rose-executive-assets' and o.name=a.object_path
   where a.id=p_reference and a.kind='likeness') then raise exception 'An existing authorized likeness reference is required'; end if;
  if coalesce(p_path,'') !~ ('^campaigns/'||p_campaign::text||'/[0-9a-f-]{36}[.](png|jpeg|webp)$') then raise exception 'Invalid campaign file path'; end if;
 else
  if p_campaign is not null or p_reference is not null or coalesce(p_path,'') !~ '^references/[0-9a-f-]{36}[.](png|jpeg|webp)$' then raise exception 'Invalid reference file path'; end if;
 end if;
 if not exists(select 1 from storage.objects o where o.bucket_id='rose-executive-assets' and o.name=p_path) then raise exception 'Private upload not found'; end if;
 -- Network retry is idempotent, but an existing file cannot be rebound to another revision.
 select * into existing from public.rose_exec_assets where object_path=p_path;
 if found then
  if existing.kind is distinct from p_kind or existing.campaign_id is distinct from p_campaign or existing.reference_id is distinct from p_reference
    or existing.source_revision is distinct from rev or existing.source_note is distinct from trim(p_note) then raise exception 'Existing asset provenance differs'; end if;
  return existing.id;
 end if;
 insert into public.rose_exec_assets(object_path,kind,campaign_id,source_revision,reference_id,source_note)
 values(p_path,p_kind,p_campaign,rev,p_reference,trim(p_note)) returning id into asset;
 insert into public.rose_exec_events(campaign_id,event,detail) values(p_campaign,'private_asset_registered',p_kind||' asset registered; not published.');
 return asset;
end $$;
create or replace function public.rose_exec_attach_asset(p_campaign uuid,p_asset uuid,p_evidence text)
returns void language plpgsql security invoker set search_path='' as $$
declare c public.rose_exec_campaigns; a public.rose_exec_assets; t uuid;
begin
 c:=public.rose_exec_current_campaign(p_campaign);
 if p_evidence is null or length(trim(p_evidence)) not between 20 and 1500 then raise exception 'Document actual image review'; end if;
 select x.* into a from public.rose_exec_assets x join storage.objects o on o.bucket_id='rose-executive-assets' and o.name=x.object_path
 where x.id=p_asset and x.kind='campaign_image' and x.campaign_id=p_campaign and x.source_revision=(c.product->>'source_updated_at')::timestamptz;
 if not found then raise exception 'Current campaign image not found'; end if;
 if not exists(select 1 from public.rose_exec_assets r join storage.objects o on o.bucket_id='rose-executive-assets' and o.name=r.object_path
 where r.id=a.reference_id and r.kind='likeness') then raise exception 'Likeness reference missing'; end if;
 select id into t from public.rose_exec_tasks where campaign_id=p_campaign and kind='image';
 perform public.rose_exec_task_state(t,'done','Private campaign image reviewed and attached',jsonb_build_object('asset_id',a.id,'evidence',trim(p_evidence),'recorded_at',now()));
 select id into t from public.rose_exec_tasks where campaign_id=p_campaign and kind='quality';
 perform public.rose_exec_task_state(t,'queued','Source changed; combined quality verification required','{}'::jsonb);
 update public.rose_exec_campaigns set status='queued',updated_at=now() where id=p_campaign;
end $$;
create or replace function public.rose_exec_attach_affiliate(p_campaign uuid,p_url text,p_evidence text)
returns void language plpgsql security invoker set search_path='' as $$
declare c public.rose_exec_campaigns; t uuid;
begin
 c:=public.rose_exec_current_campaign(p_campaign);
 if coalesce(p_url,'') !~* '^https://([a-z0-9-]+[.])?shopmy[.]us/[^[:space:]]+$' or length(p_url)>4096 then raise exception 'An actual ShopMy HTTPS link is required'; end if;
 if p_evidence is null or length(trim(p_evidence)) not between 20 and 1500 then raise exception 'Document attribution from the creator account'; end if;
 select id into t from public.rose_exec_tasks where campaign_id=p_campaign and kind='affiliate';
 perform public.rose_exec_task_state(t,'done','Administrator recorded ShopMy account attribution evidence',jsonb_build_object('url',p_url,'evidence',trim(p_evidence),'recorded_at',now(),'verification_method','administrator_attestation'));
 select id into t from public.rose_exec_tasks where campaign_id=p_campaign and kind='quality';
 perform public.rose_exec_task_state(t,'queued','Source changed; combined quality verification required','{}'::jsonb);
 update public.rose_exec_campaigns set status='queued',updated_at=now() where id=p_campaign;
end $$;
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
notify pgrst,'reload schema';
commit;
