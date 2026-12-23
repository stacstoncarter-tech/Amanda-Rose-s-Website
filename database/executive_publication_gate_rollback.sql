-- Reverses executive_publication_gate.sql by restoring the previous worker and legacy output function.
-- WARNING: this reopens the path where free text alone marks a campaign ready. Pause the worker and
-- treat every 'ready' label as unverified afterwards. Review history is kept for audit, not dropped.
-- RESTORES: previous functions, grants and triggers.
-- DOES NOT RESTORE: quality results and ready labels cleared when the gate was applied. Their previous values
-- are in rose_exec_events (event 'review_gate_reset') and can only be put back by hand. Evidence cleared by
-- later product refreshes is not recoverable, and the worker failure list is dropped. The sentence removed from
-- drafted captions is not put back.
-- KEEPS: the image types recorded with artwork, so applying the gate again does not lose them.
begin;
set local lock_timeout='3s';
drop trigger if exists rose_exec_a_caller on public.rose_exec_campaigns;
drop trigger if exists rose_exec_a_caller on public.rose_exec_tasks;
drop trigger if exists rose_exec_guard_campaign on public.rose_exec_campaigns;
drop trigger if exists rose_exec_guard_task on public.rose_exec_tasks;
drop trigger if exists rose_exec_demote_campaign on public.rose_exec_tasks;
create or replace function public.rose_exec_record_output(p_campaign uuid,p_kind text,p_url text,p_evidence text) returns void language plpgsql security invoker set search_path='' as $$
declare t public.rose_exec_tasks%rowtype;
begin
 perform public.rose_exec_assert_admin();
 if p_kind is null or p_kind not in ('affiliate','image','quality') then raise exception 'Unsupported external output'; end if;
 if p_evidence is null or length(trim(p_evidence))<15 or length(p_evidence)>1500 then raise exception 'Document actual verification and provenance'; end if;
 if p_kind='affiliate' and coalesce(p_url,'') !~* '^https://([a-z0-9-]+\.)?shopmy\.us/[^[:space:]]+$' then raise exception 'An actual ShopMy HTTPS link is required'; end if;
 if p_kind='image' and (coalesce(p_url,'') !~* '^https://[^[:space:]@/]+/[^[:space:]]+$' or length(p_url)>4096) then raise exception 'A stored HTTPS image URL is required'; end if;
 select * into t from public.rose_exec_tasks where campaign_id=p_campaign and kind=p_kind for update;
 if not found or exists(select 1 from public.rose_exec_campaigns where id=p_campaign and status='archived') then raise exception 'Unknown or archived campaign task'; end if;
 if p_kind='quality' and (select count(*) from public.rose_exec_tasks where campaign_id=p_campaign and kind in ('affiliate','image') and status='done')<>2 then raise exception 'Verify both source outputs before recording quality evidence'; end if;
 perform public.rose_exec_task_state(t.id,'done','External verification recorded',jsonb_build_object('url',case when p_kind='quality' then null else p_url end,'evidence',p_evidence,'recorded_at',now()));
 update public.rose_exec_campaigns set status='queued',updated_at=now() where id=p_campaign and status<>'archived';
 if p_kind in ('affiliate','image') then
  select * into t from public.rose_exec_tasks where campaign_id=p_campaign and kind='quality';
  perform public.rose_exec_task_state(t.id,'queued','Source changed; quality evidence requires refresh','{}'::jsonb);
 end if;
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
 -- Reconcile changed source snapshots; preserve campaign ID and invalidate old verification.
 for p in select o.id from public.shopping_offers o join public.rose_exec_campaigns x on x.product_id=o.id
  where o.category<>'codes' and (o.updated_at is distinct from (x.product->>'source_updated_at')::timestamptz or x.status='archived')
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
   when 'quality' then perform public.rose_exec_task_state(t.id,'blocked','Requires documented review of actual image, product fidelity, authorized likeness and affiliate attribution');
   when 'distribution' then perform public.rose_exec_task_state(t.id,'blocked','Requires verified website/social publishing adapters and confirmed publication receipts');
   end case;
  end loop;
  new_state:='blocked';
  if not exists(select 1 from public.rose_exec_tasks where campaign_id=c.id and kind<>'distribution' and status<>'done') then new_state:='ready'; end if;
  update public.rose_exec_campaigns set status=new_state,updated_at=now() where id=c.id;
  n:=n+1;
 end loop;
 update public.rose_exec_settings set last_tick=now() where id=true;
 return jsonb_build_object('status','ran','enqueued',new_count,'processed',n);
end $$;
create or replace function public.rose_exec_enqueue(p_product uuid) returns uuid language plpgsql security invoker set search_path='' as $$
declare p public.shopping_offers%rowtype; c uuid; k text; snapshot jsonb;
begin
 perform public.rose_exec_assert_admin();
 select * into p from public.shopping_offers where id=p_product and category<>'codes';
 if not found then raise exception 'Product not found or is a discount code'; end if;
 snapshot:=jsonb_build_object('name',p.name,'category',p.category,'url',p.url,'image',p.image,'description',p.description,'catalog',p.catalog,'source_updated_at',p.updated_at);
 insert into public.rose_exec_campaigns(product_id,product) values(p.id,snapshot)
 on conflict(product_id) do nothing returning id into c;
 if c is null then
  select id into c from public.rose_exec_campaigns where product_id=p.id for update;
  if exists(select 1 from public.rose_exec_campaigns where id=c and (product is distinct from snapshot or status='archived')) then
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
returns public.rose_exec_campaigns language plpgsql security invoker set search_path='' as $$
declare c public.rose_exec_campaigns;
begin
 perform public.rose_exec_assert_admin();
 select * into c from public.rose_exec_campaigns where id=p_campaign for update;
 if not found or c.status='archived' then raise exception 'Unknown or archived campaign'; end if;
 if not exists(select 1 from public.shopping_offers o where o.id=c.product_id and o.category<>'codes'
  and o.updated_at=(c.product->>'source_updated_at')::timestamptz) then
  raise exception 'Catalog revision changed; refresh the campaign before adding evidence';
 end if;
 return c;
end $$;
drop function if exists public.rose_exec_set_image_type(uuid,text);
drop function if exists public.rose_exec_review_campaign(uuid,text,text,jsonb,text);
drop function if exists public.rose_exec_publication_queue(uuid[]);
drop function if exists public.rose_exec_publication_status(uuid);
drop function if exists public.rose_exec_publication_admin(uuid);
drop function if exists public.rose_exec_publication_state(uuid);
drop function if exists public.rose_exec_worker_failed(uuid,text,text);
drop table if exists public.rose_exec_worker_failures;
drop function if exists public.rose_exec_guard_caller();
drop function if exists public.rose_exec_guard_campaign();
drop function if exists public.rose_exec_guard_task();
drop function if exists public.rose_exec_demote_campaign();
drop function if exists public.rose_exec_publication_ready(uuid);
drop function if exists public.rose_exec_publication_approved(uuid);
drop function if exists public.rose_exec_valid_review(uuid);
drop function if exists public.rose_exec_binding_fingerprint(jsonb);
drop function if exists public.rose_exec_publication_binding(uuid);
drop function if exists public.rose_exec_offer_available(jsonb);
drop function if exists public.rose_exec_try_same_product(jsonb,public.shopping_offers);
drop function if exists public.rose_exec_same_product(jsonb,public.shopping_offers);
drop function if exists public.rose_exec_content(jsonb);
drop function if exists public.rose_exec_evidence_ok(text);
drop function if exists public.rose_exec_safe_time(text);
drop function if exists public.rose_exec_plain_text(text);
alter table public.rose_exec_campaigns drop column if exists gate_checked_at;
notify pgrst,'reload schema';
commit;
