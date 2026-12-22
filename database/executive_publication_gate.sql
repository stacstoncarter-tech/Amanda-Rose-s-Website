-- Fail-closed combined review and publication readiness for Executive campaigns.
-- Apply after executive_agent.sql, executive_agent_assets.sql and executive_agent_mobile_capture.sql.
-- Reverse with executive_publication_gate_rollback.sql. Nothing here publishes, exposes private
-- artwork, or changes catalog rows. Administrator attestation is not independent provider proof.
--
-- Privileges: the evidence binding must read storage metadata and the review ledger, which client
-- roles cannot be trusted to supply. Those helpers run only inside SECURITY DEFINER entry points
-- owned by the migration role, and are executable by nobody else. Because current_user is the
-- owner inside such functions, callers are identified by auth.uid() or the active role setting.
begin;
set local lock_timeout='3s';

create table if not exists public.rose_exec_reviews(
 id bigint generated always as identity primary key,
 campaign_id uuid not null references public.rose_exec_campaigns(id),
 decision text not null check(decision in ('approved','rejected')),
 fingerprint text not null check(fingerprint ~ '^[0-9a-f]{64}$'),
 binding jsonb not null check(jsonb_typeof(binding)='object'),
 checks jsonb not null check(jsonb_typeof(checks)='object'),
 evidence text not null check(length(trim(evidence)) between 20 and 1500),
 reviewer uuid not null,
 created_at timestamptz not null default clock_timestamp()
);
create index if not exists rose_exec_reviews_campaign_idx on public.rose_exec_reviews(campaign_id,id desc);
alter table public.rose_exec_reviews enable row level security;
-- Readable by administrators; written only by rose_exec_review_campaign.
revoke all on public.rose_exec_reviews from public,anon,authenticated,service_role;
grant select on public.rose_exec_reviews to authenticated,service_role;
drop policy if exists rose_exec_review_admin_read on public.rose_exec_reviews;
create policy rose_exec_review_admin_read on public.rose_exec_reviews for select to authenticated
 using(exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid())));

create or replace function public.rose_exec_caller_allowed() returns boolean
language sql stable security invoker set search_path='' as $$
 select exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid()))
  or current_setting('role',true) in ('postgres','supabase_admin','service_role')
  or (coalesce(current_setting('role',true),'none')='none' and session_user in ('postgres','supabase_admin'));
$$;

-- Everything a reviewer approves. Null unless every source is present and current.
-- Epoch text keeps the result identical across session time zones.
create or replace function public.rose_exec_publication_binding(p_campaign uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object(
  'campaign',c.id,'product_id',p.id,'product',c.product-'source_updated_at','revision',extract(epoch from p.updated_at)::text,
  'creative',cr.output,'copy',cp.output,'affiliate',f.output,'image',i.output,
  'artwork',jsonb_build_object('asset',a.id,'path',a.object_path,'note',a.source_note,'object',o.id,'version',to_jsonb(o)->>'version','etag',to_jsonb(o)->'metadata'->>'eTag','updated',extract(epoch from o.updated_at)::text),
  'likeness',jsonb_build_object('asset',r.id,'path',r.object_path,'note',r.source_note,'object',ro.id,'version',to_jsonb(ro)->>'version','etag',to_jsonb(ro)->'metadata'->>'eTag','updated',extract(epoch from ro.updated_at)::text))
 from public.rose_exec_campaigns c
 join public.shopping_offers p on p.id=c.product_id and p.category<>'codes' and p.updated_at=(c.product->>'source_updated_at')::timestamptz
  and c.product-'source_updated_at'=jsonb_build_object('name',p.name,'category',p.category,'url',p.url,'image',p.image,'description',p.description,'catalog',p.catalog)
 join public.rose_exec_tasks cr on cr.campaign_id=c.id and cr.kind='creative' and cr.status='done'
 join public.rose_exec_tasks cp on cp.campaign_id=c.id and cp.kind='copy' and cp.status='done' and length(trim(cp.output->>'caption'))>0
 join public.rose_exec_tasks f on f.campaign_id=c.id and f.kind='affiliate' and f.status='done'
  and f.output->>'verification_method'='administrator_attestation' and length(trim(f.output->>'evidence'))>=20
  and f.output->>'url' ~* '^https://([a-z0-9-]+[.])?shopmy[.]us/[^[:space:]]+$'
 join public.rose_exec_tasks i on i.campaign_id=c.id and i.kind='image' and i.status='done' and length(trim(i.output->>'evidence'))>=20
 join public.rose_exec_assets a on a.id::text=i.output->>'asset_id' and a.kind='campaign_image' and a.campaign_id=c.id and a.source_revision=p.updated_at
 join public.rose_exec_assets r on r.id=a.reference_id and r.kind='likeness'
 join storage.buckets b on b.id='rose-executive-assets' and b.public is false
 join storage.objects o on o.bucket_id=b.id and o.name=a.object_path and o.updated_at is not null
 join storage.objects ro on ro.bucket_id=b.id and ro.name=r.object_path and ro.updated_at is not null
 where c.id=p_campaign and c.status<>'archived';
$$;
create or replace function public.rose_exec_binding_fingerprint(p_binding jsonb) returns text
language sql immutable security invoker set search_path='' as $$
 select encode(sha256(convert_to(p_binding::text,'UTF8')),'hex');
$$;
-- True only when the latest review approves exactly the current evidence.
create or replace function public.rose_exec_publication_ready(p_campaign uuid) returns boolean
language sql stable security invoker set search_path='' as $$
 select coalesce((select v.decision='approved' and v.fingerprint=public.rose_exec_binding_fingerprint(public.rose_exec_publication_binding(p_campaign))
  from public.rose_exec_reviews v where v.campaign_id=p_campaign order by v.id desc limit 1),false);
$$;

-- Read-only status and publication preview. Always computed live, never from the stored campaign label.
create or replace function public.rose_exec_publication_status(p_campaign uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare c public.rose_exec_campaigns; p public.shopping_offers; b jsonb; v public.rose_exec_reviews; fp text; missing text[]:='{}'; k text; is_ready boolean; is_current boolean;
begin
 if not public.rose_exec_caller_allowed() then raise exception 'Executive administrator access required' using errcode='42501'; end if;
 select * into c from public.rose_exec_campaigns where id=p_campaign;
 if not found then return jsonb_build_object('campaign_id',p_campaign,'ready',false,'state','unknown','missing',jsonb_build_array('campaign')); end if;
 select * into p from public.shopping_offers where id=c.product_id and category<>'codes';
 is_current:=coalesce(p.id is not null and p.updated_at=(c.product->>'source_updated_at')::timestamptz,false);
 b:=public.rose_exec_publication_binding(p_campaign);
 fp:=public.rose_exec_binding_fingerprint(b);
 is_ready:=public.rose_exec_publication_ready(p_campaign);
 select * into v from public.rose_exec_reviews where campaign_id=p_campaign order by id desc limit 1;
 if c.status='archived' then missing:=missing||'campaign'::text; end if;
 if not is_current then missing:=missing||'product'::text; end if;
 foreach k in array array['creative','copy','affiliate','image'] loop
  if not exists(select 1 from public.rose_exec_tasks t where t.campaign_id=c.id and t.kind=k and t.status='done') then missing:=missing||k; end if;
 end loop;
 if b is null and cardinality(missing)=0 then missing:=missing||'evidence'::text; end if;
 return jsonb_build_object('campaign_id',c.id,'ready',is_ready,'fingerprint',fp,'missing',to_jsonb(missing),
  'state',case when is_ready then 'ready' when b is null then 'incomplete' when v.id is null then 'review_required'
   when v.fingerprint=fp and v.decision='rejected' then 'rejected' else 'review_outdated' end,
  'review',case when v.id is null then null else jsonb_build_object('decision',v.decision,'evidence',v.evidence,'created_at',v.created_at,'matches',coalesce(v.fingerprint=fp,false)) end,
  'preview',case when b is null then null else jsonb_build_object('product_id',c.product_id,'name',c.product->>'name','offer_status',p.status,'retailer_url',c.product->>'url',
   'affiliate_url',b->'affiliate'->>'url','caption',b->'copy'->>'caption','artwork_path',b->'artwork'->>'path','artwork_asset',b->'artwork'->>'asset') end,
  'publication',jsonb_build_object('available',false,'owner_decisions',jsonb_build_array('public_artwork_hosting','affiliate_link_placement')));
end $$;
create or replace function public.rose_exec_publication_queue(p_campaigns uuid[]) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if not public.rose_exec_caller_allowed() then raise exception 'Executive administrator access required' using errcode='42501'; end if;
 if p_campaigns is null or cardinality(p_campaigns)>100 then raise exception 'Request 1 to 100 campaigns'; end if;
 return coalesce((select jsonb_agg(public.rose_exec_publication_status(x)) from unnest(p_campaigns) x),'[]'::jsonb);
end $$;

-- The only way to complete quality. A signed-in administrator reviews the exact evidence they were shown.
create or replace function public.rose_exec_review_campaign(p_campaign uuid,p_fingerprint text,p_decision text,p_checks jsonb,p_evidence text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare me uuid:=(select auth.uid()); c public.rose_exec_campaigns; b jsonb; fp text; q uuid; k text; checks jsonb:='{}'; rid bigint;
begin
 if me is null or not exists(select 1 from public.shop_admins a where a.user_id=me) then raise exception 'A signed-in administrator must review' using errcode='42501'; end if;
 if p_decision is null or p_decision not in ('approved','rejected') then raise exception 'Choose approve or reject'; end if;
 if p_evidence is null or length(trim(p_evidence)) not between 20 and 1500 then raise exception 'Document the combined review (20 to 1500 characters)'; end if;
 foreach k in array array['product_accuracy','authorized_likeness','claims_and_disclosure','affiliate_attribution'] loop
  if p_decision='approved' and (p_checks->k) is distinct from 'true'::jsonb then raise exception 'Approval requires every check: %',k; end if;
  checks:=checks||jsonb_build_object(k,coalesce(p_checks->k='true'::jsonb,false));
 end loop;
 select * into c from public.rose_exec_campaigns where id=p_campaign for update;
 if not found or c.status='archived' then raise exception 'Unknown or archived campaign'; end if;
 perform 1 from public.shopping_offers where id=c.product_id for share;
 perform 1 from public.rose_exec_tasks where campaign_id=c.id order by id for update;
 b:=public.rose_exec_publication_binding(p_campaign);
 if b is null then raise exception 'Campaign evidence is incomplete or out of date'; end if;
 fp:=public.rose_exec_binding_fingerprint(b);
 if p_fingerprint is distinct from fp then raise exception 'Campaign changed since it was displayed; refresh and review again'; end if;
 insert into public.rose_exec_reviews(campaign_id,decision,fingerprint,binding,checks,evidence,reviewer)
  values(c.id,p_decision,fp,b,checks,trim(p_evidence),me) returning id into rid;
 select id into q from public.rose_exec_tasks where campaign_id=c.id and kind='quality';
 if q is null then raise exception 'Quality task missing'; end if;
 perform public.rose_exec_task_state(q,case p_decision when 'approved' then 'done' else 'blocked' end,
  case p_decision when 'approved' then 'Combined review approved for the current evidence' else 'Combined review rejected; correct the evidence and review again' end,
  jsonb_build_object('decision',p_decision,'review_id',rid,'fingerprint',fp,'evidence',trim(p_evidence),'recorded_at',clock_timestamp()));
 update public.rose_exec_campaigns set status=case p_decision when 'approved' then 'ready' else 'blocked' end,updated_at=clock_timestamp() where id=c.id;
 return public.rose_exec_publication_status(c.id);
end $$;

-- Guards apply to every writer, including direct administrator table updates.
create or replace function public.rose_exec_guard_campaign() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status='ready' then
  if tg_op='INSERT' then raise exception 'A new campaign cannot be ready'; end if;
  if new.id is distinct from old.id or new.product_id is distinct from old.product_id or new.product is distinct from old.product or not public.rose_exec_publication_ready(old.id) then
   raise exception 'Ready requires an approved combined review of the current evidence';
  end if;
 end if;
 return new;
end $$;
create or replace function public.rose_exec_guard_task() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status='done' and new.kind='distribution' then raise exception 'No verified publishing adapter exists; distribution cannot be completed'; end if;
 if new.status='done' and new.kind='quality' and not public.rose_exec_publication_ready(new.campaign_id) then
  raise exception 'Quality requires an approved combined review of the current evidence';
 end if;
 return new;
end $$;
create or replace function public.rose_exec_demote_campaign() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update public.rose_exec_campaigns c set status='queued',updated_at=clock_timestamp()
  where c.status='ready' and c.id in (case when tg_op<>'INSERT' then old.campaign_id end,case when tg_op<>'DELETE' then new.campaign_id end)
   and not public.rose_exec_publication_ready(c.id);
 return null;
end $$;
drop trigger if exists rose_exec_guard_campaign on public.rose_exec_campaigns;
create trigger rose_exec_guard_campaign before insert or update on public.rose_exec_campaigns for each row execute function public.rose_exec_guard_campaign();
drop trigger if exists rose_exec_guard_task on public.rose_exec_tasks;
create trigger rose_exec_guard_task before insert or update on public.rose_exec_tasks for each row execute function public.rose_exec_guard_task();
drop trigger if exists rose_exec_demote_campaign on public.rose_exec_tasks;
create trigger rose_exec_demote_campaign after insert or update or delete on public.rose_exec_tasks for each row execute function public.rose_exec_demote_campaign();

-- Legacy entry point: affiliate keeps its signature but uses the attested path; URL-only images and
-- free-text quality can no longer complete a task.
create or replace function public.rose_exec_record_output(p_campaign uuid,p_kind text,p_url text,p_evidence text) returns void language plpgsql security invoker set search_path='' as $$
begin
 perform public.rose_exec_assert_admin();
 if p_kind='affiliate' then perform public.rose_exec_attach_affiliate(p_campaign,p_url,p_evidence);
 elsif p_kind='image' then raise exception 'Register and attach private campaign artwork instead of an image URL';
 elsif p_kind='quality' then raise exception 'Use rose_exec_review_campaign for the combined review';
 else raise exception 'Unsupported external output'; end if;
end $$;
create or replace function public.rose_exec_tick() returns jsonb language plpgsql security invoker set search_path='' as $$
declare s public.rose_exec_settings%rowtype; c public.rose_exec_campaigns%rowtype; t public.rose_exec_tasks%rowtype; p record; n integer:=0; new_count integer:=0; name text; cat text; new_state text;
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
  where o.category<>'codes' and (o.updated_at is distinct from (x.product->>'source_updated_at')::timestamptz or x.status='archived'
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
  if not exists(select 1 from public.shopping_offers o where o.id=c.product_id and o.updated_at=(c.product->>'source_updated_at')::timestamptz) then
   update public.rose_exec_campaigns set status='archived',updated_at=now() where id=c.id;
   insert into public.rose_exec_events(campaign_id,event,detail) values(c.id,'source_changed','Product removed or edited; campaign archived to prevent stale publication.');
   continue;
  end if;
  -- Quality evidence only counts while it matches the current combined review.
  if exists(select 1 from public.rose_exec_tasks y where y.campaign_id=c.id and y.kind='quality' and y.status='done')
   and not coalesce((public.rose_exec_publication_status(c.id)->>'ready')::boolean,false) then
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
  if not exists(select 1 from public.rose_exec_tasks where campaign_id=c.id and kind<>'distribution' and status<>'done')
   and coalesce((public.rose_exec_publication_status(c.id)->>'ready')::boolean,false) then new_state:='ready'; end if;
  update public.rose_exec_campaigns set status=new_state,updated_at=now() where id=c.id;
  n:=n+1;
 end loop;
 update public.rose_exec_settings set last_tick=now() where id=true;
 return jsonb_build_object('status','ran','enqueued',new_count,'processed',n);
end $$;

-- Remove readiness granted before this gate existed.
update public.rose_exec_campaigns c set status='queued',updated_at=clock_timestamp()
 where c.status='ready' and not public.rose_exec_publication_ready(c.id);

revoke all on function public.rose_exec_caller_allowed(),public.rose_exec_publication_binding(uuid),public.rose_exec_binding_fingerprint(jsonb),
 public.rose_exec_publication_ready(uuid),public.rose_exec_guard_campaign(),public.rose_exec_guard_task(),public.rose_exec_demote_campaign(),
 public.rose_exec_publication_status(uuid),public.rose_exec_publication_queue(uuid[]),public.rose_exec_review_campaign(uuid,text,text,jsonb,text)
 from public,anon,authenticated,service_role;
grant execute on function public.rose_exec_publication_status(uuid),public.rose_exec_publication_queue(uuid[]) to authenticated,service_role;
grant execute on function public.rose_exec_review_campaign(uuid,text,text,jsonb,text) to authenticated;
notify pgrst,'reload schema';
commit;
