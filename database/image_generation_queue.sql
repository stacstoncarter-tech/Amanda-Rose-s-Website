-- Private, automatic queue for AI campaign images. OPTIONAL: nothing in the website or the release needs it.
-- Apply as "postgres" after executive_publication_release.sql (the version with image types). Reverse with
-- image_generation_queue_rollback.sql.
--
-- FLOW: the Executive worker prepares a campaign's brief and assigns its image task. When the image worker asks
-- for work, each such campaign that the standing permissions allow becomes ONE request, built from the
-- campaign's product details and authorized reference images. The worker generates, checks and stores a private
-- PNG. The result is recorded as image type 'ai' and attached as an UNREVIEWED draft, so the campaign waits for
-- the normal combined review. No function here can review, approve or publish.
--
-- STANDING PERMISSIONS, each given once by a signed-in administrator:
--   product reference: an authorized picture of the exact product, for one product. Missing: nothing is made.
--   likeness reference: written consent for AI use and for sending the photo to the provider.
--   brand rule, by brand name or retailer address. Unlisted: allowed, but never with a person. A rule can forbid
--   AI images or allow people. If several rules match, the strictest wins.
--   A person appears only if every matching rule allows it AND a likeness is authorized for AI use.
--
-- $0 LIMIT for Cloudflare Workers AI. The free allowance is 10,000 neurons a day for the whole account; on the
-- Workers Free plan further calls fail, on Workers Paid they are BILLED. This database cannot see the plan: the
-- owner states it in free_plan_confirmation before an engine can be enabled. In addition:
--   * every call is counted BEFORE it is made, at its full listed price, and never given back, whatever happens;
--   * the daily budget is 2,000 neurons and can never be set above 5,000;
--   * at the budget, or when Cloudflare says the allowance is used, all calls stop until the next UTC day and
--     waiting requests keep their attempts;
--   * only the listed model can be used, and a "paid plan required" answer switches the engine off.
-- A person holding the Cloudflare token could still call it without this queue.
--
-- COMMERCIAL USE: the model's published weights are Apache-2.0, but Cloudflare also names the maker's own terms
-- (bfl.ai/legal/terms-of-service). Until the owner has read them and says so in terms_confirmation, the engine
-- stays marked as not cleared for commercial use and cannot be enabled.
--
-- WORKER CREDENTIAL: a Supabase Auth user of its own that is NOT in shop_admins, listed in rose_image_workers by
-- the owner. It can execute five functions, add one file at the path of the job it holds, and read that file and
-- that job's references. It has no table access. Never give a worker service_role, a database password or an
-- administrator's account. Provider tokens belong in the worker's environment, never in this database.
--
-- WHAT THE DATABASE CANNOT SEE: it compares Storage's size, type and MD5 with the worker's report but cannot open
-- an image, tell whether it shows a person, or judge the product. Decoding happens in the worker; the rest is the
-- reviewer's job. Engine, model and seed are the worker's statement, checked against the owner's settings.
--
-- LOCK ORDER: worker, campaign, product, job, limits. Recovery and assignment skip locked rows.
begin;
set local lock_timeout='3s';
do $$ begin
 if to_regprocedure('public.rose_exec_release_prepare(uuid,text)') is null or to_regprocedure('public.rose_exec_set_image_type(uuid,text)') is null or to_regprocedure('public.rose_catalog_brand(uuid,jsonb,text)') is null then
  raise exception 'Apply executive_publication_gate.sql and executive_publication_release.sql, with image types, and the catalog, first'; end if;
end $$;

create table if not exists public.rose_image_workers(
 user_id uuid primary key, label text not null check(length(trim(label)) between 3 and 80),
 active boolean not null default true, created_at timestamptz not null default clock_timestamp(), last_seen_at timestamptz
);
create table if not exists public.rose_image_engines(
 id text primary key check(id ~ '^[a-z][a-z0-9-]{1,40}$'),
 kind text not null check(kind in ('test','comfyui','cloudflare')),
 model text not null check(length(trim(model)) between 1 and 200),
 licence text not null check(length(trim(licence)) between 1 and 200),
 commercial_use boolean not null default false,
 workflow_sha256 text not null check(workflow_sha256 ~ '^[0-9a-f]{64}$'),
 max_references integer not null default 0 check(max_references between 0 and 4),
 width integer not null default 1024 check(width between 256 and 1536 and width%64=0),
 height integer not null default 1024 check(height between 256 and 1536 and height%64=0),
 output_tile_neurons numeric not null default 0, input_tile_neurons numeric not null default 0,
 enabled boolean not null default false,
 automatic boolean not null default false,
 free_plan_confirmation text, terms_confirmation text,
 check(not enabled or kind='test' or commercial_use),
 check(not automatic or kind<>'test'),
 -- Prices from Cloudflare's published table, read 2026-12-23. They may be raised here, never lowered.
 check(kind<>'cloudflare' or (model='@cf/black-forest-labs/flux-2-klein-4b' and output_tile_neurons>=26.05 and input_tile_neurons>=5.37)),
 check(not enabled or kind<>'cloudflare' or (length(trim(coalesce(free_plan_confirmation,'')))>=20 and length(trim(coalesce(terms_confirmation,'')))>=20))
);
create unique index if not exists rose_image_engines_automatic_idx on public.rose_image_engines(automatic) where automatic;
insert into public.rose_image_engines(id,kind,model,licence,workflow_sha256,max_references,output_tile_neurons,input_tile_neurons) values
 ('test','test','test-pattern-1','none: test pattern, not generated artwork',encode(sha256('rose-test-pattern-1'),'hex'),4,0,0),
 ('cloudflare-klein-4b','cloudflare','@cf/black-forest-labs/flux-2-klein-4b','Apache-2.0 weights; provider terms bfl.ai',encode(sha256('cloudflare:@cf/black-forest-labs/flux-2-klein-4b:rest-multipart-1'),'hex'),4,26.05,5.37) on conflict(id) do nothing;
create table if not exists public.rose_image_limits(
 provider text primary key check(provider='cloudflare'), daily_neurons integer not null default 2000 check(daily_neurons between 0 and 5000), stopped_until timestamptz, stop_reason text
);
insert into public.rose_image_limits(provider) values('cloudflare') on conflict do nothing;
create table if not exists public.rose_image_usage(provider text not null references public.rose_image_limits(provider), day date not null, calls integer not null, neurons numeric not null, primary key(provider,day));

create table if not exists public.rose_image_brand_rules(
 brand text primary key check(brand=lower(btrim(brand)) and length(brand) between 2 and 100),
 ai_images boolean not null, people boolean not null, note text not null, confirmed_by uuid not null, confirmed_at timestamptz not null default clock_timestamp(),
 check(ai_images or not people)
);
create table if not exists public.rose_image_references(
 id uuid primary key default gen_random_uuid(), role text not null check(role in ('product','likeness')),
 product_id uuid, product_name text, product_url text, asset_id uuid references public.rose_exec_assets(id),
 object_path text not null, etag text not null, size bigint not null, mimetype text not null check(mimetype in ('image/png','image/jpeg')),
 confirmations jsonb not null, note text not null, confirmed_by uuid not null, confirmed_at timestamptz not null default clock_timestamp(), withdrawn_at timestamptz,
 check((role='product' and product_id is not null and product_name is not null and product_url is not null and asset_id is null) or (role='likeness' and product_id is null and asset_id is not null))
);
create unique index if not exists rose_image_references_product_idx on public.rose_image_references(product_id) where role='product' and withdrawn_at is null;
create unique index if not exists rose_image_references_likeness_idx on public.rose_image_references(role) where role='likeness' and withdrawn_at is null;

create table if not exists public.rose_image_jobs(
 id uuid primary key default gen_random_uuid(),
 request_key text not null unique check(request_key ~ '^[A-Za-z0-9_-]{16,80}$'), request_hash text not null,
 campaign_id uuid not null references public.rose_exec_campaigns(id), task_id uuid not null,
 product jsonb not null, product_fingerprint text not null,
 reference_id uuid not null references public.rose_exec_assets(id), reference_ids uuid[] not null,
 engine_id text not null references public.rose_image_engines(id), engine jsonb not null,
 subject text not null check(subject in ('no_person','authorized_likeness')),
 prompt text not null check(length(prompt)<=2000), width integer not null, height integer not null, seed bigint not null,
 image_type text not null default 'ai' check(image_type='ai'),
 confirmations jsonb not null,
 origin text not null check(origin in ('executive','administrator')), requested_by uuid, created_at timestamptz not null default clock_timestamp(),
 status text not null default 'queued' check(status in ('queued','running','succeeded','failed','stale','cancelled')),
 attempts integer not null default 0 check(attempts>=0), max_attempts integer not null default 3 check(max_attempts between 1 and 5),
 next_attempt_at timestamptz not null default clock_timestamp(),
 lease_worker uuid, lease_token_hash text, lease_expires_at timestamptz, deadline_at timestamptz, result_path text, neurons_reserved numeric,
 result jsonb, result_md5 text, result_size bigint, asset_id uuid references public.rose_exec_assets(id), attached boolean,
 error_code text, finished_at timestamptz,
 check(attempts<=max_attempts), check((origin='administrator')=(requested_by is not null)),
 check(status<>'running' or (lease_worker is not null and lease_token_hash is not null and lease_expires_at is not null and deadline_at is not null and result_path is not null)),
 check(status<>'succeeded' or result is not null)
);
create unique index if not exists rose_image_jobs_open_idx on public.rose_image_jobs(campaign_id) where status in ('queued','running');
create index if not exists rose_image_jobs_ready_idx on public.rose_image_jobs(status,next_attempt_at,created_at);
create index if not exists rose_image_jobs_campaign_idx on public.rose_image_jobs(campaign_id,created_at desc);
create unique index if not exists rose_image_jobs_asset_idx on public.rose_image_jobs(asset_id) where asset_id is not null;
create table if not exists public.rose_image_audit(
 id bigint generated always as identity primary key, job_id uuid references public.rose_image_jobs(id),
 event text not null, actor uuid, attempt integer, detail jsonb not null default '{}', at timestamptz not null default clock_timestamp()
);
create index if not exists rose_image_audit_job_idx on public.rose_image_audit(job_id,id);
create index if not exists rose_image_audit_path_idx on public.rose_image_audit((detail->>'path')) where event='claimed';

do $$ declare t text; begin
 foreach t in array array['rose_image_workers','rose_image_engines','rose_image_limits','rose_image_usage','rose_image_brand_rules','rose_image_references','rose_image_jobs','rose_image_audit'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated,service_role',t);
  execute format('grant select on public.%I to authenticated',t);
  execute format('drop policy if exists rose_image_admin_read on public.%I',t);
  execute format('create policy rose_image_admin_read on public.%I for select to authenticated using(exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid())))',t);
 end loop;
end $$;
revoke all on sequence public.rose_image_audit_id_seq from public,anon,authenticated,service_role;

-- History can only grow. A database owner could still remove this trigger deliberately.
create or replace function public.rose_image_audit_guard() returns trigger language plpgsql set search_path=pg_catalog,pg_temp as $$
begin raise exception 'Image generation history cannot be changed'; end $$;
drop trigger if exists rose_image_audit_fixed on public.rose_image_audit;
create trigger rose_image_audit_fixed before update or delete or truncate on public.rose_image_audit for each statement execute function public.rose_image_audit_guard();

create or replace function public.rose_image_log(p_job public.rose_image_jobs,p_event text,p_detail jsonb default '{}') returns void
language sql security invoker set search_path=pg_catalog,pg_temp as $$
 insert into public.rose_image_audit(job_id,event,actor,attempt,detail) values(p_job.id,p_event,(select auth.uid()),p_job.attempts,p_detail);
$$;
create or replace function public.rose_image_admin() returns uuid language plpgsql stable security invoker set search_path=pg_catalog,pg_temp as $$
declare me uuid:=(select auth.uid()); begin
 if me is null or not exists(select 1 from public.shop_admins a where a.user_id=me) then raise exception 'A signed-in administrator is required' using errcode='42501'; end if;
 return me; end $$;
create or replace function public.rose_image_worker() returns uuid language plpgsql stable security invoker set search_path=pg_catalog,pg_temp as $$
declare me uuid:=(select auth.uid()); begin
 if me is null or not exists(select 1 from public.rose_image_workers w where w.user_id=me and w.active)
  or exists(select 1 from public.shop_admins a where a.user_id=me) then raise exception 'A registered image worker is required' using errcode='42501'; end if;
 return me; end $$;
create or replace function public.rose_image_day(p_at timestamptz) returns date language sql immutable set search_path=pg_catalog,pg_temp as $$ select (p_at at time zone 'UTC')::date $$;
-- Five minutes into the next UTC day, so a slightly fast clock here cannot restart early.
create or replace function public.rose_image_next_day(p_at timestamptz) returns timestamptz language sql immutable set search_path=pg_catalog,pg_temp as $$
 select ((public.rose_image_day(p_at)+1)::timestamp at time zone 'UTC')+interval '5 minutes' $$;

-- Standing permissions -----------------------------------------------------------------------------------
create or replace function public.rose_image_set_brand_rule(p_brand text,p_ai_images boolean,p_people boolean,p_note text) returns void
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare me uuid:=public.rose_image_admin(); b text:=lower(public.rose_exec_plain_text(p_brand)); begin
 if length(b) not between 2 and 100 or p_ai_images is null or p_people is null then raise exception 'Name the brand or retailer address and choose both answers'; end if;
 if p_people and not p_ai_images then raise exception 'People cannot be allowed where AI images are not'; end if;
 if not public.rose_exec_evidence_ok(p_note) or length(p_note)>1500 then raise exception 'Document the brand rule you checked and where'; end if;
 insert into public.rose_image_brand_rules(brand,ai_images,people,note,confirmed_by) values(b,p_ai_images,p_people,btrim(p_note),me)
  on conflict(brand) do update set ai_images=excluded.ai_images,people=excluded.people,note=excluded.note,confirmed_by=excluded.confirmed_by,confirmed_at=clock_timestamp();
 insert into public.rose_image_audit(event,actor,detail) values('brand_rule_set',me,jsonb_build_object('brand',b,'ai_images',p_ai_images,'people',p_people,'note',btrim(p_note)));
end $$;
create or replace function public.rose_image_authorize_reference(p_role text,p_product uuid,p_path text,p_asset uuid,p_confirmations jsonb,p_note text) returns uuid
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare me uuid:=public.rose_image_admin(); need text[]; k text; confirmed jsonb:='{}'; path text:=p_path; o storage.objects; p public.shopping_offers; r uuid; begin
 if p_role='product' then need:=array['rights','exact_product','provider_transfer'];
  if p_asset is not null or coalesce(p_path,'') !~ '^generation-references/[0-9a-f-]{36}[.](png|jpeg)$' then raise exception 'Upload the product picture to generation-references first'; end if;
  select * into p from public.shopping_offers where id=p_product and category<>'codes'; if not found then raise exception 'Unknown product'; end if;
 elsif p_role='likeness' then need:=array['rights','likeness_consent','ai_use','provider_transfer'];
  select object_path into path from public.rose_exec_assets where id=p_asset and kind='likeness'; if not found or p_product is not null or p_path is not null then raise exception 'Choose a saved likeness reference'; end if;
 else raise exception 'Choose a product or likeness reference'; end if;
 foreach k in array need loop
  if (p_confirmations->k) is distinct from 'true'::jsonb then raise exception 'Confirm before authorizing: %',k; end if;
  confirmed:=confirmed||jsonb_build_object(k,true);
 end loop;
 if not public.rose_exec_evidence_ok(p_note) or length(p_note)>1500 then raise exception 'Document the rights and consent for this reference'; end if;
 select x.* into o from storage.objects x join storage.buckets b on b.id=x.bucket_id and b.public is false where x.bucket_id='rose-executive-assets' and x.name=path;
 if not found then raise exception 'Private upload not found'; end if;
 if coalesce(btrim(o.metadata->>'eTag','"'),'') !~ '^[0-9a-f]{32}$' or coalesce(o.metadata->>'size','') !~ '^[1-9][0-9]{0,7}$' or coalesce(o.metadata->>'mimetype','') not in ('image/png','image/jpeg') then raise exception 'The reference must be a finished PNG or JPEG upload'; end if;
 update public.rose_image_references set withdrawn_at=clock_timestamp() where role=p_role and withdrawn_at is null and (p_role='likeness' or product_id=p_product);
 insert into public.rose_image_references(role,product_id,product_name,product_url,asset_id,object_path,etag,size,mimetype,confirmations,note,confirmed_by)
  values(p_role,p.id,p.name,p.url,p_asset,path,btrim(o.metadata->>'eTag','"'),(o.metadata->>'size')::bigint,o.metadata->>'mimetype',confirmed,btrim(p_note),me) returning id into r;
 insert into public.rose_image_audit(event,actor,detail) values('reference_authorized',me,jsonb_build_object('reference',r,'role',p_role,'confirmed',confirmed));
 return r;
end $$;
create or replace function public.rose_image_withdraw_reference(p_reference uuid) returns void language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare me uuid:=public.rose_image_admin(); begin
 update public.rose_image_references set withdrawn_at=clock_timestamp() where id=p_reference and withdrawn_at is null; if not found then raise exception 'Unknown reference'; end if;
 insert into public.rose_image_audit(event,actor,detail) values('reference_withdrawn',me,jsonb_build_object('reference',p_reference)); end $$;
-- Still authorized, and still the same stored file for the same product?
create or replace function public.rose_image_reference_ok(p_ref public.rose_image_references) returns boolean language sql stable security invoker set search_path=pg_catalog,pg_temp as $$
 select coalesce(p_ref.id is not null and p_ref.withdrawn_at is null and exists(select 1 from storage.objects o where o.bucket_id='rose-executive-assets' and o.name=p_ref.object_path and btrim(o.metadata->>'eTag','"')=p_ref.etag and o.metadata->>'size'=p_ref.size::text)
  and (p_ref.role='likeness' or exists(select 1 from public.shopping_offers p where p.id=p_ref.product_id and p.name=p_ref.product_name and p.url=p_ref.product_url)),false) $$;

-- What may be made for a campaign right now, or the reasons why nothing may.
create or replace function public.rose_image_plan(p_campaign uuid,p_engine text default null) returns jsonb language plpgsql stable security invoker set search_path=pg_catalog,pg_temp as $$
declare c public.rose_exec_campaigns; p public.shopping_offers; e public.rose_image_engines; product public.rose_image_references; person public.rose_image_references;
 why text[]:='{}'; maker text; host text; ai boolean; people boolean; gate uuid; txt text; begin
 select * into c from public.rose_exec_campaigns where id=p_campaign; if not found or c.status='archived' then return jsonb_build_object('allowed',false,'reasons',jsonb_build_array('campaign')); end if;
 select * into p from public.shopping_offers where id=c.product_id;
 if not public.rose_exec_offer_available(to_jsonb(p)) or not coalesce(public.rose_exec_try_same_product(c.product,p),false) then why:=why||'product_changed'::text; end if;
 if not exists(select 1 from public.rose_exec_tasks t where t.campaign_id=c.id and t.kind='creative' and t.status='done') then why:=why||'brief'::text; end if;
 if not exists(select 1 from public.rose_exec_tasks t join public.rose_exec_agents a on a.id=t.agent_id and a.active and a.capability='image' where t.campaign_id=c.id and t.kind='image') then why:=why||'image_agent'::text; end if;
 select * into e from public.rose_image_engines where enabled and (id=p_engine or (p_engine is null and automatic)); if not found then why:=why||'engine'::text; end if;
 -- The catalog's own answer: it also knows brands that are not saved with older products.
 maker:=lower(public.rose_exec_plain_text(public.rose_catalog_brand(c.product_id,c.product->'catalog',c.product->>'url')));
 host:=lower(substring(c.product->>'url' from '^[hH][tT][tT][pP][sS]?://([^/:?#@]+)'));
 select coalesce(bool_and(r.ai_images),true),coalesce(bool_and(r.people),false) into ai,people from public.rose_image_brand_rules r where r.brand=maker or host=r.brand or right(host,length(r.brand)+1)='.'||r.brand;
 if not ai then why:=why||'brand_forbids_ai'::text; end if;
 select * into product from public.rose_image_references r where r.role='product' and r.product_id=c.product_id and r.withdrawn_at is null;
 if not public.rose_image_reference_ok(product) then why:=why||'product_reference'::text; end if;
 select * into person from public.rose_image_references r where r.role='likeness' and r.withdrawn_at is null;
 people:=people and public.rose_image_reference_ok(person);
 if coalesce(e.max_references,0)<(case when people then 2 else 1 end) then why:=why||'engine_references'::text; end if;
 -- The publishing rules link every artwork to one saved likeness, even when it is not used.
 gate:=case when people then person.asset_id else (select a.id from public.rose_exec_assets a join storage.objects o on o.bucket_id='rose-executive-assets' and o.name=a.object_path where a.kind='likeness' order by a.created_at,a.id limit 1) end;
 if gate is null then why:=why||'saved_likeness'::text; end if;
 if cardinality(why)>0 then return jsonb_build_object('allowed',false,'reasons',to_jsonb(why)); end if;
 -- Retailer text is data: shortened, without links, and placed before the rules so that the rules come last.
 txt:=left(regexp_replace(public.rose_exec_plain_text(c.product->>'description'),'(https?://|www[.])[^ ]*','','gi'),300);
 return jsonb_build_object('allowed',true,'subject',case when people then 'authorized_likeness' else 'no_person' end,'engine',e.id,'gate_reference',gate,
  'references',case when people then jsonb_build_array(product.id,person.id) else jsonb_build_array(product.id) end,
  'confirmations',jsonb_build_object('product_reference',product.confirmations,'likeness_reference',case when people then person.confirmations end,'brand',maker,'retailer',host,'people_allowed',people),
  'prompt','Realistic commercial product photograph for an online shop. Product: '||left(public.rose_exec_plain_text(c.product->>'name'),120)||'. '||case when txt<>'' then 'Shop description: '||txt||' ' else '' end
   ||'Image 0 is the exact product. Keep its shape, proportions, colors, materials, seams, labels and logos exactly as shown. Do not add, remove or redesign any part. '
   ||case when people then 'Image 1 is the only person shown. Keep the face and body as in image 1, fully and modestly dressed, in a natural everyday setting with the product. '
     when c.product->>'category'='fashion' then 'Show the garment alone, laid flat or on a plain hanger. '
     when c.product->>'category'='beauty' then 'Show the closed package standing on a clean surface. ' else 'Show the product alone in a simple, tidy home setting at its true size. ' end
   ||'Soft natural daylight, plain background, sharp focus. '||case when people then '' else 'No people: no face, hands, body, skin, mannequin or silhouette. ' end||'No added text, prices, badges, watermarks or other brands.');
end $$;
create or replace function public.rose_image_outlook(p_campaign uuid) returns jsonb language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
begin perform public.rose_image_admin(); return public.rose_image_plan(p_campaign); end $$;
-- Does the request still describe the campaign and live product exactly, and is it still permitted?
create or replace function public.rose_image_current(p_job public.rose_image_jobs) returns boolean
language plpgsql stable security invoker set search_path=pg_catalog,pg_temp as $$ declare w jsonb; begin
 if not exists(select 1 from public.rose_exec_campaigns c where c.id=p_job.campaign_id and c.product=p_job.product) then return false; end if;
 w:=public.rose_image_plan(p_job.campaign_id,p_job.engine_id);
 return coalesce((w->>'allowed')::boolean and w->>'subject'=p_job.subject and w->'references'=to_jsonb(p_job.reference_ids),false);
end $$;

-- Queue internals ------------------------------------------------------------------------------------------
create or replace function public.rose_image_release(p_job public.rose_image_jobs,p_status text,p_code text,p_next timestamptz,p_attempts integer) returns void
language sql security invoker set search_path=pg_catalog,pg_temp as $$
 update public.rose_image_jobs set status=p_status,error_code=p_code,next_attempt_at=coalesce(p_next,next_attempt_at),attempts=p_attempts,finished_at=case when p_status='queued' then null else clock_timestamp() end,
  lease_worker=null,lease_token_hash=null,lease_expires_at=null,deadline_at=null,result_path=null,neurons_reserved=null where id=p_job.id; $$;
-- Ends one running attempt: another try after a growing delay, or a final failure.
create or replace function public.rose_image_end_attempt(p_job public.rose_image_jobs,p_code text,p_retry boolean) returns text
language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
declare state text:=case when p_retry and p_job.attempts<p_job.max_attempts then 'queued' else 'failed' end; begin
 perform public.rose_image_release(p_job,state,p_code,clock_timestamp()+least(interval '30 seconds'*power(2,greatest(p_job.attempts,1)-1),interval '1 hour'),p_job.attempts);
 perform public.rose_image_log(p_job,case state when 'queued' then 'retry_scheduled' else 'failed' end,jsonb_build_object('code',p_code));
 return state; end $$;
-- Waits without using up an attempt: the provider, not the request, is the problem.
create or replace function public.rose_image_defer(p_job public.rose_image_jobs,p_code text,p_until timestamptz) returns text
language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$ begin
 perform public.rose_image_release(p_job,'queued',p_code,p_until,greatest(p_job.attempts-1,0));
 perform public.rose_image_log(p_job,'deferred',jsonb_build_object('code',p_code,'until',p_until)); return 'deferred'; end $$;
create or replace function public.rose_image_mark_stale(p_job public.rose_image_jobs) returns void language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$ begin
 perform public.rose_image_release(p_job,'stale','no_longer_valid',null,p_job.attempts); perform public.rose_image_log(p_job,'stale'); end $$;
create or replace function public.rose_image_recover() returns void language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
declare j public.rose_image_jobs; begin
 for j in select * from public.rose_image_jobs where status='running' and least(lease_expires_at,deadline_at)<=clock_timestamp() order by id limit 50 for update skip locked loop
  perform public.rose_image_end_attempt(j,case when j.deadline_at<=clock_timestamp() then 'timed_out' else 'lease_expired' end,true); end loop;
 for j in select * from public.rose_image_jobs where status='queued' order by id limit 50 for update skip locked loop
  if not public.rose_image_current(j) then perform public.rose_image_mark_stale(j); end if; end loop;
end $$;
create or replace function public.rose_image_create(p_campaign uuid,p_engine text,p_key text,p_hash text,p_by uuid,p_seed bigint) returns uuid
language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
declare c public.rose_exec_campaigns; w jsonb; e public.rose_image_engines; t uuid; j public.rose_image_jobs; begin
 select * into c from public.rose_exec_campaigns where id=p_campaign; w:=public.rose_image_plan(p_campaign,p_engine); if not (w->>'allowed')::boolean then return null; end if;
 select * into e from public.rose_image_engines where id=w->>'engine'; select id into t from public.rose_exec_tasks where campaign_id=c.id and kind='image';
 insert into public.rose_image_jobs(request_key,request_hash,campaign_id,task_id,product,product_fingerprint,reference_id,reference_ids,engine_id,engine,subject,prompt,width,height,seed,confirmations,origin,requested_by)
  values(p_key,p_hash,c.id,t,c.product,encode(sha256(convert_to(c.product::text,'UTF8')),'hex'),(w->>'gate_reference')::uuid,array(select x::uuid from jsonb_array_elements_text(w->'references') with ordinality v(x,n) order by n),
   e.id,to_jsonb(e)-'free_plan_confirmation'-'terms_confirmation',w->>'subject',w->>'prompt',e.width,e.height,p_seed,w->'confirmations',case when p_by is null then 'executive' else 'administrator' end,p_by) returning * into j;
 perform public.rose_image_log(j,'requested',jsonb_build_object('origin',j.origin,'task',t,'engine',j.engine_id,'subject',j.subject,'product',j.product_fingerprint,'references',j.reference_ids));
 return j.id; end $$;
-- Turns the Executive's open image tasks into requests: one per campaign and product version. A failed,
-- cancelled or finished one is not repeated by itself; an administrator can ask again.
create or replace function public.rose_image_assign() returns integer language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
declare c record; n integer:=0; fp text; begin
 if not pg_try_advisory_xact_lock(76230292) or not exists(select 1 from public.rose_image_engines where automatic and enabled) then return 0; end if;
 for c in select x.id,x.product from public.rose_exec_campaigns x join public.rose_image_references r on r.role='product' and r.product_id=x.product_id and r.withdrawn_at is null
   join public.rose_exec_tasks t on t.campaign_id=x.id and t.kind='image' and t.status in ('queued','blocked') and t.agent_id is not null
  where x.status<>'archived' and not exists(select 1 from public.rose_image_jobs j where j.campaign_id=x.id and (j.status in ('queued','running') or (j.product=x.product and j.status<>'stale')))
   and (public.rose_image_plan(x.id)->>'allowed')::boolean order by x.updated_at,x.id limit 25 for share of x skip locked loop
  begin
   fp:=encode(sha256(convert_to(c.product::text,'UTF8')),'hex');
   if public.rose_image_create(c.id,null,'auto-'||c.id||'-'||left(fp,24)||'-'||(select count(*) from public.rose_image_jobs where campaign_id=c.id),fp,null,('x'||left(md5(c.id::text||fp),8))::bit(32)::bigint & 2147483647) is not null then n:=n+1; end if;
  exception when unique_violation then null; end;
 end loop;
 return n; end $$;

-- An administrator asks for another image of a campaign, under the same permissions.
create or replace function public.rose_image_request(p_key text,p_campaign uuid,p_seed bigint,p_engine text default null) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare me uuid:=public.rose_image_admin(); j public.rose_image_jobs; h text:=encode(sha256(convert_to(jsonb_build_array(p_campaign,p_seed,p_engine)::text,'UTF8')),'hex'); w jsonb; made uuid; begin
 if coalesce(p_key,'') !~ '^[A-Za-z0-9_-]{16,80}$' or p_key like 'auto-%' then raise exception 'A request key of 16 to 80 letters or digits is required'; end if;
 if p_seed is null or p_seed not between 0 and 2147483647 then raise exception 'Choose a seed from 0 to 2147483647'; end if;
 perform pg_advisory_xact_lock(hashtextextended('rose-image:'||p_key,0));
 select * into j from public.rose_image_jobs where request_key=p_key;
 if found then
  if j.request_hash<>h or j.requested_by is distinct from me then raise exception 'This request key was already used for a different request'; end if;
  return jsonb_build_object('job_id',j.id,'status',j.status,'repeated',true);
 end if;
 perform 1 from public.rose_exec_campaigns where id=p_campaign for share; perform public.rose_image_recover();
 w:=public.rose_image_plan(p_campaign,p_engine); if not (w->>'allowed')::boolean then raise exception 'No image can be made: %',(select string_agg(x,', ') from jsonb_array_elements_text(w->'reasons') x); end if;
 made:=public.rose_image_create(p_campaign,p_engine,p_key,h,me,p_seed);
 return jsonb_build_object('job_id',made,'status','queued','repeated',false);
exception when unique_violation then raise exception 'This campaign already has an image request in progress';
end $$;
create or replace function public.rose_image_cancel(p_job uuid) returns text language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare j public.rose_image_jobs; begin
 perform public.rose_image_admin(); select * into j from public.rose_image_jobs where id=p_job for update; if not found then raise exception 'Unknown image request'; end if;
 if j.status not in ('queued','running') then return j.status; end if;
 perform public.rose_image_release(j,'cancelled',j.error_code,null,j.attempts); perform public.rose_image_log(j,'cancelled'); return 'cancelled'; end $$;

-- Worker functions -----------------------------------------------------------------------------------------
-- One job at a time per worker identity. The token is returned once and only its hash is stored.
create or replace function public.rose_image_claim(p_engines text[],p_lease_seconds integer default 120) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare me uuid:=public.rose_image_worker(); j public.rose_image_jobs; token text; begin
 if p_lease_seconds is null or p_lease_seconds not between 30 and 600 then raise exception 'Choose a lease from 30 to 600 seconds'; end if;
 perform 1 from public.rose_image_workers where user_id=me for update; update public.rose_image_workers set last_seen_at=clock_timestamp() where user_id=me;
 if (select paused from public.rose_exec_settings where id) then return null; end if;
 perform public.rose_image_recover(); perform public.rose_image_assign();
 if exists(select 1 from public.rose_image_jobs where status='running' and lease_worker=me) then return null; end if;
 select x.* into j from public.rose_image_jobs x join public.rose_image_engines e on e.id=x.engine_id and e.enabled
  where x.status='queued' and x.next_attempt_at<=clock_timestamp() and x.engine_id=any(p_engines)
   and not (e.kind='cloudflare' and exists(select 1 from public.rose_image_limits l where l.provider='cloudflare' and l.stopped_until>clock_timestamp()))
  order by x.created_at,x.id limit 1 for update of x skip locked;
 if not found then return null; end if;
 if not public.rose_image_current(j) then perform public.rose_image_mark_stale(j); return null; end if;
 token:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
 update public.rose_image_jobs set status='running',attempts=attempts+1,lease_worker=me,lease_token_hash=encode(sha256(convert_to(token,'UTF8')),'hex'),
  lease_expires_at=clock_timestamp()+make_interval(secs=>p_lease_seconds),deadline_at=clock_timestamp()+interval '30 minutes',error_code=null,neurons_reserved=null,
  -- Test output lives outside every folder that artwork can be registered from.
  result_path=case when engine->>'kind'='test' then 'generation-tests/' else 'campaigns/' end||campaign_id||'/'||gen_random_uuid()||'.png' where id=j.id returning * into j;
 perform public.rose_image_log(j,'claimed',jsonb_build_object('path',j.result_path));
 return jsonb_build_object('job_id',j.id,'token',token,'attempt',j.attempts,'lease_expires_at',j.lease_expires_at,'engine',j.engine,'prompt',j.prompt,'width',j.width,'height',j.height,'seed',j.seed,'subject',j.subject,
  'product_fingerprint',j.product_fingerprint,'result_path',j.result_path,
  'references',(select jsonb_agg(jsonb_build_object('role',r.role,'path',r.object_path,'md5',r.etag,'size',r.size,'type',r.mimetype) order by v.n) from unnest(j.reference_ids) with ordinality v(id,n) join public.rose_image_references r on r.id=v.id));
end $$;
-- The job row, locked, if this worker holds it right now.
create or replace function public.rose_image_held(p_job uuid,p_token text) returns public.rose_image_jobs language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
declare me uuid:=public.rose_image_worker(); j public.rose_image_jobs; begin
 select * into j from public.rose_image_jobs where id=p_job for update;
 if not found or j.lease_worker is distinct from me or j.lease_token_hash is distinct from encode(sha256(convert_to(coalesce(p_token,''),'UTF8')),'hex')
  or (j.status<>'succeeded' and (j.status<>'running' or least(j.lease_expires_at,j.deadline_at)<=clock_timestamp())) then raise exception 'Lease lost' using errcode='55000'; end if;
 return j; end $$;
create or replace function public.rose_image_heartbeat(p_job uuid,p_token text,p_lease_seconds integer default 120) returns text language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare j public.rose_image_jobs:=public.rose_image_held(p_job,p_token); begin
 if p_lease_seconds is null or p_lease_seconds not between 30 and 600 then raise exception 'Choose a lease from 30 to 600 seconds'; end if;
 if j.status<>'running' then return j.status; end if;
 if not public.rose_image_current(j) then perform public.rose_image_mark_stale(j); return 'stale'; end if;
 update public.rose_image_jobs set lease_expires_at=least(deadline_at,clock_timestamp()+make_interval(secs=>p_lease_seconds)) where id=j.id; return 'running'; end $$;
-- Called immediately before each provider call. The price is computed here, not by the worker, and counted for
-- good. One call per attempt: a repeated question is refused, so a lost answer costs an attempt, never money.
create or replace function public.rose_image_spend(p_job uuid,p_token text) returns text language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare j public.rose_image_jobs:=public.rose_image_held(p_job,p_token); l public.rose_image_limits; e public.rose_image_engines; cost numeric; used numeric; today date; begin
 if j.status<>'running' then return j.status; end if;
 if j.neurons_reserved is not null then return 'already_spent'; end if;
 if not public.rose_image_current(j) then perform public.rose_image_mark_stale(j); return 'stale'; end if;
 select * into e from public.rose_image_engines where id=j.engine_id and enabled and kind='cloudflare'; if not found then raise exception 'That image engine is not enabled'; end if;
 select * into l from public.rose_image_limits where provider='cloudflare' for update; today:=public.rose_image_day(clock_timestamp());
 if l.stopped_until>clock_timestamp() then return public.rose_image_defer(j,l.stop_reason,l.stopped_until); end if;
 cost:=ceil(ceil(j.width/512.0)*ceil(j.height/512.0)*e.output_tile_neurons+cardinality(j.reference_ids)*e.input_tile_neurons);
 used:=coalesce((select neurons from public.rose_image_usage where provider='cloudflare' and day=today),0);
 if used+cost>l.daily_neurons then return public.rose_image_defer(j,'daily_budget_reached',public.rose_image_next_day(clock_timestamp())); end if;
 insert into public.rose_image_usage values('cloudflare',today,1,cost) on conflict(provider,day) do update set calls=rose_image_usage.calls+1,neurons=rose_image_usage.neurons+excluded.neurons;
 update public.rose_image_jobs set neurons_reserved=cost where id=j.id;
 perform public.rose_image_log(j,'neurons_reserved',jsonb_build_object('neurons',cost,'day',today,'day_total',used+cost,'day_limit',l.daily_neurons)); return 'allowed'; end $$;
-- Only known codes are accepted, so nothing private can be written here. The database decides what happens next.
create or replace function public.rose_image_fail(p_job uuid,p_token text,p_code text) returns text language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare j public.rose_image_jobs:=public.rose_image_held(p_job,p_token); till timestamptz;
 again text[]:=array['engine_unavailable','engine_error','engine_busy','engine_timeout','invalid_image','reference_unavailable','upload_failed','worker_stopped'];
 final text[]:=array['oversized','wrong_dimensions','unsupported_request','reference_unusable','content_credentials','engine_mismatch','result_refused','paid_plan_required'];
 stops text[]:=array['free_allowance_used','provider_configuration']; begin
 if p_code is null or not p_code=any(again||final||stops) then raise exception 'Unknown failure code'; end if;
 if j.status<>'running' then return j.status; end if;
 if p_code=any(stops) then
  -- The allowance returns with the next UTC day; a wrong token or account is worth another look in an hour.
  till:=case p_code when 'free_allowance_used' then public.rose_image_next_day(clock_timestamp()) else clock_timestamp()+interval '1 hour' end;
  update public.rose_image_limits set stopped_until=greatest(stopped_until,till),stop_reason=p_code where provider='cloudflare'; return public.rose_image_defer(j,p_code,till);
 end if;
 if p_code='paid_plan_required' then update public.rose_image_engines set enabled=false,automatic=false where id=j.engine_id; end if;
 return public.rose_image_end_attempt(j,p_code,p_code=any(again)); end $$;

create or replace function public.rose_image_complete(p_job uuid,p_token text,p_result jsonb) returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare j public.rose_image_jobs; o storage.objects; asset uuid; cid uuid; clean jsonb:='{}'; k text; hang boolean:=false; begin
 perform public.rose_image_worker();
 -- Campaign, product, then job. Neither can change between these checks and the saved draft.
 select campaign_id into cid from public.rose_image_jobs where id=p_job; perform 1 from public.rose_exec_campaigns where id=cid for update;
 perform 1 from public.shopping_offers where id=(select product_id from public.rose_exec_campaigns where id=cid) for share;
 j:=public.rose_image_held(p_job,p_token);
 if j.status='succeeded' then
  if j.result->>'sha256' is distinct from p_result->>'sha256' then raise exception 'This request already has a different result'; end if;
  return jsonb_build_object('status','succeeded','asset_id',j.asset_id,'attached',j.attached,'repeated',true);
 end if;
 if not public.rose_image_current(j) then perform public.rose_image_mark_stale(j); return jsonb_build_object('status','stale','asset_id',null,'attached',false,'repeated',false); end if;
 if p_result->>'product_fingerprint' is distinct from j.product_fingerprint then raise exception 'The result is for a different product'; end if;
 if p_result->>'engine' is distinct from j.engine_id or p_result->>'model' is distinct from j.engine->>'model' or p_result->>'licence' is distinct from j.engine->>'licence'
  or p_result->>'workflow_sha256' is distinct from j.engine->>'workflow_sha256' or p_result->>'seed' is distinct from j.seed::text then raise exception 'The result does not match the approved engine settings'; end if;
 if j.engine->>'kind'='cloudflare' and j.neurons_reserved is null then raise exception 'This image was made without counting its cost'; end if;
 if p_result->>'width' is distinct from j.width::text or p_result->>'height' is distinct from j.height::text then raise exception 'The result has the wrong dimensions'; end if;
 if coalesce(p_result->>'sha256','') !~ '^[0-9a-f]{64}$' or coalesce(p_result->>'md5','') !~ '^[0-9a-f]{32}$' or coalesce(p_result->>'size','') !~ '^[1-9][0-9]{0,7}$'
  or coalesce(p_result->>'source_sha256','') !~ '^[0-9a-f]{64}$' or coalesce(p_result->>'source_type','') not in ('image/png','image/jpeg') then raise exception 'The result has no usable checksum'; end if;
 select x.* into o from storage.objects x join storage.buckets b on b.id=x.bucket_id and b.public is false where x.bucket_id='rose-executive-assets' and x.name=j.result_path;
 if not found then raise exception 'Private upload not found'; end if;
 if (p_result->>'size')::bigint>10485760 or o.metadata->>'size' is distinct from p_result->>'size' or o.metadata->>'mimetype' is distinct from 'image/png'
  or btrim(o.metadata->>'eTag','"') is distinct from p_result->>'md5' then raise exception 'The stored file is not the reported image'; end if;
 if exists(select 1 from storage.objects r where r.bucket_id=o.bucket_id and (r.name like 'references/%' or r.name like 'generation-references/%') and btrim(r.metadata->>'eTag','"')=p_result->>'md5' and r.metadata->>'size'=o.metadata->>'size') then
  raise exception 'The result is identical to a private reference'; end if;
 foreach k in array array['engine','model','licence','workflow_sha256','seed','sha256','md5','size','width','height','source_sha256','source_type','product_fingerprint'] loop clean:=clean||jsonb_build_object(k,p_result->>k); end loop;
 clean:=clean||jsonb_build_object('neurons',j.neurons_reserved);
 if j.engine->>'kind'<>'test' then
  insert into public.rose_exec_assets(object_path,kind,campaign_id,source_revision,reference_id,source_note,created_by,image_type)
   values(j.result_path,'campaign_image',j.campaign_id,(j.product->>'source_updated_at')::timestamptz,j.reference_id,
    'AI-generated image from the image worker. Not reviewed by a person. '||case j.subject when 'no_person' then 'Requested without any person; the linked likeness was not used.' else 'Requested with the authorized likeness.' end
    ||' Engine: '||j.engine_id||'. Model: '||(j.engine->>'model')||'. Licence: '||(j.engine->>'licence')||'. Seed: '||j.seed||'. SHA-256: '||(p_result->>'sha256')||'. Request: '||j.id||'.',j.lease_worker,'ai') returning id into asset;
  -- Artwork a person attached in the meantime is never replaced.
  update public.rose_exec_tasks set status='done',reason='AI draft attached automatically; no person has reviewed it',updated_at=clock_timestamp(),
   output=jsonb_build_object('asset_id',asset,'evidence','Attached automatically by the image worker. No person has reviewed this AI-generated draft.','attached_by','image-worker','reviewed_by_person',false,'recorded_at',clock_timestamp())
   where campaign_id=j.campaign_id and kind='image' and status<>'done'; hang:=found;
  if hang then
   update public.rose_exec_tasks set status='queued',reason='New AI draft; combined review by a person required',output='{}',updated_at=clock_timestamp() where campaign_id=j.campaign_id and kind='quality';
   update public.rose_exec_campaigns set status='queued',updated_at=clock_timestamp() where id=j.campaign_id;
  end if;
  insert into public.rose_exec_events(campaign_id,event,detail) values(j.campaign_id,'ai_image_draft_saved','AI-generated draft saved privately'||case when hang then ' and attached for review' else '; other artwork is already attached' end||'. Not reviewed or published.');
 end if;
 update public.rose_image_jobs set status='succeeded',result=clean,result_md5=p_result->>'md5',result_size=(p_result->>'size')::bigint,asset_id=asset,attached=hang,error_code=null,finished_at=clock_timestamp() where id=j.id;
 perform public.rose_image_log(j,case when asset is null then 'test_completed' when hang then 'draft_attached' else 'draft_saved' end,clean||jsonb_build_object('path',j.result_path,'asset',asset));
 return jsonb_build_object('status','succeeded','asset_id',asset,'attached',hang,'repeated',false);
end $$;

-- Storage rule: a worker may add one file at its job's path, and read only that file and that job's references.
create or replace function public.rose_image_object_allowed(p_name text,p_write boolean) returns boolean language sql stable security definer set search_path=pg_catalog,pg_temp as $$
 select exists(select 1 from public.rose_image_jobs j join public.rose_image_workers w on w.user_id=j.lease_worker and w.active
  where j.lease_worker=(select auth.uid()) and j.status='running' and least(j.lease_expires_at,j.deadline_at)>clock_timestamp() and not exists(select 1 from public.shop_admins a where a.user_id=j.lease_worker)
   and (j.result_path=p_name or (not p_write and exists(select 1 from public.rose_image_references r where r.id=any(j.reference_ids) and r.withdrawn_at is null and r.object_path=p_name)))); $$;
drop policy if exists rose_image_worker_insert on storage.objects;
create policy rose_image_worker_insert on storage.objects for insert to authenticated with check(bucket_id='rose-executive-assets' and public.rose_image_object_allowed(name,true));
drop policy if exists rose_image_worker_read on storage.objects;
create policy rose_image_worker_read on storage.objects for select to authenticated using(bucket_id='rose-executive-assets' and public.rose_image_object_allowed(name,false));

-- Refuses test output as artwork, including a copy imported by hand; refuses a file a worker was given a path for
-- unless it arrives through rose_image_complete; and keeps every worker image, or exact copy of one, typed 'ai'.
create or replace function public.rose_image_asset_guard() returns trigger language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare issued boolean:=exists(select 1 from public.rose_image_audit a where a.event='claimed' and a.detail->>'path'=new.object_path); made jsonb; begin
 select j.engine into made from storage.objects o join public.rose_image_jobs j on j.result_md5=btrim(o.metadata->>'eTag','"') and j.result_size::text=o.metadata->>'size'
  where o.bucket_id='rose-executive-assets' and o.name=new.object_path order by (j.engine->>'kind'='test') desc limit 1;
 if new.object_path like 'generation-tests/%' or made->>'kind'='test' then raise exception 'Test pattern images cannot be used as artwork'; end if;
 if issued and (tg_op='INSERT' or new.object_path is distinct from old.object_path)
  and not exists(select 1 from public.rose_image_jobs j where j.result_path=new.object_path and j.status='running' and j.lease_worker=(select auth.uid())) then raise exception 'This file belongs to an unfinished image request'; end if;
 if new.kind='campaign_image' and ((issued and new.image_type is distinct from 'ai') or (made is not null and new.image_type in ('photo','layout'))) then raise exception 'This image was made with AI; its type cannot be changed'; end if;
 return new; end $$;
drop trigger if exists rose_image_asset_source on public.rose_exec_assets;
create trigger rose_image_asset_source before insert or update on public.rose_exec_assets for each row execute function public.rose_image_asset_guard();

do $$ declare f regprocedure; begin
 for f in select p.oid::regprocedure from pg_proc p where p.pronamespace='public'::regnamespace and p.proname like 'rose\_image\_%' loop
  execute format('revoke all on function %s from public,anon,authenticated,service_role',f); end loop;
end $$;
grant execute on function public.rose_image_set_brand_rule(text,boolean,boolean,text),public.rose_image_authorize_reference(text,uuid,text,uuid,jsonb,text),public.rose_image_withdraw_reference(uuid),public.rose_image_outlook(uuid),
 public.rose_image_request(text,uuid,bigint,text),public.rose_image_cancel(uuid),
 public.rose_image_claim(text[],integer),public.rose_image_heartbeat(uuid,text,integer),public.rose_image_spend(uuid,text),public.rose_image_fail(uuid,text,text),public.rose_image_complete(uuid,text,jsonb),
 public.rose_image_object_allowed(text,boolean) to authenticated;
commit;
