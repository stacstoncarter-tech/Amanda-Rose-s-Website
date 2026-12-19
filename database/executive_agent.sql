-- Additive executive control plane; production offer and content rows are never rewritten.
-- Existing admin membership is the authority boundary. No provider credentials are stored here.
begin;
create table if not exists public.rose_exec_settings (
 id boolean primary key default true check(id), paused boolean not null default false,
 capture_from timestamptz not null default now(), last_tick timestamptz,
 mission text not null default 'Grow Amanda Rose affiliate commerce; capture, produce, monetize and distribute accurate campaigns with minimal manual work.',
 additional_budget_cents integer not null default 0 check(additional_budget_cents >= 0)
);
insert into public.rose_exec_settings(id) values(true) on conflict do nothing;
create table if not exists public.rose_exec_agents (
 id text primary key check(id ~ '^[a-z][a-z0-9-]{1,62}$'),
 capability text not null check(capability in ('executive','creative','copy','affiliate','image','quality','distribution','development','analytics')),
 title text not null check(length(title) between 1 and 100),
 mission text not null check(length(mission) between 1 and 1500),
 active boolean not null default true, created_at timestamptz not null default now()
);
insert into public.rose_exec_agents(id,capability,title,mission) values
 ('executive','executive','Executive Agent','Create and supervise specialists; progress campaigns, resolve failures, and report evidence. Do not invent provider access or expand credentials.')
 on conflict do nothing;
create table if not exists public.rose_exec_campaigns(
 id uuid primary key default gen_random_uuid(), product_id uuid not null unique,
 product jsonb not null check(jsonb_typeof(product)='object'),
 status text not null default 'queued' check(status in ('queued','processing','blocked','ready','archived')),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.rose_exec_tasks(
 id uuid primary key default gen_random_uuid(), campaign_id uuid not null references public.rose_exec_campaigns(id) on delete cascade,
 kind text not null check(kind in ('creative','copy','affiliate','image','quality','distribution')),
 agent_id text references public.rose_exec_agents(id), status text not null default 'queued' check(status in ('queued','done','blocked')),
 reason text not null default '', output jsonb not null default '{}'::jsonb check(jsonb_typeof(output)='object'),
 updated_at timestamptz not null default now(), unique(campaign_id,kind)
);
create index if not exists rose_exec_tasks_status_idx on public.rose_exec_tasks(status,campaign_id);
create table if not exists public.rose_exec_events(
 id uuid primary key default gen_random_uuid(), campaign_id uuid references public.rose_exec_campaigns(id) on delete set null,
 event text not null, detail text not null default '', created_at timestamptz not null default now()
);
create index if not exists rose_exec_events_recent_idx on public.rose_exec_events(created_at desc);
-- Authentication and explicit grants; never allow anonymous access.
do $$
declare t text;
begin
 foreach t in array array['rose_exec_settings','rose_exec_agents','rose_exec_campaigns','rose_exec_tasks','rose_exec_events'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public, anon, authenticated',t);
  execute format('grant select,insert,update on public.%I to authenticated,service_role',t);
  execute format('drop policy if exists rose_exec_admin on public.%I',t);
  execute format('create policy rose_exec_admin on public.%I for all to authenticated using (exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid()))) with check (exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid())))',t);
 end loop;
 revoke update on public.rose_exec_events from authenticated;
end $$;
create or replace function public.rose_exec_assert_admin() returns void language plpgsql security invoker set search_path='' as $$
begin
 if current_user not in ('postgres','service_role','supabase_admin') and not exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid())) then
  raise exception 'Executive administrator access required' using errcode='42501';
 end if;
end $$;
create or replace function public.rose_exec_register(p_id text,p_capability text,p_title text,p_mission text) returns text language plpgsql security invoker set search_path='' as $$
begin
 perform public.rose_exec_assert_admin();
 if p_capability='executive' then raise exception 'The executive charter cannot be reassigned'; end if;
 insert into public.rose_exec_agents(id,capability,title,mission) values(p_id,p_capability,p_title,p_mission)
 on conflict(id) do update set title=excluded.title,mission=excluded.mission,active=true where rose_exec_agents.capability=excluded.capability and rose_exec_agents.id<>'executive';
 if not found then raise exception 'Agent ID already belongs to another capability'; end if;
 insert into public.rose_exec_events(event,detail) values('agent_registered',p_id||' · '||p_capability);
 return p_id;
end $$;
create or replace function public.rose_exec_specialist(p_kind text) returns text language plpgsql security invoker set search_path='' as $$
declare a text; spec text; label text;
begin
 perform public.rose_exec_assert_admin();
 select id into a from public.rose_exec_agents where capability=p_kind and active order by created_at,id limit 1;
 if a is not null then return a; end if;
 case p_kind
  when 'creative' then label:='Creative Director'; spec:='Create a product-specific visual brief with accurate likeness, garment details and three intended views.';
  when 'copy' then label:='Content Writer'; spec:='Draft disclosure-ready captions without false use, sponsorship or performance claims.';
  when 'affiliate' then label:='Affiliate Specialist'; spec:='Obtain and verify an authorized Amanda Rose ShopMy link; never treat a retailer URL as affiliate proof.';
  when 'image' then label:='Image Producer'; spec:='Generate with authorized likeness and product references, retain provenance and the exact product design.';
  when 'quality' then label:='Quality Reviewer'; spec:='Verify product accuracy, likeness authorization, claims and disclosure before release.';
  when 'distribution' then label:='Distribution Manager'; spec:='Publish only through verified website and platform adapters; require confirmed receipts.';
  else raise exception 'No bounded execution capability: %',p_kind;
 end case;
 a:=p_kind||'-specialist';
 perform public.rose_exec_register(a,p_kind,label,spec);
 return a;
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
create or replace function public.rose_exec_task_state(p_id uuid,p_status text,p_reason text,p_output jsonb default null) returns void language plpgsql security invoker set search_path='' as $$
declare t public.rose_exec_tasks%rowtype;
begin
 perform public.rose_exec_assert_admin();
 select * into t from public.rose_exec_tasks where id=p_id for update;
 if not found then raise exception 'Task not found'; end if;
 if t.status is distinct from p_status or t.reason is distinct from p_reason or (p_output is not null and t.output is distinct from p_output) then
  update public.rose_exec_tasks set status=p_status,reason=p_reason,output=coalesce(p_output,output),updated_at=now() where id=p_id;
  insert into public.rose_exec_events(campaign_id,event,detail) values(t.campaign_id,t.kind||'_'||p_status,p_reason);
 end if;
end $$;
-- Outputs only enter through a trusted administrator/connected executive, with attributed verification.
-- Validated shape is NOT proof of affiliate attribution or actual image QA; evidence must come from the real provider/reviewer.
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
-- No anonymous or public execution. All functions are invokers; table policies remain authoritative.
do $$
declare f record;
begin
 for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like 'rose_exec_%' loop
  execute format('revoke execute on function %s from public, anon',f.sig);
  execute format('grant execute on function %s to authenticated, service_role',f.sig);
 end loop;
end $$;
commit;
