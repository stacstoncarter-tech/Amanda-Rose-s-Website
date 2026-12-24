-- PROPOSED, NOT APPLIED. Product-only artwork, and corrections to artwork and reference records.
-- Apply after executive_publication_release.sql. Reverse with executive_artwork_people_rollback.sql.
-- If the gate or release file is ever applied again, apply this file again straight after it. Until then
-- product-only artwork is blocked, never published by mistake.
-- Before: executive_publication_verify.sql must say PASS. After: use executive_artwork_people_verify.sql instead.
--
-- WHO IS SHOWN: the administrator who imports artwork records 'none' (no person is shown) or 'amanda'. Artwork
-- showing anyone else is refused. The answer is part of the approved fingerprint and the reviewer confirms it.
-- Only 'none' is accepted without a likeness reference. Artwork from before this file has no answer (null):
-- it keeps the earlier rule, a reference is required, and its fingerprint and approval do not change.
-- The database cannot see the picture: both administrators attest that the answer is true.
--
-- CORRECTIONS: rose_exec_correct_artwork changes the note, image type, people shown or likeness link of one
-- record. rose_exec_set_reference_use stops or allows new use of a reference. Neither deletes a record or
-- touches a file. Every change is written to the administrator-only activity log with the old value.
-- A correction cancels the approval of every campaign that uses the record, and a published campaign
-- disappears from the product page, so the function first answers which published campaigns that concerns and
-- changes nothing until that is confirmed. Disabling a reference alone does not cancel approvals already given.
--
-- ALSO FIXED: a note padded with spaces was accepted when saved but never by the publication gate, which left the
-- campaign blocked for good. The same rule now applies to both, and such a note can be corrected.
begin;
set local lock_timeout='3s';
do $$ begin
 if to_regprocedure('public.rose_public_campaign(uuid)') is null then raise exception 'Apply executive_publication_release.sql first'; end if;
end $$;
-- Approvals must come through unchanged. Compared again at the end; a difference undoes everything.
create temporary table rose_people_before on commit drop as
 select c.id,public.rose_exec_publication_approved(c.id) as approved,public.rose_exec_binding_fingerprint(public.rose_exec_publication_binding(c.id)) as fingerprint
 from public.rose_exec_campaigns c where exists(select 1 from public.rose_exec_reviews r where r.campaign_id=c.id);

-- The rollback keeps these columns.
alter table public.rose_exec_assets add column if not exists people text;
alter table public.rose_exec_assets add column if not exists disabled_at timestamptz;
alter table public.rose_exec_assets add column if not exists disabled_by uuid;
alter table public.rose_exec_assets drop constraint if exists rose_exec_assets_check;
-- The reference may be absent from the record; whether that is acceptable is decided by the gate below.
alter table public.rose_exec_assets add constraint rose_exec_assets_check check(
 (kind='campaign_image' and campaign_id is not null and source_revision is not null)
 or (kind in ('likeness','pose') and campaign_id is null and source_revision is null and reference_id is null));
alter table public.rose_exec_assets drop constraint if exists rose_exec_assets_people_check;
alter table public.rose_exec_assets add constraint rose_exec_assets_people_check check(
 people is null or (kind='campaign_image' and (people='amanda' or (people='none' and reference_id is null))));
alter table public.rose_exec_assets drop constraint if exists rose_exec_assets_disabled_check;
alter table public.rose_exec_assets add constraint rose_exec_assets_disabled_check check(disabled_at is null or kind in ('likeness','pose'));

-- Same as before, except: notes must satisfy the gate, and a disabled reference is refused. Kept for pages opened
-- before the website update; it records no answer about people, so the reference stays required.
create or replace function public.rose_exec_register_asset(p_path text,p_kind text,p_campaign uuid,p_reference uuid,p_note text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare c public.rose_exec_campaigns; asset uuid; rev timestamptz; existing public.rose_exec_assets;
begin
 perform public.rose_exec_assert_admin();
 if p_kind is null or p_kind not in ('likeness','pose','campaign_image') then raise exception 'Invalid asset type'; end if;
 if not public.rose_exec_evidence_ok(p_note) or length(trim(p_note))>1500 then raise exception 'Document source and authorized use in at least 20 readable characters; repeated spaces do not count'; end if;
 if p_kind='campaign_image' then
  c:=public.rose_exec_current_campaign(p_campaign);rev:=(c.product->>'source_updated_at')::timestamptz;
  if not exists(select 1 from public.rose_exec_assets a join storage.objects o on o.bucket_id='rose-executive-assets' and o.name=a.object_path
   where a.id=p_reference and a.kind='likeness' and a.disabled_at is null) then raise exception 'An existing authorized likeness reference is required'; end if;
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

-- Artwork with everything the gate needs, in one step. Safe to repeat after a lost reply.
create or replace function public.rose_exec_import_artwork(p_path text,p_campaign uuid,p_reference uuid,p_note text,p_image_type text,p_people text)
returns uuid language plpgsql volatile security invoker set search_path=pg_catalog,pg_temp as $$
declare c public.rose_exec_campaigns; asset uuid; rev timestamptz; existing public.rose_exec_assets;
begin
 perform public.rose_exec_assert_admin();
 if p_people is null or p_people not in ('none','amanda') then raise exception 'Choose whether no person or Amanda is shown. Artwork that shows anyone else cannot be used'; end if;
 if p_image_type is null or p_image_type not in ('photo','layout','ai') then raise exception 'Choose how the image was made: a real photo, a layout made from a photo, or AI'; end if;
 if not public.rose_exec_evidence_ok(p_note) or length(trim(p_note))>1500 then raise exception 'Document source and authorized use in at least 20 readable characters; repeated spaces do not count'; end if;
 c:=public.rose_exec_current_campaign(p_campaign); rev:=(c.product->>'source_updated_at')::timestamptz;
 if p_people='none' then
  if p_reference is not null then raise exception 'Artwork without a person has no likeness reference'; end if;
 elsif not exists(select 1 from public.rose_exec_assets a join storage.objects o on o.bucket_id='rose-executive-assets' and o.name=a.object_path
   where a.id=p_reference and a.kind='likeness' and a.disabled_at is null) then raise exception 'Amanda is shown, so an authorized likeness reference that is not disabled is required'; end if;
 if coalesce(p_path,'') !~ ('^campaigns/'||p_campaign::text||'/[0-9a-f-]{36}[.](png|jpeg|webp)$') then raise exception 'Invalid campaign file path'; end if;
 if not exists(select 1 from storage.objects o where o.bucket_id='rose-executive-assets' and o.name=p_path) then raise exception 'Private upload not found'; end if;
 select * into existing from public.rose_exec_assets where object_path=p_path;
 if found then
  if (existing.kind,existing.campaign_id,existing.reference_id,existing.source_revision,existing.source_note,existing.image_type,existing.people)
   is distinct from ('campaign_image',p_campaign,p_reference,rev,trim(p_note),p_image_type,p_people) then raise exception 'Existing asset provenance differs'; end if;
  return existing.id;
 end if;
 insert into public.rose_exec_assets(object_path,kind,campaign_id,source_revision,reference_id,source_note,image_type,people)
  values(p_path,'campaign_image',p_campaign,rev,p_reference,trim(p_note),p_image_type,p_people) returning id into asset;
 insert into public.rose_exec_events(campaign_id,event,detail) values(p_campaign,'private_asset_registered','campaign_image asset registered as '||p_image_type||', people shown: '||p_people||'; not published.');
 return asset;
end $$;

-- Same as before, except: notes must satisfy the gate, the reference is required unless no person is shown, and an
-- identical repeat changes nothing.
create or replace function public.rose_exec_attach_asset(p_campaign uuid,p_asset uuid,p_evidence text)
returns void language plpgsql security invoker set search_path='' as $$
declare c public.rose_exec_campaigns; a public.rose_exec_assets; r public.rose_exec_assets; t uuid;
begin
 c:=public.rose_exec_current_campaign(p_campaign);
 if not public.rose_exec_evidence_ok(p_evidence) or length(trim(p_evidence))>1500 then raise exception 'Document actual image review in at least 20 readable characters; repeated spaces do not count'; end if;
 select x.* into a from public.rose_exec_assets x join storage.objects o on o.bucket_id='rose-executive-assets' and o.name=x.object_path
 where x.id=p_asset and x.kind='campaign_image' and x.campaign_id=p_campaign and x.source_revision=(c.product->>'source_updated_at')::timestamptz;
 if not found then raise exception 'Current campaign image not found'; end if;
 if not public.rose_exec_evidence_ok(a.source_note) then raise exception 'The note saved with this artwork is too short to count as evidence; correct the note first'; end if;
 if a.people is distinct from 'none' then
  select x.* into r from public.rose_exec_assets x join storage.objects o on o.bucket_id='rose-executive-assets' and o.name=x.object_path where x.id=a.reference_id and x.kind='likeness';
  if not found then raise exception 'Likeness reference missing; choose the authorized reference for this artwork first'; end if;
  if r.disabled_at is not null then raise exception 'The likeness reference of this artwork was disabled for new use; choose another reference first'; end if;
  if not public.rose_exec_evidence_ok(r.source_note) then raise exception 'The note saved with the likeness reference is too short to count as evidence; correct that note first'; end if;
 end if;
 -- A repeated request after a lost reply must not cancel a review that was completed in between.
 if exists(select 1 from public.rose_exec_tasks x where x.campaign_id=p_campaign and x.kind='image' and x.status='done' and x.output->>'asset_id'=a.id::text and x.output->>'evidence'=trim(p_evidence)) then return; end if;
 select id into t from public.rose_exec_tasks where campaign_id=p_campaign and kind='image';
 perform public.rose_exec_task_state(t,'done','Private campaign image reviewed and attached',jsonb_build_object('asset_id',a.id,'evidence',trim(p_evidence),'recorded_at',now()));
 select id into t from public.rose_exec_tasks where campaign_id=p_campaign and kind='quality';
 perform public.rose_exec_task_state(t,'queued','Source changed; combined quality verification required','{}'::jsonb);
 update public.rose_exec_campaigns set status='queued',updated_at=now() where id=p_campaign;
end $$;

-- Same as before, except: the note must satisfy the gate, and an identical repeat changes nothing.
create or replace function public.rose_exec_attach_affiliate(p_campaign uuid,p_url text,p_evidence text)
returns void language plpgsql security invoker set search_path='' as $$
declare c public.rose_exec_campaigns; t uuid;
begin
 c:=public.rose_exec_current_campaign(p_campaign);
 if coalesce(p_url,'') !~* '^https://([a-z0-9-]+[.])?shopmy[.]us/[^[:space:]]+$' or length(p_url)>4096 then raise exception 'An actual ShopMy HTTPS link is required'; end if;
 if not public.rose_exec_evidence_ok(p_evidence) or length(trim(p_evidence))>1500 then raise exception 'Document attribution from the creator account in at least 20 readable characters; repeated spaces do not count'; end if;
 if exists(select 1 from public.rose_exec_tasks x where x.campaign_id=p_campaign and x.kind='affiliate' and x.status='done' and x.output->>'url'=p_url and x.output->>'evidence'=trim(p_evidence)) then return; end if;
 select id into t from public.rose_exec_tasks where campaign_id=p_campaign and kind='affiliate';
 perform public.rose_exec_task_state(t,'done','Administrator recorded ShopMy account attribution evidence',jsonb_build_object('url',p_url,'evidence',trim(p_evidence),'recorded_at',now(),'verification_method','administrator_attestation'));
 select id into t from public.rose_exec_tasks where campaign_id=p_campaign and kind='quality';
 perform public.rose_exec_task_state(t,'queued','Source changed; combined quality verification required','{}'::jsonb);
 update public.rose_exec_campaigns set status='queued',updated_at=now() where id=p_campaign;
end $$;

-- Same as in executive_publication_gate.sql, plus who is shown. Unchanged text for artwork without that answer.
create or replace function public.rose_exec_publication_binding(p_campaign uuid) returns jsonb
language sql stable security invoker set search_path=pg_catalog,pg_temp set timezone='UTC' as $$
 select jsonb_build_object(
  'campaign',c.id,'product_id',p.id,'revision',extract(epoch from public.rose_exec_safe_time(c.product->>'source_updated_at'))::text,
  'live',public.rose_exec_content(to_jsonb(p)-array['id','featured','status','publish_at','unpublish_at','created_at','updated_at','catalog_brand_name','catalog_brand_slug','catalog_search_document']),
  'creative',cr.output,'copy',cp.output,'affiliate',f.output,'image',i.output,
  'artwork',jsonb_build_object('asset',a.id,'path',a.object_path,'note',a.source_note,'type',a.image_type,'object',o.id,'version',to_jsonb(o)->>'version','etag',to_jsonb(o)->'metadata'->>'eTag','updated',extract(epoch from o.updated_at)::text)
   ||case when a.people is null then '{}'::jsonb else jsonb_build_object('people',a.people) end,
  'likeness',case when a.people='none' then null else jsonb_build_object('asset',r.id,'path',r.object_path,'note',r.source_note,'object',ro.id,'version',to_jsonb(ro)->>'version','etag',to_jsonb(ro)->'metadata'->>'eTag','updated',extract(epoch from ro.updated_at)::text) end)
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
 left join public.rose_exec_assets r on r.id=a.reference_id and r.kind='likeness' and public.rose_exec_evidence_ok(r.source_note)
 join storage.buckets b on b.id='rose-executive-assets' and b.public is false
 join storage.objects o on o.bucket_id=b.id and o.name=a.object_path and o.updated_at is not null
 left join storage.objects ro on ro.bucket_id=b.id and ro.name=r.object_path and ro.updated_at is not null
 where c.id=p_campaign and c.status<>'archived'
  -- Without a likeness only when an administrator recorded that no person is shown. Anything else, also no answer, needs one.
  and case when a.people='none' then a.reference_id is null else ro.id is not null end;
$$;

-- Same as in executive_publication_gate.sql, plus the disabled reference and who is shown.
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
 -- A disabled reference cannot support a new approval. One given before stays until it is cancelled.
 if b is not null and not is_approved and exists(select 1 from public.rose_exec_assets r where r.id::text=b->'likeness'->>'asset' and r.disabled_at is not null) then
  missing:=missing||'reference_disabled'::text; b:=null; fp:=null;
 end if;
 if not is_ready then hold:=hold||'not_ready'::text; end if;
 if p.status is distinct from 'published' then hold:=hold||'not_published'::text; end if;
 if p.publish_at>now() then hold:=hold||'scheduled'::text; end if;
 if not public.rose_exec_offer_available(to_jsonb(p)) then hold:=hold||'unavailable'::text; end if;
 return jsonb_build_object('campaign_id',c.id,'ready',is_ready,'approved',is_approved,'releasable',cardinality(hold)=0,'release_blockers',to_jsonb(hold),'fingerprint',fp,'missing',to_jsonb(missing),
  'state',case when is_ready then 'ready' when is_approved then 'on_hold' when b is null then 'incomplete' when v.id is null then 'review_required'
   when v.fingerprint=fp and v.decision='rejected' then 'rejected' else 'review_outdated' end,
  'review',case when v.id is null then null else jsonb_build_object('decision',v.decision,'evidence',v.evidence,'created_at',v.created_at,'matches',coalesce(v.fingerprint=fp,false)) end,
  'preview',case when b is null then null else jsonb_build_object('product_id',c.product_id,'name',c.product->>'name','offer_status',p.status,'retailer_url',c.product->>'url',
   'affiliate_url',b->'affiliate'->>'url','caption',b->'copy'->>'caption','artwork_path',b->'artwork'->>'path','artwork_asset',b->'artwork'->>'asset','image_type',b->'artwork'->>'type','people',b->'artwork'->>'people') end,
  'publication',jsonb_build_object('available',false,'owner_decisions',jsonb_build_array('public_artwork_hosting','affiliate_link_placement')));
end $$;

-- Same as in executive_publication_gate.sql, except which checks are required.
create or replace function public.rose_exec_review_campaign(p_campaign uuid,p_fingerprint text,p_decision text,p_checks jsonb,p_evidence text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare me uuid:=(select auth.uid()); c public.rose_exec_campaigns; b jsonb; fp text; q uuid; k text; checks jsonb:='{}'; rid bigint; offer_state text;
begin
 if me is null or not exists(select 1 from public.shop_admins a where a.user_id=me) then raise exception 'A signed-in administrator must review' using errcode='42501'; end if;
 if p_decision is null or p_decision not in ('approved','rejected') then raise exception 'Choose approve or reject'; end if;
 if not public.rose_exec_evidence_ok(p_evidence) or length(p_evidence)>1500 then raise exception 'Document the combined review (20 to 1500 readable characters)'; end if;
 select * into c from public.rose_exec_campaigns where id=p_campaign for update;
 if not found or c.status='archived' then raise exception 'Unknown or archived campaign'; end if;
 -- The campaign lock already excludes every task writer (see rose_exec_guard_task).
 select status into offer_state from public.shopping_offers where id=c.product_id for share;
 b:=public.rose_exec_publication_binding(p_campaign);
 if b is null then raise exception 'Campaign evidence is incomplete or out of date'; end if;
 fp:=public.rose_exec_binding_fingerprint(b);
 if p_fingerprint is distinct from fp then raise exception 'Campaign changed since it was displayed; refresh and review again'; end if;
 if p_decision='approved' and exists(select 1 from public.rose_exec_assets r where r.id::text=b->'likeness'->>'asset' and r.disabled_at is not null) then
  raise exception 'The likeness reference was disabled for new use; choose another reference first';
 end if;
 -- The reviewer confirms who is shown. The likeness question exists only when a person is, or when it was never recorded.
 foreach k in array array['product_accuracy','image_type','claims_and_disclosure','affiliate_attribution']
  ||case when b->'artwork'->>'people' is null then array['authorized_likeness'] when b->'artwork'->>'people'='none' then array['people_shown'] else array['people_shown','authorized_likeness'] end loop
  if p_decision='approved' and (p_checks->k) is distinct from 'true'::jsonb then raise exception 'Approval requires every check: %',k; end if;
  checks:=checks||jsonb_build_object(k,coalesce(p_checks->k='true'::jsonb,false));
 end loop;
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

-- p_seen is the record as the page showed it: {"note","image_type","people","reference"}. p_change holds only what should
-- be different. {"reference":null} unlinks. Answers {"changed":true}, {"changed":false} when it already is so, or
-- {"changed":false,"confirm":[names]} when published campaigns would come down and p_confirm_live was not given.
create or replace function public.rose_exec_correct_artwork(p_asset uuid,p_seen jsonb,p_change jsonb,p_confirm_live boolean default false) returns jsonb
language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $$
declare me uuid:=(select auth.uid()); a public.rose_exec_assets; ids uuid[]; users uuid[]; old jsonb; want jsonb; was jsonb; now_is jsonb; names jsonb; x uuid; look_again boolean;
begin
 if me is null or not exists(select 1 from public.shop_admins m where m.user_id=me) then raise exception 'A signed-in administrator must make corrections' using errcode='42501'; end if;
 if p_change is null or jsonb_typeof(p_change)<>'object' or p_change='{}'::jsonb or exists(select 1 from jsonb_object_keys(p_change) k where k not in ('note','image_type','people','reference')) then raise exception 'Nothing to correct'; end if;
 select * into a from public.rose_exec_assets where id=p_asset;
 if not found then raise exception 'Unknown artwork or reference'; end if;
 -- Lock order: campaigns, then the record.
 select array_agg(distinct y.campaign_id) into ids from public.rose_exec_assets y where y.campaign_id is not null and (y.id=a.id or y.reference_id=a.id);
 perform 1 from public.rose_exec_campaigns c where c.id=any(ids) order by c.id for update;
 select * into a from public.rose_exec_assets where id=p_asset for update;
 old:=jsonb_build_object('note',a.source_note,'image_type',a.image_type,'people',a.people,'reference',a.reference_id);
 want:=old||p_change;
 if want->>'note' is not null then want:=want||jsonb_build_object('note',btrim(want->>'note',E' \t\r\n')); end if;
 if want->>'people'='none' then
  if p_change->>'reference' is not null then raise exception 'Artwork without a person has no likeness reference'; end if;
  want:=want||'{"reference":null}'::jsonb;
 end if;
 if want=old then return jsonb_build_object('changed',false); end if;
 if p_seen is distinct from old then raise exception 'This record was changed after you opened it. Refresh, check it and try again'; end if;
 if a.kind<>'campaign_image' and want-'note' is distinct from old-'note' then raise exception 'Only the note of a reference can be corrected'; end if;
 if want->'note' is distinct from old->'note' and (not public.rose_exec_evidence_ok(want->>'note') or length(want->>'note')>1500) then raise exception 'Document source and authorized use in at least 20 readable characters; repeated spaces do not count'; end if;
 if want->'image_type' is distinct from old->'image_type' and (want->>'image_type' in ('photo','layout','ai')) is not true then raise exception 'Choose how the image was made: a real photo, a layout made from a photo, or AI'; end if;
 if want->'people' is distinct from old->'people' and (want->>'people' in ('none','amanda')) is not true then raise exception 'Choose whether no person or Amanda is shown. Artwork that shows anyone else cannot be used'; end if;
 if want->>'people'='amanda' and old->>'people' is distinct from 'amanda' and want->>'reference' is null then raise exception 'Amanda is shown, so choose the authorized likeness reference'; end if;
 if want->>'reference' is not null and want->'reference' is distinct from old->'reference' and not exists(select 1 from public.rose_exec_assets r join storage.objects o on o.bucket_id='rose-executive-assets' and o.name=r.object_path
   where r.id::text=want->>'reference' and r.kind='likeness' and r.disabled_at is null and public.rose_exec_evidence_ok(r.source_note)) then
  raise exception 'That likeness reference cannot be used: it is missing, disabled for new use, or its note is too short'; end if;
 -- Campaigns whose current artwork is this record, or was made with this reference.
 select array_agg(t.campaign_id) into users from public.rose_exec_tasks t join public.rose_exec_assets y on y.id::text=t.output->>'asset_id'
  where t.kind='image' and t.status='done' and t.campaign_id=any(ids) and (y.id=a.id or y.reference_id=a.id);
 select jsonb_agg(c.product->>'name' order by c.product->>'name') into names from public.rose_exec_campaigns c
  where c.id=any(users) and exists(select 1 from public.rose_exec_releases l where l.campaign_id=c.id and l.state='live');
 if names is not null and p_confirm_live is not true then return jsonb_build_object('changed',false,'confirm',names); end if;
 update public.rose_exec_assets set source_note=want->>'note',image_type=want->>'image_type',people=want->>'people',reference_id=(want->>'reference')::uuid where id=a.id;
 select jsonb_object_agg(k,old->k),jsonb_object_agg(k,want->k) into was,now_is from jsonb_object_keys(want) k where want->k is distinct from old->k;
 -- One entry per campaign it belongs to, or one without a campaign.
 foreach x in array coalesce(ids,array[null::uuid]) loop
  insert into public.rose_exec_events(campaign_id,event,detail) values(x,'artwork_corrected',replace(a.kind,'_',' ')||' '||a.id||' corrected by administrator '||me||'. Before: '||was::text||' After: '||now_is::text);
 end loop;
 -- A corrected note is reviewed again. Any other correction means the picture itself must be looked at again.
 look_again:=want-'note' is distinct from old-'note';
 if look_again then
  update public.rose_exec_tasks set status='blocked',output='{}'::jsonb,reason='The artwork record was corrected; look at the artwork and attach it again',updated_at=clock_timestamp() where campaign_id=any(users) and kind='image';
 end if;
 update public.rose_exec_tasks set status='queued',output='{}'::jsonb,reason='The artwork record was corrected; combined review required',updated_at=clock_timestamp() where campaign_id=any(users) and kind='quality';
 return jsonb_build_object('changed',true,'attach_again',look_again and users is not null,'review_again',users is not null);
end $$;

-- Stops or allows new use of a likeness or pose reference. Artwork that already uses it keeps it: to withdraw
-- it there too, unlink or replace it on each artwork. The answer says how many still use it.
create or replace function public.rose_exec_set_reference_use(p_reference uuid,p_allowed boolean) returns jsonb
language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $$
declare me uuid:=(select auth.uid()); a public.rose_exec_assets; n integer;
begin
 if me is null or not exists(select 1 from public.shop_admins m where m.user_id=me) then raise exception 'A signed-in administrator must change this' using errcode='42501'; end if;
 if p_allowed is null then raise exception 'Choose whether the reference may be used'; end if;
 select * into a from public.rose_exec_assets where id=p_reference and kind in ('likeness','pose') for update;
 if not found then raise exception 'Unknown reference'; end if;
 select count(*) into n from public.rose_exec_assets y where y.reference_id=a.id;
 if (a.disabled_at is null)=p_allowed then return jsonb_build_object('changed',false,'used_by',n); end if;
 update public.rose_exec_assets set disabled_at=case when p_allowed then null else clock_timestamp() end,disabled_by=case when p_allowed then null else me end where id=a.id;
 insert into public.rose_exec_events(campaign_id,event,detail) values(null,'reference_use_changed',a.kind||' reference '||a.id||': '
  ||case when p_allowed then 'disabled since '||a.disabled_at||' by '||coalesce(a.disabled_by::text,'unknown')||' to allowed' else 'allowed to disabled for new use' end||', by administrator '||me||'. '||n||' artwork record(s) keep it.');
 return jsonb_build_object('changed',true,'used_by',n);
end $$;

revoke all on function public.rose_exec_import_artwork(text,uuid,uuid,text,text,text),public.rose_exec_correct_artwork(uuid,jsonb,jsonb,boolean),public.rose_exec_set_reference_use(uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.rose_exec_import_artwork(text,uuid,uuid,text,text,text),public.rose_exec_correct_artwork(uuid,jsonb,jsonb,boolean),public.rose_exec_set_reference_use(uuid,boolean) to authenticated;
do $$ begin
 if exists(select 1 from rose_people_before b where b.approved and (public.rose_exec_publication_approved(b.id) is not true
  or public.rose_exec_binding_fingerprint(public.rose_exec_publication_binding(b.id)) is distinct from b.fingerprint)) then raise exception 'An existing approval would change. Nothing was applied'; end if;
end $$;
notify pgrst,'reload schema';
commit;
