-- PROPOSED, NOT APPLIED. More answers to "Who is shown?": only children, and other adults with or without Amanda.
-- Apply after executive_artwork_people.sql. The Private Image Library may be installed or not; it makes no difference.
-- Before: executive_artwork_children_preflight.sql. After: executive_artwork_children_verify.sql and
-- executive_artwork_people_verify.sql, which knows both states. Reverse with executive_artwork_children_rollback.sql.
-- If the gate or release file is ever applied again: apply the release file, then executive_artwork_children_repair.sql,
-- and nothing else. Not executive_artwork_people.sql and not this file: both refuse then and change nothing. Until the
-- repair, artwork with a recorded answer to "Who is shown?" is blocked, never published by mistake.
--
-- 'children': only children, no adult. 'adults': another adult without Amanda, alone or with children. 'amanda_adults':
-- Amanda and another adult, with or without children. 'amanda' stays: Amanda, alone or with children, no other adult.
-- The three new answers are accepted only for campaign artwork that is a real photo or a layout made from one, never AI.
-- With Amanda the likeness reference stays required; without Amanda there is none. The reviewer confirms who is shown,
-- and it is part of the approved fingerprint.
-- NOT CHECKED HERE: the picture itself, whether the layout is a collage, whether a child is with the adults, and every
-- permission. The pages ask for those and write the answers to the administrator-only activity log.
-- Visitors never see the answer: rose_public_campaign returns the same three fields as before.
-- No existing row, approval, fingerprint or published campaign changes.
begin;
set local lock_timeout='3s';
do $$ begin
 if to_regprocedure('public.rose_exec_import_artwork(text,uuid,uuid,text,text,text)') is null or to_regprocedure('public.rose_public_campaign(uuid)') is null then raise exception 'Apply executive_artwork_people.sql first'; end if;
 if coalesce((select prosrc from pg_proc where oid=to_regprocedure('public.rose_exec_people_shown()')),'amanda_adults') not like '%amanda_adults%' then raise exception 'An earlier version of this update is installed. Run executive_artwork_children_rollback.sql, then executive_artwork_children.sql. Nothing was changed'; end if;
end $$;
-- What every campaign says to administrators and to visitors. Compared again at the end; a difference undoes everything.
create temporary table rose_children_before on commit drop as
 select c.id,public.rose_exec_publication_state(c.id)::text as state,public.rose_public_campaign(c.product_id)::text as shown from public.rose_exec_campaigns c;
alter table public.rose_exec_assets drop constraint if exists rose_exec_assets_people_check;
alter table public.rose_exec_assets add constraint rose_exec_assets_people_check check(
 people is null or (kind='campaign_image' and (people='amanda' or (people='none' and reference_id is null)
  or (coalesce(image_type,'') in ('photo','layout') and (people='amanda_adults' or (people in ('children','adults') and reference_id is null))))));

-- Tells the pages which answers this database accepts. Without this function they do not offer the new ones.
create or replace function public.rose_exec_people_shown() returns text[]
language plpgsql stable security invoker set search_path=pg_catalog,pg_temp as $$
begin
 perform public.rose_exec_assert_admin();
 return array['none','amanda','children','adults','amanda_adults'];
end $$;
revoke all on function public.rose_exec_people_shown() from public,anon,authenticated,service_role;
grant execute on function public.rose_exec_people_shown() to authenticated;

-- The next five functions are the ones in executive_artwork_people.sql, plus the new answers. Nothing else differs.
create or replace function public.rose_exec_import_artwork(p_path text,p_campaign uuid,p_reference uuid,p_note text,p_image_type text,p_people text)
returns uuid language plpgsql volatile security invoker set search_path=pg_catalog,pg_temp as $$
declare c public.rose_exec_campaigns; asset uuid; rev timestamptz; existing public.rose_exec_assets;
begin
 perform public.rose_exec_assert_admin();
 if p_people is null or p_people not in ('none','amanda','children','adults','amanda_adults') then raise exception 'Choose who is shown: no person, Amanda, only children, or another adult with or without Amanda'; end if;
 if p_image_type is null or p_image_type not in ('photo','layout','ai') then raise exception 'Choose how the image was made: a real photo, a layout made from a photo, or AI'; end if;
 if not public.rose_exec_evidence_ok(p_note) or length(trim(p_note))>1500 then raise exception 'Document source and authorized use in at least 20 readable characters; repeated spaces do not count'; end if;
 c:=public.rose_exec_current_campaign(p_campaign); rev:=(c.product->>'source_updated_at')::timestamptz;
 if p_people in ('children','adults','amanda_adults') and p_image_type='ai' then raise exception 'Children and other adults can only be shown in a real photo, or one that was only cropped or had text added'; end if;
 if p_people in ('none','children','adults') then
  if p_reference is not null then raise exception 'Artwork without Amanda has no likeness reference'; end if;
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
 if a.people is null or a.people not in ('none','children','adults') then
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

create or replace function public.rose_exec_publication_binding(p_campaign uuid) returns jsonb
language sql stable security invoker set search_path=pg_catalog,pg_temp set timezone='UTC' as $$
 select jsonb_build_object(
  'campaign',c.id,'product_id',p.id,'revision',extract(epoch from public.rose_exec_safe_time(c.product->>'source_updated_at'))::text,
  'live',public.rose_exec_content(to_jsonb(p)-array['id','featured','status','publish_at','unpublish_at','created_at','updated_at','catalog_brand_name','catalog_brand_slug','catalog_search_document']),
  'creative',cr.output,'copy',cp.output,'affiliate',f.output,'image',i.output,
  'artwork',jsonb_build_object('asset',a.id,'path',a.object_path,'note',a.source_note,'type',a.image_type,'object',o.id,'version',to_jsonb(o)->>'version','etag',to_jsonb(o)->'metadata'->>'eTag','updated',extract(epoch from o.updated_at)::text)
   ||case when a.people is null then '{}'::jsonb else jsonb_build_object('people',a.people) end,
  'likeness',case when a.people in ('none','children','adults') then null else jsonb_build_object('asset',r.id,'path',r.object_path,'note',r.source_note,'object',ro.id,'version',to_jsonb(ro)->>'version','etag',to_jsonb(ro)->'metadata'->>'eTag','updated',extract(epoch from ro.updated_at)::text) end)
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
  -- Without a likeness only when an administrator recorded that Amanda is not shown. Anything else, also no answer, needs one.
  and case when a.people in ('none','children','adults') then a.reference_id is null else ro.id is not null end;
$$;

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
 -- The reviewer confirms who is shown. The likeness question exists only when Amanda is, or when it was never recorded.
 foreach k in array array['product_accuracy','image_type','claims_and_disclosure','affiliate_attribution']
  ||case when b->'artwork'->>'people' is null then array['authorized_likeness'] when b->'artwork'->>'people' in ('none','children','adults') then array['people_shown'] else array['people_shown','authorized_likeness'] end loop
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
 if want->>'people' in ('none','children','adults') then
  if p_change->>'reference' is not null then raise exception 'Artwork without Amanda has no likeness reference'; end if;
  want:=want||'{"reference":null}'::jsonb;
 end if;
 if want=old then return jsonb_build_object('changed',false); end if;
 if p_seen is distinct from old then raise exception 'This record was changed after you opened it. Refresh, check it and try again'; end if;
 if a.kind<>'campaign_image' and want-'note' is distinct from old-'note' then raise exception 'Only the note of a reference can be corrected'; end if;
 if want->'note' is distinct from old->'note' and (not public.rose_exec_evidence_ok(want->>'note') or length(want->>'note')>1500) then raise exception 'Document source and authorized use in at least 20 readable characters; repeated spaces do not count'; end if;
 if want->'image_type' is distinct from old->'image_type' and (want->>'image_type' in ('photo','layout','ai')) is not true then raise exception 'Choose how the image was made: a real photo, a layout made from a photo, or AI'; end if;
 if want->'people' is distinct from old->'people' and (want->>'people' in ('none','amanda','children','adults','amanda_adults')) is not true then raise exception 'Choose who is shown: no person, Amanda, only children, or another adult with or without Amanda'; end if;
 if want->>'people' in ('children','adults','amanda_adults') and (want->>'image_type' in ('photo','layout')) is not true then raise exception 'Children and other adults can only be shown in a real photo, or one that was only cropped or had text added'; end if;
 if want->>'people' in ('amanda','amanda_adults') and want->'people' is distinct from old->'people' and want->>'reference' is null then raise exception 'Amanda is shown, so choose the authorized likeness reference'; end if;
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

-- As in executive_publication_gate.sql, plus one plain sentence in place of the raw refusal by the table rule above.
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
 if p_type='ai' and exists(select 1 from public.rose_exec_assets where id=p_asset and people in ('children','adults','amanda_adults')) then raise exception 'Children and other adults can only be shown in a real photo, or one that was only cropped or had text added'; end if;
 update public.rose_exec_assets set image_type=p_type where id=p_asset;
 insert into public.rose_exec_events(campaign_id,event,detail) values(c,'image_type_recorded','Artwork '||p_asset||': '||coalesce(before,'not recorded')||' to '||p_type||', by administrator '||me||'.');
 if before is not null and exists(select 1 from public.rose_exec_tasks t where t.campaign_id=c and t.kind='image' and t.output->>'asset_id'=p_asset::text) then
  update public.rose_exec_tasks set status='blocked',output='{}'::jsonb,reason='The image type was corrected; look at the artwork and attach it again',updated_at=clock_timestamp() where campaign_id=c and kind='image';
  update public.rose_exec_tasks set status='queued',output='{}'::jsonb,reason='The image type was corrected; combined review required',updated_at=clock_timestamp() where campaign_id=c and kind='quality';
 end if;
 return p_type;
end $$;

do $$ begin
 if exists(select 1 from rose_children_before b left join public.rose_exec_campaigns c on c.id=b.id where c.id is null
  or public.rose_exec_publication_state(c.id)::text is distinct from b.state or public.rose_public_campaign(c.product_id)::text is distinct from b.shown) then
  raise exception 'An existing campaign would change, or changed at this moment. Nothing was applied. Run it once more. If this stays, an older file was applied again after this one: use executive_artwork_children_repair.sql instead'; end if;
end $$;
notify pgrst,'reload schema';
commit;
