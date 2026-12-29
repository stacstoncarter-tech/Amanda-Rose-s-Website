-- Private, automatic queue for AI campaign images. OPTIONAL: nothing in the website or the release needs it.
-- Apply as "postgres" after executive_artwork_people.sql. Reverse with image_generation_queue_rollback.sql, and always
-- before that file's rollback. executive_artwork_people_verify.sql knows this file: it must still say PASS, with the
-- queue applied or rolled back. After any change here run: bash tests/db/rehearsal-checks.sh --rebuild
-- Nothing runs by itself until image_generation_schedule.sql is applied. See workers/image-generation/RUNBOOK.md.
--
-- FLOW: the Executive worker prepares a campaign's brief and assigns its image task. When the image worker asks
-- for work, each such campaign that the standing permissions allow becomes ONE request, built from the
-- campaign's product details and authorized reference images. The worker generates, checks and stores a private
-- PNG. It is added to its campaign as image type 'ai', as a DRAFT: the image task stays open. Who is shown is left
-- empty, because no code here can see that: an administrator looks, records it, attaches the picture, and then the
-- normal combined review follows. No function here can attach, review, approve or publish.
--
-- STANDING PERMISSIONS, each given once by a signed-in administrator:
--   product reference: an authorized picture of the exact product, for one product. Missing: nothing is made.
--   brand rule AND retailer rule. Both are required: without either, nothing is made. A rule says whether AI
--   images are allowed and whether they may show people. Names and addresses are compared in a simplified form
--   (rose_image_brand_key, rose_image_host_key); one that cannot be simplified is refused, never ignored.
--   Any matching rule that forbids wins.
--   likeness reference: written consent for AI use and for sending the photo to the provider.
--   A person appears only if the brand rule and every matching retailer rule allow it, a likeness is authorized,
--   AND the owner has set likeness_transfer for the provider in rose_image_limits. It is off by default and has
--   no function: the provider terms on uploaded photos are unresolved (see README.md). ComfyUI sends nothing out.
--
-- PRIVATE IMAGE LIBRARY (private_image_library.sql, optional here): it alone says who is in a photo. A likeness is sent
-- only while it is an active reference there, at the same path, of a photo marked "Amanda alone" that is not set aside or
-- being deleted. Without the library, or when it cannot be read, no likeness is sent. A converted copy has no recorded
-- checksum and is not sent. Just before each call the worker states the SHA-256 of the exact bytes it is about to send
-- (rose_image_spend): a likeness must match its photo, and a product picture must be unknown to the library, also among
-- deleted photos. Otherwise nothing is sent or counted, and that permission ends. A mark changed after the call has
-- started cannot call it back.
--
-- PRIVATE FILES OF THE LIBRARY: a product picture is also compared, by size and checksum, with every file in the library's
-- own bucket rose-private-originals, previews included, and with every such file and every reference copy it ever kept.
-- Those are remembered here ('private_file': size, checksum and time, no name) by a trigger on two of the library's tables,
-- because the files can be replaced or deleted. The trigger never holds up the library: what it could not record is
-- shown by image_generation_status.sql, and running this file again records it. Run this file again if the library was
-- installed after it. When a file cannot be compared (rose_image_private_file), nothing is permitted or sent.
--
-- PRIVATE PHOTOS: an exact copy of anything in references/ or of any saved likeness is refused as a product
-- picture, when it is authorized and again before each call. A re-saved, cropped or resized copy is a different
-- file to the database: ONLY A PERSON can catch that, which is why no_person must be confirmed.
--
-- $0 LIMIT for Cloudflare Workers AI. The free allowance is 10,000 neurons a day for the whole account; on the
-- Workers Free plan further calls fail, on Workers Paid they are BILLED. This database cannot see the plan: the
-- owner states it in free_plan_confirmation before an engine can be enabled. In addition:
--   * every call is counted BEFORE it is made, at its full listed price, and never given back, whatever happens;
--   * the daily budget is 2,000 neurons and can never be set above 4,500: two days together stay below 10,000,
--     so a clock here that is wrong, even by a full day, cannot reach the free allowance;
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
-- LOCK ORDER: worker, campaign, product, job, library (0.2 seconds at most), limits. Recovery and assignment skip locked rows.
begin;
set local lock_timeout='3s';
do $$ begin
 if to_regprocedure('public.rose_exec_release_prepare(uuid,text)') is null or to_regprocedure('public.rose_exec_correct_artwork(uuid,jsonb,jsonb,boolean)') is null or to_regprocedure('public.rose_catalog_meta(uuid,jsonb)') is null then
  raise exception 'Apply executive_publication_gate.sql, executive_publication_release.sql, executive_artwork_people.sql and the catalog first'; end if;
 -- "create table if not exists" would keep tables of an earlier version, without the present protections.
 if exists(select 1 from pg_attribute where attrelid=to_regclass('public.rose_image_jobs') and attname='attached' and not attisdropped)
  or (select count(*) from pg_class where relnamespace='public'::regnamespace and relkind='r' and relname like 'rose\_image\_%')>0 and (select count(*) from pg_attribute a
   where (a.attrelid,a.attname) in ((to_regclass('public.rose_image_brand_rules'),'kind'),(to_regclass('public.rose_image_limits'),'likeness_transfer')) and not a.attisdropped)<2 then
  raise exception 'Tables of an earlier image queue version are present. Nothing was changed' using hint='Run image_generation_queue_rollback.sql. It removes unused tables; if they stay, they hold history and a developer must decide what happens to it.'; end if;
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
 provider text primary key check(provider='cloudflare'), daily_neurons integer not null default 2000 check(daily_neurons between 0 and 4500), stopped_until timestamptz, stop_reason text,
 -- The owner's separate decision that likeness photos may be sent to this provider. Off until the owner sets it.
 likeness_transfer boolean not null default false, likeness_transfer_note text,
 check(not likeness_transfer or length(trim(coalesce(likeness_transfer_note,'')))>=20)
);
insert into public.rose_image_limits(provider) values('cloudflare') on conflict do nothing;
-- The maximum also reaches a table that was already here.
update public.rose_image_limits set daily_neurons=4500 where daily_neurons>4500;
alter table public.rose_image_limits drop constraint if exists rose_image_limits_daily_neurons_check;
alter table public.rose_image_limits add constraint rose_image_limits_daily_neurons_check check(daily_neurons between 0 and 4500);
create table if not exists public.rose_image_usage(provider text not null references public.rose_image_limits(provider), day date not null, calls integer not null, neurons numeric not null, primary key(provider,day));

create table if not exists public.rose_image_brand_rules(
 kind text not null check(kind in ('brand','retailer')), key text not null check(length(key) between 2 and 250), entered_as text not null,
 ai_images boolean not null, people boolean not null, note text not null, confirmed_by uuid not null, confirmed_at timestamptz not null default clock_timestamp(),
 primary key(kind,key), check(ai_images or not people)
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
 reference_id uuid references public.rose_exec_assets(id), reference_ids uuid[] not null,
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
 result jsonb, result_md5 text, result_size bigint, asset_id uuid references public.rose_exec_assets(id),
 error_code text, finished_at timestamptz,
 check(attempts<=max_attempts), check((origin='administrator')=(requested_by is not null)),
 check(status<>'running' or (lease_worker is not null and lease_token_hash is not null and lease_expires_at is not null and deadline_at is not null and result_path is not null)),
 check(status<>'succeeded' or result is not null), check((subject='authorized_likeness')=(reference_id is not null))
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
create index if not exists rose_image_audit_left_idx on public.rose_image_audit((detail->>'md5')) where event='file_left';
create index if not exists rose_image_audit_private_idx on public.rose_image_audit((detail->>'size'),(detail->>'md5')) where event='private_file';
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
-- One simple form for every way of writing a brand: no accents, case, spaces, punctuation, trade marks or company
-- endings. Null when letters are left that are not plain Latin, so a look-alike cannot pass as another brand.
create or replace function public.rose_image_brand_key(p_name text) returns text language plpgsql immutable set search_path=pg_catalog,pg_temp as $$
declare t text:=lower(public.rose_exec_plain_text(regexp_replace(p_name,E'[\u00ad\u200b-\u200f\u2060-\u2064\ufeff]','','g'))); before text; begin
 if t ~ '://|^www[.]' then return null; end if;
 t:=translate(t,E'\u2122\u2120\u00ae\u00a9\u00f8\u0142\u0111\u0131',E'    oldi'); t:=replace(replace(replace(t,E'\u00df','ss'),E'\u00e6','ae'),E'\u0153','oe');
 t:=lower(regexp_replace(normalize(t,NFKD),E'[\u0300-\u036f\u0027\u0060\u00b4\u02b0-\u02ff\u2018-\u201f\u2032-\u2037.]','','g'));
 t:=btrim(regexp_replace(t,E'[\u0001-\u002f\u003a-\u0060\u007b-\u00bf\u2000-\u206f\u2100-\u214f\u2190-\u2bff\u3000-\u303f]+',' ','g'));
 loop before:=t; t:=regexp_replace(t,' (inc|incorporated|llc|ltd|limited|corp|corporation|company|co|gmbh|plc|llp|sa|ag|bv|srl|spa)$',''); exit when t=before; end loop;
 t:=replace(t,' ',''); return case when t ~ '^[a-z0-9]{2,100}$' then t end; end $$;
-- The host of a web address or bare domain, without www, sign-in part, port or final dot. Null if it is not plain.
create or replace function public.rose_image_host_key(p_address text) returns text language plpgsql immutable set search_path=pg_catalog,pg_temp as $$
declare t text:=lower(public.rose_exec_plain_text(p_address)); begin
 t:=regexp_replace(t,'^https?:[/\\]*',''); t:=regexp_replace(t,'[/\\?#].*$',''); t:=regexp_replace(t,'^.*@',''); t:=regexp_replace(t,':[0-9]*$',''); t:=regexp_replace(rtrim(t,'.'),'^(www[.])+','');
 return case when length(t)<=250 and t ~ '^([a-z0-9]([a-z0-9-]*[a-z0-9])?[.])+[a-z]([a-z0-9-]*[a-z0-9])$' then t end; end $$;
create or replace function public.rose_image_host_matches(p_host text,p_rule text) returns boolean language sql immutable set search_path=pg_catalog,pg_temp as $$
 select coalesce(p_host=p_rule or right(p_host,length(p_rule)+1)='.'||p_rule,false) $$;
-- Affiliate and short-link services. A link on one says nothing about the real shop, so it never gets a rule or an
-- image. This is the only list; it holds well-known services, and one that is missing cannot be recognised by name.
create or replace function public.rose_image_link_service(p_host text) returns boolean language sql immutable set search_path=pg_catalog,pg_temp as $$
 select exists(select 1 from unnest(array['shopmy.us','ltk.com','liketk.it','liketoknow.it','shopltk.com','rstyle.me','shopstyle.it','geni.us','howl.link','howl.me','narrativ.com','prf.hn','avantlink.com','magik.ly','fave.co','mavely.app','mavely.com',
  'amzn.to','a.co','bit.ly','bitly.com','tinyurl.com','t.co','goo.gl','ow.ly','buff.ly','rebrand.ly','cutt.ly','is.gd','t.ly','lnk.to','shorturl.at','linktr.ee','linkin.bio','beacons.ai','app.link','onelink.me','page.link',
  'shop-links.co','skimresources.com','skimlinks.com','redirectingat.com','viglink.com','sovrn.co','digidip.net','linksynergy.com','shareasale.com','shrsl.com','awin1.com','zenaps.com','tidd.ly',
  'anrdoezrs.net','dpbolvw.net','jdoqocy.com','kqzyfj.com','tkqlhc.com','emjcd.com','dotomi.com','pxf.io','sjv.io','7eer.net','evyy.net','ojrq.net','flexlinkspro.com','flexlinks.com','pepperjamnetwork.com',
  'pntra.com','pntrs.com','pntrac.com','gopjn.com','pjtra.com','pjatr.com','webgains.com','tradedoubler.com']) x where public.rose_image_host_matches(p_host,x)) $$;
-- The same for a whole address: also true when another web address travels inside it, which is how services that are
-- not on the list pass people on. A short link of an unknown service still looks like a shop.
create or replace function public.rose_image_forwards(p_address text) returns boolean language sql immutable set search_path=pg_catalog,pg_temp as $$
 select public.rose_image_link_service(public.rose_image_host_key(p_address)) or coalesce(regexp_replace(public.rose_exec_plain_text(p_address),'^[a-z]+:[/\\]*[^/\\?#]*','','i') ~* '(https?|ftp)(:|%(25)*3a)([/\\]|%(25)*(2f|5c)){1,}|[=/](www[.]|%(25)*2f%(25)*2f)',false) $$;
-- Endings shared by unrelated shops, such as co.uk: a rule for one would cover them all. Also a short list, not the
-- complete public one; the products listed when a rule is saved show what it really covers.
create or replace function public.rose_image_shared_suffix(p_host text) returns boolean language sql immutable set search_path=pg_catalog,pg_temp as $$
 select coalesce(p_host ~ '^(co|com|net|org|gov|gob|gouv|ac|edu|or|ne|go|gen|web|biz|info|firm|store|shop|ltd|plc|me|nom|mil|sch|asn|id|ind|res|tv|pro|name|press|art|blog|eco)[.][a-z]{2}$'
  or p_host ~ '^(uk|us|eu|de|gb|br|cn|jp|jpn|kr|mex|ru|sa|se|za|africa|qc|hu|no|co)[.](com|net|org)$' or p_host in ('myshopify.com','shopify.com','square.site','weebly.com','wixsite.com','wix.com','squarespace.com','bigcartel.com','mybigcommerce.com','etsy.com','storenvy.com','ecwid.com','company.site','carrd.co','webflow.io',
  'wordpress.com','blogspot.com','github.io','vercel.app','netlify.app','pages.dev','workers.dev','web.app','firebaseapp.com','herokuapp.com','framer.website','glitch.me'),false) $$;
-- The brand saved for a product, or null. The catalog also knows brands that are not saved with older products.
create or replace function public.rose_image_maker(p_product uuid,p_catalog jsonb) returns text language sql stable security invoker set search_path=pg_catalog,pg_temp as $$
 select public.rose_image_brand_key(public.rose_catalog_meta(p_product,p_catalog)->>'brand') $$;
-- Saves one rule. Answers with the products it covers now, so that a rule matching nothing is noticed, and with the
-- rule it replaced. Turning a "no" into a "yes", for AI images or for people, needs p_lift_ban.
-- The earlier form without p_lift_ban would skip that confirmation.
drop function if exists public.rose_image_set_brand_rule(text,text,boolean,boolean,text);
create or replace function public.rose_image_set_brand_rule(p_kind text,p_name text,p_ai_images boolean,p_people boolean,p_note text,p_lift_ban boolean default false) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare me uuid:=public.rose_image_admin(); k text; hits jsonb; n integer; old public.rose_image_brand_rules; was jsonb; lifted boolean; begin
 if p_kind is null or p_kind not in ('brand','retailer') or p_ai_images is null or p_people is null then raise exception 'Choose brand or retailer, and both answers'; end if;
 k:=case p_kind when 'brand' then public.rose_image_brand_key(p_name) else public.rose_image_host_key(p_name) end;
 if k is null then raise exception '%',case p_kind when 'brand' then 'This brand name cannot be compared safely. Use its name in plain letters, not a web address' else 'This is not a plain web address. Use a form like shop.example.com' end; end if;
 if p_kind='retailer' and public.rose_image_link_service(k) then raise exception 'This is a link service, not a shop. Use the address of the shop it leads to'; end if;
 if p_kind='retailer' and public.rose_image_shared_suffix(k) then raise exception 'Many unrelated shops share this ending. Use the address of one shop'; end if;
 if p_people and not p_ai_images then raise exception 'People cannot be allowed where AI images are not'; end if;
 if not public.rose_exec_evidence_ok(p_note) or length(p_note)>1500 then raise exception 'Document the brand rule you checked and where'; end if;
 perform pg_advisory_xact_lock(hashtextextended('rose-image-rule:'||p_kind||':'||k,0));
 select * into old from public.rose_image_brand_rules where kind=p_kind and key=k;
 if found then was:=jsonb_build_object('entered_as',old.entered_as,'ai_images',old.ai_images,'people',old.people,'note',old.note,'confirmed_by',old.confirmed_by,'confirmed_at',old.confirmed_at); end if;
 lifted:=coalesce((p_ai_images and not old.ai_images) or (p_people and not old.people),false);
 if lifted and p_lift_ban is distinct from true then raise exception 'The saved rule says no to %. Confirm with p_lift_ban that it should now say yes',case when p_ai_images and not old.ai_images then 'AI images' else 'people' end; end if;
 insert into public.rose_image_brand_rules(kind,key,entered_as,ai_images,people,note,confirmed_by) values(p_kind,k,left(btrim(p_name),300),p_ai_images,p_people,btrim(p_note),me)
  on conflict(kind,key) do update set entered_as=excluded.entered_as,ai_images=excluded.ai_images,people=excluded.people,note=excluded.note,confirmed_by=excluded.confirmed_by,confirmed_at=clock_timestamp();
 select count(*),coalesce(jsonb_agg(jsonb_build_object('id',x.id,'name',x.name) order by x.name,x.id) filter(where x.at<=50),'[]') into n,hits from (select p.id,p.name,row_number() over(order by p.name,p.id) as at from public.shopping_offers p
  where p.category<>'codes' and case p_kind when 'brand' then public.rose_image_maker(p.id,p.catalog)=k else public.rose_image_host_matches(public.rose_image_host_key(p.url),k) end) x;
 insert into public.rose_image_audit(event,actor,detail) values('brand_rule_set',me,jsonb_build_object('kind',p_kind,'key',k,'ai_images',p_ai_images,'people',p_people,'note',btrim(p_note),'products',n,'previous',was,'lifted_ban',lifted));
 return jsonb_build_object('kind',p_kind,'key',k,'previous',was,'lifted_ban',lifted,'product_count',n,'products',hits);
end $$;
-- What is remembered of a private file: its size and MD5. Without a plain MD5 also a mark for this one upload, made from
-- Storage's own random numbers, so that a repair of the same upload can be recognised. Nothing when it has no size.
create or replace function public.rose_image_private_print(o storage.objects) returns jsonb language sql stable security invoker set search_path=pg_catalog,pg_temp as $$
 select case when o.metadata->>'size' ~ '^[0-9]+$' then jsonb_build_object('size',o.metadata->>'size','md5',m,'upload',case when m is null then md5(o.id::text||':'||(to_jsonb(o)->>'version')) end) end
  from (select case when btrim(o.metadata->>'eTag','"') ~ '^[0-9a-f]{32}$' then btrim(o.metadata->>'eTag','"') end as m) x $$;
-- Sizes remembered without a checksum, for this size or for all, unless the same upload was recorded with one later.
create or replace function public.rose_image_private_unclear(p_size text default null) returns bigint language sql stable security invoker set search_path=pg_catalog,pg_temp as $$
 select count(*) from public.rose_image_audit a where a.event='private_file' and a.detail->>'md5' is null and (p_size is null or a.detail->>'size'=p_size)
  and not exists(select 1 from public.rose_image_audit c where c.event='private_file' and c.detail->>'size'=a.detail->>'size' and c.detail->>'md5' is not null and c.detail->>'upload'=a.detail->>'upload') $$;
-- Is there, or was there, a private file of the library with these bytes? 'yes' or 'no', or why that cannot be told:
-- 'bucket': it is missing although the library is here; 'file': a file has no plain MD5 and has this size, or no size;
-- 'memory': such a file was here. Doubt refuses a permission and postpones a call, but ends nothing.
create or replace function public.rose_image_private_file(p_etag text,p_size text) returns text language sql stable security invoker set search_path=pg_catalog,pg_temp as $$
 with d as (select md5=p_etag as same,coalesce(md5,'') !~ '^[0-9a-f]{32}$' as doubt from (select btrim(o.metadata->>'eTag','"') as md5,o.metadata->>'size' as size from storage.objects o where o.bucket_id='rose-private-originals') f where size=p_size or coalesce(size,'') !~ '^[0-9]+$')
 select case when exists(select 1 from d where same) or exists(select 1 from public.rose_image_audit a where a.event='private_file' and a.detail->>'size'=p_size and a.detail->>'md5'=p_etag) then 'yes'
  when to_regclass('public.rose_private_images') is not null and not exists(select 1 from storage.buckets where id='rose-private-originals') then 'bucket'
  when exists(select 1 from d where doubt) then 'file' when public.rose_image_private_unclear(p_size)>0 then 'memory' else 'no' end $$;
-- Remembers these files. The names are always given, so that Storage's index is used.
create or replace function public.rose_image_remember_private(p_bucket text,p_paths text[]) returns void language sql security invoker set search_path=pg_catalog,pg_temp as $$
 insert into public.rose_image_audit(event,detail) select distinct 'private_file',case when u.mark is null then f.p else f.p||jsonb_build_object('upload',u.mark) end
  from (select o.id,to_jsonb(o)->>'version' as version,public.rose_image_private_print(o) as p from storage.objects o where o.bucket_id=p_bucket and o.name=any(p_paths)) f
  -- The mark of an earlier record of this same upload without a checksum.
  left join lateral (select a.detail->>'upload' as mark from public.rose_image_audit a where f.p->>'md5' is not null and a.event='private_file' and a.detail->>'md5' is null and a.detail->>'size'=f.p->>'size' and a.detail->>'upload'=md5(f.id::text||':'||f.version) limit 1) u on true
  where f.p is not null and not exists(select 1 from public.rose_image_audit a where a.event='private_file' and a.detail->>'size'=f.p->>'size'
   and case when f.p->>'md5' is null then a.detail->>'md5' is null and a.detail->>'upload' is not distinct from f.p->>'upload' else a.detail->>'md5'=f.p->>'md5' and (u.mark is null or a.detail->>'upload'=u.mark) end) $$;
-- On the library's tables, when a photo's file or status changes and when a reference is made. An error here must never
-- stop the library.
create or replace function public.rose_image_private_note() returns trigger language plpgsql security definer set search_path=pg_catalog,pg_temp set lock_timeout='200ms' as $$ begin
 if tg_table_name='rose_private_image_references' then perform public.rose_image_remember_private('rose-executive-assets',array[new.file_path]);
 else perform public.rose_image_remember_private('rose-private-originals',array[old.object_path,new.object_path]); end if;
 return null;
exception when others then return null; end $$;
-- Is this file a saved likeness itself, an exact copy of a private photo, or of a picture the worker made? Files whose checksum Storage
-- does not give as a plain MD5 are compared by size alone, so that doubt means refusal.
create or replace function public.rose_image_private_copy(p_path text,p_etag text,p_size text) returns boolean language sql stable security invoker set search_path=pg_catalog,pg_temp as $$
 select exists(select 1 from public.rose_exec_assets a where a.kind='likeness' and a.object_path=p_path)
  or exists(select 1 from storage.objects o where o.bucket_id='rose-executive-assets' and o.name<>p_path and (o.name like 'references/%' or exists(select 1 from public.rose_exec_assets a where a.kind='likeness' and a.object_path=o.name))
   and coalesce(o.metadata->>'size',p_size)=p_size and (btrim(o.metadata->>'eTag','"')=p_etag or coalesce(btrim(o.metadata->>'eTag','"'),'') !~ '^[0-9a-f]{32}$'))
  or exists(select 1 from public.rose_image_references r where r.role='likeness' and r.etag=p_etag and r.size::text=p_size)
  or public.rose_image_private_file(p_etag,p_size)='yes' $$;
create or replace function public.rose_image_worker_copy(p_etag text,p_size text) returns boolean language sql stable security invoker set search_path=pg_catalog,pg_temp as $$
 select exists(select 1 from public.rose_image_jobs j where j.result_md5=p_etag and j.result_size::text=p_size) or exists(select 1 from public.rose_image_audit a where a.event='file_left' and a.detail->>'md5'=p_etag and a.detail->>'size'=p_size) $$;
-- The checksum that the library records for this likeness, or nothing when it may not be sent. Any error means nothing.
create or replace function public.rose_image_person_sha(p_asset uuid,p_path text) returns text language plpgsql stable security invoker set search_path=pg_catalog,pg_temp set lock_timeout='200ms' as $$ begin
 return (select i.sha256 from public.rose_private_image_references l join public.rose_private_images i on i.id=l.image_id join public.rose_exec_assets a on a.id=l.asset_id
  where l.asset_id=p_asset and l.kind='likeness' and l.removed_at is null and not l.converted and l.file_path=p_path and a.kind='likeness' and a.disabled_at is null and a.object_path=p_path
   and i.subject='amanda_alone' and i.status in ('pending','accepted'));
exception when others then return null; end $$;
create or replace function public.rose_image_authorize_reference(p_role text,p_product uuid,p_path text,p_asset uuid,p_confirmations jsonb,p_note text) returns uuid
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare me uuid:=public.rose_image_admin(); need text[]; k text; confirmed jsonb:='{}'; path text:=p_path; o storage.objects; p public.shopping_offers; r uuid; doubt text; begin
 if p_role='product' then need:=array['rights','exact_product','no_person','provider_transfer'];
  if p_asset is not null or coalesce(p_path,'') !~ '^generation-references/[0-9a-f-]{36}[.](png|jpeg)$' then raise exception 'Upload the product picture to generation-references first'; end if;
  select * into p from public.shopping_offers where id=p_product and category<>'codes'; if not found then raise exception 'Unknown product'; end if;
 elsif p_role='likeness' then need:=array['rights','likeness_consent','ai_use','provider_transfer'];
  select object_path into path from public.rose_exec_assets where id=p_asset and kind='likeness' and disabled_at is null; if not found or p_product is not null or p_path is not null then raise exception 'Choose a saved likeness reference'; end if;
  if public.rose_image_person_sha(p_asset,path) is null then raise exception 'Only a reference in the Private Image Library, of a photo marked "Amanda alone", can be permitted. A converted copy cannot'; end if;
 else raise exception 'Choose a product or likeness reference'; end if;
 foreach k in array need loop
  if (p_confirmations->k) is distinct from 'true'::jsonb then raise exception 'Confirm before authorizing: %',k; end if;
  confirmed:=confirmed||jsonb_build_object(k,true);
 end loop;
 if not public.rose_exec_evidence_ok(p_note) or length(p_note)>1500 then raise exception 'Document the rights and consent for this reference'; end if;
 select x.* into o from storage.objects x join storage.buckets b on b.id=x.bucket_id and b.public is false where x.bucket_id='rose-executive-assets' and x.name=path;
 if not found then raise exception 'Private upload not found'; end if;
 if coalesce(btrim(o.metadata->>'eTag','"'),'') !~ '^[0-9a-f]{32}$' or coalesce(o.metadata->>'size','') !~ '^[1-9][0-9]{0,7}$' or coalesce(o.metadata->>'mimetype','') not in ('image/png','image/jpeg') then raise exception 'The reference must be a finished PNG or JPEG upload'; end if;
 if p_role='product' and public.rose_image_private_copy(path,btrim(o.metadata->>'eTag','"'),o.metadata->>'size') then raise exception 'This file is a private photo, not a product picture'; end if;
 if p_role='product' then doubt:=public.rose_image_private_file(btrim(o.metadata->>'eTag','"'),o.metadata->>'size');
  if doubt<>'no' then raise exception 'This picture cannot be compared with the private photos now. %',case doubt when 'bucket' then 'Their bucket rose-private-originals is missing'
   when 'file' then 'A private file has no usable checksum. Finish, repair or delete that upload, then try again' else 'A private file of exactly this size was once stored without a usable checksum. If that same file has been repaired, run image_generation_queue.sql again. Otherwise save the product picture again, so that its size changes, and use the new file' end; end if; end if;
 if p_role='product' and public.rose_image_worker_copy(btrim(o.metadata->>'eTag','"'),o.metadata->>'size') then raise exception 'This picture was made with AI and does not show the exact product'; end if;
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
  and (p_ref.role='likeness' and exists(select 1 from public.rose_exec_assets a where a.id=p_ref.asset_id and a.disabled_at is null and a.object_path=p_ref.object_path) and public.rose_image_person_sha(p_ref.asset_id,p_ref.object_path) is not null or p_ref.role='product' and exists(select 1 from public.shopping_offers p where p.id=p_ref.product_id and p.name=p_ref.product_name and p.url=p_ref.product_url) and not public.rose_image_private_copy(p_ref.object_path,p_ref.etag,p_ref.size::text)),false) $$;

-- What may be made for a campaign right now, or the reasons why nothing may.
create or replace function public.rose_image_plan(p_campaign uuid,p_engine text default null) returns jsonb language plpgsql stable security invoker set search_path=pg_catalog,pg_temp as $$
declare c public.rose_exec_campaigns; p public.shopping_offers; e public.rose_image_engines; product public.rose_image_references; person public.rose_image_references;
 why text[]:='{}'; maker text; host text; ai boolean; people boolean; brands integer; shops integer; txt text; begin
 select * into c from public.rose_exec_campaigns where id=p_campaign; if not found or c.status='archived' then return jsonb_build_object('allowed',false,'reasons',jsonb_build_array('campaign')); end if;
 select * into p from public.shopping_offers where id=c.product_id;
 if not public.rose_exec_offer_available(to_jsonb(p)) or not coalesce(public.rose_exec_try_same_product(c.product,p),false) then why:=why||'product_changed'::text; end if;
 if not exists(select 1 from public.rose_exec_tasks t where t.campaign_id=c.id and t.kind='creative' and t.status='done') then why:=why||'brief'::text; end if;
 if not exists(select 1 from public.rose_exec_tasks t join public.rose_exec_agents a on a.id=t.agent_id and a.active and a.capability='image' where t.campaign_id=c.id and t.kind='image') then why:=why||'image_agent'::text; end if;
 select * into e from public.rose_image_engines where enabled and (id=p_engine or (p_engine is null and kind<>'test')) order by automatic desc,id limit 1; if not found then why:=why||'engine'::text; end if;
 maker:=public.rose_image_maker(c.product_id,c.product->'catalog'); host:=public.rose_image_host_key(c.product->>'url');
 select coalesce(bool_and(r.ai_images),false),coalesce(bool_and(r.people),false),count(*) filter(where r.kind='brand'),count(*) filter(where r.kind='retailer') into ai,people,brands,shops
  from public.rose_image_brand_rules r where (r.kind='brand' and r.key=maker) or (r.kind='retailer' and public.rose_image_host_matches(host,r.key)
   -- A yes saved before an ending or service was on these lists no longer counts. A no still does.
   and not (r.ai_images and (public.rose_image_shared_suffix(r.key) or public.rose_image_link_service(r.key))));
 if brands=0 then why:=why||'brand_rule_missing'::text; end if;
 if public.rose_image_forwards(c.product->>'url') then why:=why||'real_retailer_unknown'::text; elsif shops=0 then why:=why||'retailer_rule_missing'::text; end if;
 if brands+shops>0 and not ai then why:=why||'brand_forbids_ai'::text; end if;
 select * into product from public.rose_image_references r where r.role='product' and r.product_id=c.product_id and r.withdrawn_at is null;
 if not public.rose_image_reference_ok(product) then why:=why||'product_reference'::text; end if;
 select * into person from public.rose_image_references r where r.role='likeness' and r.withdrawn_at is null;
 people:=people and brands>0 and shops>0 and public.rose_image_reference_ok(person)
  and (e.kind is distinct from 'cloudflare' or coalesce((select l.likeness_transfer from public.rose_image_limits l where l.provider='cloudflare'),false));
 if coalesce(e.max_references,0)<(case when people then 2 else 1 end) then why:=why||'engine_references'::text; end if;
 -- Without the artwork update a draft could not be saved, so no call may be made.
 if to_regprocedure('public.rose_exec_correct_artwork(uuid,jsonb,jsonb,boolean)') is null then why:=why||'artwork_update_missing'::text; end if;
 -- Words from the shop must not bring a person into the picture. A text that mentions Amanda, or a name that describes a
 -- person wearing the product, stops the request; a description that mentions any person is left out.
 txt:=public.rose_exec_plain_text(c.product->>'description');
 if (coalesce(c.product->>'name','')||' '||coalesce(txt,'')) ~* '\yamanda' then why:=why||'text_names_amanda'::text; end if;
 if c.product->>'name' ~* '\y(wearing|worn|selfies?|influencers?|celebrit(y|ies))\y' then why:=why||'name_describes_person'::text; end if;
 if cardinality(why)>0 then return jsonb_build_object('allowed',false,'reasons',to_jsonb(why)); end if;
 -- Retailer text is data: shortened, without links, and placed before the rules so that the rules come last.
 if txt ~* '\y(she|he|her|his|model(s|ed)?|person|people|wom[ae]n|m[ae]n|lad(y|ies)|girls?|boys?|bab(y|ies)|child(ren)?|kids?|wear(s|ing)?|worn|faces?|hands?|body|bodies|skin|selfies?|celebrit(y|ies)|influencers?|portraits?|brides?|mom|mum|mothers?|fathers?|daughters?|couples?|teens?|teenagers?|guys?|mannequins?)\y' then txt:=''; end if;
 txt:=left(regexp_replace(txt,'(https?://|www[.])[^ ]*','','gi'),300);
 return jsonb_build_object('allowed',true,'subject',case when people then 'authorized_likeness' else 'no_person' end,'engine',e.id,'likeness',case when people then person.asset_id end,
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
-- A file already stored by an attempt that did not finish is recorded: it stays private and is not removed here.
create or replace function public.rose_image_release(p_job public.rose_image_jobs,p_status text,p_code text,p_next timestamptz,p_attempts integer) returns void
language sql security invoker set search_path=pg_catalog,pg_temp as $$
 insert into public.rose_image_audit(job_id,event,actor,attempt,detail) select p_job.id,'file_left',(select auth.uid()),p_job.attempts,jsonb_build_object('path',o.name,'md5',btrim(o.metadata->>'eTag','"'),'size',o.metadata->>'size')
  from storage.objects o where o.bucket_id='rose-executive-assets' and o.name=p_job.result_path;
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
  values(p_key,p_hash,c.id,t,c.product,encode(sha256(convert_to(c.product::text,'UTF8')),'hex'),(w->>'likeness')::uuid,array(select x::uuid from jsonb_array_elements_text(w->'references') with ordinality v(x,n) order by n),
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

-- Stored files that no campaign and no authorized reference uses, for an administrator to look at and remove by
-- hand in Storage. Nothing here deletes a file.
create or replace function public.rose_image_leftovers() returns table(path text,size text,stored_at timestamptz,job_id uuid,reason text)
language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$ begin
 perform public.rose_image_admin();
 return query select o.name::text,o.metadata->>'size',o.created_at,a.job_id,case when o.name like 'generation-tests/%' then 'test pattern' when o.name like 'generation-references/%' then 'product picture not in use' else 'unfinished or refused image' end
  from storage.objects o left join lateral (select x.job_id from public.rose_image_audit x where x.event='claimed' and x.detail->>'path'=o.name limit 1) a on true
  where o.bucket_id='rose-executive-assets' and (a.job_id is not null or o.name like 'generation-tests/%' or o.name like 'generation-references/%')
   and not exists(select 1 from public.rose_exec_assets s where s.object_path=o.name) and not exists(select 1 from public.rose_image_jobs j where j.status='running' and j.result_path=o.name)
   and not exists(select 1 from public.rose_image_references r where r.object_path=o.name and r.withdrawn_at is null) order by o.created_at,o.name; end $$;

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
  -- Test output lives outside every folder that artwork can be registered from. The digit 8 marks a worker's path (a
  -- version 8 UUID; browsers make version 4), so that it can be recognized even when the queue cannot be read.
  result_path=case when engine->>'kind'='test' then 'generation-tests/' else 'campaigns/' end||campaign_id||'/'||overlay(gen_random_uuid()::text placing '8' from 15)||'.png' where id=j.id returning * into j;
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
-- Also asked right before drawing starts. Pausing stops a held request at once, without using an attempt, unless its
-- call was already made: that picture is still saved as a draft.
create or replace function public.rose_image_heartbeat(p_job uuid,p_token text,p_lease_seconds integer default 120) returns text language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare j public.rose_image_jobs:=public.rose_image_held(p_job,p_token); begin
 if p_lease_seconds is null or p_lease_seconds not between 30 and 600 then raise exception 'Choose a lease from 30 to 600 seconds'; end if;
 if j.status<>'running' then return j.status; end if;
 if j.neurons_reserved is null and (select paused from public.rose_exec_settings where id) then return public.rose_image_defer(j,'paused',clock_timestamp()); end if;
 if not public.rose_image_current(j) then perform public.rose_image_mark_stale(j); return 'stale'; end if;
 update public.rose_image_jobs set lease_expires_at=least(deadline_at,clock_timestamp()+make_interval(secs=>p_lease_seconds)) where id=j.id; return 'running'; end $$;
-- Which references of this request may not be sent, by the checksums of the bytes about to be sent. A photo that is being
-- marked, removed or deleted at this moment is waited for, briefly. An unreadable library is an error: no call then.
create or replace function public.rose_image_unsendable(p_job public.rose_image_jobs,p_sha256 text[]) returns uuid[] language plpgsql volatile security invoker set search_path=pg_catalog,pg_temp set lock_timeout='200ms' as $$
declare r record; private text; bad uuid[]:='{}'; library boolean:=to_regclass('public.rose_private_images') is not null; begin
 if cardinality(p_sha256) is distinct from cardinality(p_job.reference_ids) or exists(select 1 from unnest(p_sha256) x where (x ~ '^[0-9a-f]{64}$') is not true) then raise exception 'State the checksum of every picture that is about to be sent'; end if;
 for r in select v.id,x.role,x.asset_id,x.etag,x.size::text as size,p_sha256[v.n] as sha from unnest(p_job.reference_ids) with ordinality v(id,n) left join public.rose_image_references x on x.id=v.id order by v.n loop
  if r.role='likeness' then
   if library then perform 1 from public.rose_private_image_references l join public.rose_private_images i on i.id=l.image_id
     where l.asset_id=r.asset_id and l.removed_at is null and not l.converted and i.sha256=r.sha and i.subject='amanda_alone' and i.status in ('pending','accepted') for share of l,i; end if;
   if not library or not found then bad:=bad||r.id; end if;
  elsif r.role is distinct from 'product' then bad:=bad||r.id;
  else
   private:=public.rose_image_private_file(r.etag,r.size);
   if private not in ('yes','no') then raise exception 'A picture cannot be compared with the private photos now'; end if;
   if private='yes' then bad:=bad||r.id;
   elsif not library then null;
   elsif exists(select 1 from public.rose_private_images i where i.sha256=r.sha) or exists(select 1 from public.rose_private_image_deletions d where d.sha256=r.sha) then bad:=bad||r.id; end if;
  end if;
 end loop;
 return bad; end $$;
drop function if exists public.rose_image_spend(uuid,text);
-- Called immediately before each provider call, with the SHA-256 of each picture about to be sent, in the order of the
-- request. The price is computed here, not by the worker, and counted for good. One call per attempt: a repeated question is refused, so a lost answer costs an attempt, never money.
create or replace function public.rose_image_spend(p_job uuid,p_token text,p_sha256 text[]) returns text language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare j public.rose_image_jobs:=public.rose_image_held(p_job,p_token); l public.rose_image_limits; e public.rose_image_engines; cost numeric; used numeric; today date; bad uuid[]; begin
 if j.status<>'running' then return j.status; end if;
 if j.neurons_reserved is not null then return 'already_spent'; end if;
 if (select paused from public.rose_exec_settings where id) then return public.rose_image_defer(j,'paused',clock_timestamp()); end if;
 if not public.rose_image_current(j) then perform public.rose_image_mark_stale(j); return 'stale'; end if;
 bad:=public.rose_image_unsendable(j,p_sha256);
 if cardinality(bad)>0 then
  update public.rose_image_references set withdrawn_at=clock_timestamp() where id=any(bad) and withdrawn_at is null;
  perform public.rose_image_log(j,'reference_refused',jsonb_build_object('references',bad)); perform public.rose_image_mark_stale(j); return 'stale'; end if;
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
declare j public.rose_image_jobs; o storage.objects; asset uuid; cid uuid; clean jsonb:='{}'; k text; begin
 perform public.rose_image_worker();
 -- Campaign, product, then job. Neither can change between these checks and the saved draft.
 select campaign_id into cid from public.rose_image_jobs where id=p_job; perform 1 from public.rose_exec_campaigns where id=cid for update;
 perform 1 from public.shopping_offers where id=(select product_id from public.rose_exec_campaigns where id=cid) for share;
 j:=public.rose_image_held(p_job,p_token);
 if j.status='succeeded' then
  if j.result->>'sha256' is distinct from p_result->>'sha256' then raise exception 'This request already has a different result'; end if;
  return jsonb_build_object('status','succeeded','asset_id',j.asset_id,'repeated',true);
 end if;
 if not public.rose_image_current(j) then perform public.rose_image_mark_stale(j); return jsonb_build_object('status','stale','asset_id',null,'repeated',false); end if;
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
  -- "people" stays empty: the request does not prove the result. No likeness reference is linked either, also when one
  -- was sent: artwork without both answers cannot be attached. rose_image_asset_guard keeps it so until a person answers.
  insert into public.rose_exec_assets(object_path,kind,campaign_id,source_revision,reference_id,source_note,created_by,image_type)
   values(j.result_path,'campaign_image',j.campaign_id,(j.product->>'source_updated_at')::timestamptz,null,
    'AI-generated image from the image worker. Not reviewed by a person. '||case j.subject when 'no_person' then 'Requested without any person. Whether one is shown was not checked.' else 'Requested with the authorized likeness. Who is shown was not checked.' end
    ||' Engine: '||j.engine_id||'. Model: '||(j.engine->>'model')||'. Licence: '||(j.engine->>'licence')||'. Seed: '||j.seed||'. SHA-256: '||(p_result->>'sha256')||'. Request: '||j.id||'.',j.lease_worker,'ai') returning id into asset;
  -- Only the wording of an open task changes. Its status, artwork a person attached, and every approval stay as they are.
  update public.rose_exec_tasks set reason='An AI draft is waiting. Look at the picture and say who is shown, then attach it or import other artwork',updated_at=clock_timestamp()
   where campaign_id=j.campaign_id and kind='image' and status in ('queued','blocked');
  insert into public.rose_exec_events(campaign_id,event,detail) values(j.campaign_id,'ai_image_draft_saved','AI-generated draft '||asset||' saved privately. Not looked at, attached, reviewed or published.');
 end if;
 update public.rose_image_jobs set status='succeeded',result=clean,result_md5=p_result->>'md5',result_size=(p_result->>'size')::bigint,asset_id=asset,error_code=null,finished_at=clock_timestamp() where id=j.id;
 perform public.rose_image_log(j,case when asset is null then 'test_completed' else 'draft_saved' end,clean||jsonb_build_object('path',j.result_path,'asset',asset));
 return jsonb_build_object('status','succeeded','asset_id',asset,'repeated',false);
end $$;

-- Every five minutes, run by pg_cron as the owner (image_generation_schedule.sql). The database decides here whether
-- there is anything to do; only then is the worker woken. The message holds no job, product or picture, and all that
-- its key allows is to ask the worker to look for work.
create or replace function public.rose_image_wake() returns text language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
declare address text; key text; begin
 if (select paused from public.rose_exec_settings where id) then return 'paused'; end if;
 if not exists(select 1 from public.rose_image_engines where enabled and kind='cloudflare') then return 'engine_off'; end if;
 if not exists(select 1 from public.rose_image_workers where active) then return 'no_worker'; end if;
 perform public.rose_image_recover();
 if exists(select 1 from public.rose_image_limits where provider='cloudflare' and stopped_until>clock_timestamp()) then return 'stopped'; end if;
 perform public.rose_image_assign();
 if exists(select 1 from public.rose_image_jobs where status='running') then return 'busy'; end if;
 if not exists(select 1 from public.rose_image_jobs j join public.rose_image_engines e on e.id=j.engine_id and e.enabled and e.kind='cloudflare' where j.status='queued' and j.next_attempt_at<=clock_timestamp()) then return 'idle'; end if;
 select decrypted_secret into address from vault.decrypted_secrets where name='rose_image_worker_url';
 select decrypted_secret into key from vault.decrypted_secrets where name='rose_image_worker_key';
 if coalesce(address,'') !~ '^https://[a-z0-9]{20}[.]supabase[.]co/functions/v1/rose-image-worker$' or coalesce(key,'') !~ '^[A-Za-z0-9_-]{43,100}$' then
  raise exception 'The worker address or key in Vault is missing or malformed'; end if;
 perform net.http_post(url:=address,body:='{}'::jsonb,headers:=jsonb_build_object('content-type','application/json','x-rose-worker-key',key),timeout_milliseconds:=10000);
 return 'called'; end $$;

-- Storage rule: a worker may add one file at its job's path, and read only that file and that job's references.
-- These rules stand beside the release's own. A missing, locked or unreadable queue must therefore not raise an error
-- here: it answers "no", which can only take the worker's access away. The short lock limit ends with the function.
-- Administrators never reach the function; the release's rules decide about them.
create or replace function public.rose_image_object_allowed(p_name text,p_write boolean) returns boolean language plpgsql stable security definer set search_path=pg_catalog,pg_temp set lock_timeout='200ms' as $$
begin
 return coalesce((select exists(select 1 from public.rose_image_jobs j join public.rose_image_workers w on w.user_id=j.lease_worker and w.active
  where j.lease_worker=(select auth.uid()) and j.status='running' and least(j.lease_expires_at,j.deadline_at)>clock_timestamp() and not exists(select 1 from public.shop_admins a where a.user_id=j.lease_worker)
   and (j.result_path=p_name or (not p_write and exists(select 1 from public.rose_image_references r where r.id=any(j.reference_ids) and r.withdrawn_at is null and r.object_path=p_name))))),false);
exception when others then return false; end $$;
drop policy if exists rose_image_worker_insert on storage.objects;
create policy rose_image_worker_insert on storage.objects for insert to authenticated with check(bucket_id='rose-executive-assets'
 and case when exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid())) then false else public.rose_image_object_allowed(name,true) end);
drop policy if exists rose_image_worker_read on storage.objects;
create policy rose_image_worker_read on storage.objects for select to authenticated using(bucket_id='rose-executive-assets'
 and case when exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid())) then false else public.rose_image_object_allowed(name,false) end);

-- What the queue knows about a file: its path was given to a worker; a worker made it (or it is an exact copy); it is
-- test output; the caller holds its request now; and it was made with the authorized likeness.
-- Apart from the trigger below, so that its lock limit stays here.
create or replace function public.rose_image_file_facts(p_path text,p_etag text,p_size text,out issued boolean,out made boolean,out test boolean,out held boolean,out person boolean) language plpgsql stable security invoker set search_path=pg_catalog,pg_temp set lock_timeout='200ms' as $$ begin
 issued:=exists(select 1 from public.rose_image_audit a where a.event='claimed' and a.detail->>'path'=p_path);
 made:=coalesce(public.rose_image_worker_copy(p_etag,p_size),false);
 test:=exists(select 1 from public.rose_image_jobs j where j.engine->>'kind'='test' and j.result_md5=p_etag and j.result_size::text=p_size);
 held:=exists(select 1 from public.rose_image_jobs j where j.result_path=p_path and j.status='running' and j.lease_worker=(select auth.uid()));
 person:=exists(select 1 from public.rose_image_jobs j where j.subject='authorized_likeness' and j.asset_id is not null and j.result_md5=p_etag and j.result_size::text=p_size); end $$;
-- Refuses test output as artwork, including a copy imported by hand; refuses a file a worker was given a path for
-- unless it arrives through rose_image_complete; keeps every worker image, or exact copy of one, typed 'ai'; and
-- refuses one as a likeness, with a likeness reference in place of the answer who is shown, or as showing Amanda when it was made without her likeness. A copy that was
-- edited, resized or saved again is a different file: only the reviewer can catch that.
-- When the queue cannot be read, a person's own photos and artwork are saved as if there were no queue. A row that
-- says it comes from the worker, by its path or its note, is still held to 'ai' and cannot be added. An exact copy
-- saved by hand under a new name goes unnoticed at that moment. Once the queue can be read again,
-- image_generation_status.sql reports such a copy when it is not typed 'ai' or nobody has said who is shown, or
-- when it is recorded as showing Amanda although it was made without her likeness; and rose_image_step_guard refuses it.
create or replace function public.rose_image_asset_guard() returns trigger language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare etag text; bytes text; f record; moved boolean:=true; unread boolean:=false;
 marked boolean:=new.object_path ~ '^campaigns/[^/]+/[0-9a-f]{8}-[0-9a-f]{4}-8'; claims boolean:=marked or new.source_note like 'AI-generated image from the image worker.%'; begin
 if tg_op='UPDATE' then
  moved:=new.object_path is distinct from old.object_path;
  if not moved and new.kind is not distinct from old.kind and new.image_type is not distinct from old.image_type and new.people is not distinct from old.people and new.reference_id is not distinct from old.reference_id then return new; end if;
 end if;
 select btrim(o.metadata->>'eTag','"'),o.metadata->>'size' into etag,bytes from storage.objects o where o.bucket_id='rose-executive-assets' and o.name=new.object_path;
 begin select * into strict f from public.rose_image_file_facts(new.object_path,etag,bytes);
 exception when others then unread:=true; select claims as issued,claims as made,false as test,false as held,false as person into f; end;
 if new.object_path like 'generation-tests/%' or f.test then raise exception 'Test pattern images cannot be used as artwork'; end if;
 if new.kind<>'campaign_image' and (marked or f.issued or f.made) then raise exception 'This image was made with AI and cannot be a reference photo'; end if;
 if (marked or f.issued) and moved and not f.held then
  if unread then raise exception 'The image queue cannot be read now, so this worker image was not saved. Try again later'; end if;
  raise exception 'This file belongs to an unfinished image request'; end if;
 if new.kind='campaign_image' and (((marked or f.issued) and new.image_type is distinct from 'ai') or (f.made and new.image_type in ('photo','layout'))) then raise exception 'This image was made with AI; its type cannot be changed'; end if;
 if new.people='amanda' and (marked or f.issued or f.made) and not f.person then
  if unread then raise exception 'The image queue cannot be read now, so this answer was not saved. Try again later'; end if;
  raise exception 'This image was made with AI without any likeness of Amanda. If it shows a person, it cannot be used'; end if;
 -- Older artwork may use a likeness reference in place of the answer who is shown. For these pictures only the answer
 -- counts. Without both, every step of the release refuses them: attaching, approving, preparing and publishing.
 if new.kind='campaign_image' and new.people is null and new.reference_id is not null and (marked or f.issued or f.made) then
  raise exception 'This image was made with AI by the image worker. Look at the picture and say who is shown'; end if;
 return new; end $$;
drop trigger if exists rose_image_asset_source on public.rose_exec_assets;
create trigger rose_image_asset_source before insert or update on public.rose_exec_assets for each row execute function public.rose_image_asset_guard();
-- The same rule once more where artwork is attached, approved, prepared and published. It matters for one case only: an
-- exact copy that was saved by hand while the queue could not be read, or before it was applied again, with another
-- type than 'ai', without an answer, or as showing Amanda although it was made without her likeness. Correcting the record is the way out, and taking down is never refused. If the
-- queue cannot be read now either, the step goes on as if there were no queue.
create or replace function public.rose_image_step_guard() returns trigger language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare x public.rose_exec_assets; etag text; bytes text; f record; typed boolean; begin
 if tg_table_name='rose_exec_tasks' then select a.* into x from public.rose_exec_assets a where a.id::text=to_jsonb(new)->'output'->>'asset_id';
 else select a.* into x from public.rose_exec_tasks t join public.rose_exec_assets a on a.id::text=t.output->>'asset_id' where t.campaign_id=new.campaign_id and t.kind='image'; end if;
 typed:=x.image_type is not distinct from 'ai';
 if x.id is null or (typed and x.people='none') then return new; end if;
 select btrim(o.metadata->>'eTag','"'),o.metadata->>'size' into etag,bytes from storage.objects o where o.bucket_id='rose-executive-assets' and o.name=x.object_path;
 begin select * into strict f from public.rose_image_file_facts(x.object_path,etag,bytes); exception when others then return new; end;
 if not (f.issued or f.made) then return new; end if;
 if not typed or x.people is null then raise exception 'This image was made with AI by the image worker. %',case when typed then 'Look at the picture and say who is shown'
  when x.people is null then 'Correct its type to AI and say who is shown' else 'Correct its type to AI' end; end if;
 if x.people='amanda' and not f.person then raise exception 'This image was made with AI without any likeness of Amanda. Correct who is shown. If it shows a person, it cannot be used'; end if;
 return new; end $$;
drop trigger if exists rose_image_step on public.rose_exec_tasks;
create trigger rose_image_step before insert or update on public.rose_exec_tasks for each row when (new.kind='image' and new.status='done') execute function public.rose_image_step_guard();
drop trigger if exists rose_image_step on public.rose_exec_reviews;
create trigger rose_image_step before insert on public.rose_exec_reviews for each row when (new.decision='approved') execute function public.rose_image_step_guard();
drop trigger if exists rose_image_step on public.rose_exec_releases;
create trigger rose_image_step before insert or update on public.rose_exec_releases for each row when (new.state<>'down') execute function public.rose_image_step_guard();

-- The library may be missing, or come later: then run this file again.
drop trigger if exists rose_image_private_note on public.rose_private_images;
drop trigger if exists rose_image_private_note on public.rose_private_image_references;
do $$ begin
 if to_regclass('public.rose_private_images') is not null then create trigger rose_image_private_note after update on public.rose_private_images for each row when (old.status is distinct from new.status or old.object_path is distinct from new.object_path) execute function public.rose_image_private_note(); end if;
 if to_regclass('public.rose_private_image_references') is not null then create trigger rose_image_private_note after insert on public.rose_private_image_references for each row execute function public.rose_image_private_note();
  perform public.rose_image_remember_private('rose-executive-assets',(select array_agg(r.file_path) from public.rose_private_image_references r)); end if;
 perform public.rose_image_remember_private('rose-private-originals',(select array_agg(o.name) from storage.objects o where o.bucket_id='rose-private-originals'));
end $$;

do $$ declare f regprocedure; begin
 for f in select p.oid::regprocedure from pg_proc p where p.pronamespace='public'::regnamespace and p.proname like 'rose\_image\_%' loop
  execute format('revoke all on function %s from public,anon,authenticated,service_role',f); end loop;
end $$;
grant execute on function public.rose_image_set_brand_rule(text,text,boolean,boolean,text,boolean),public.rose_image_leftovers(),public.rose_image_authorize_reference(text,uuid,text,uuid,jsonb,text),public.rose_image_withdraw_reference(uuid),public.rose_image_outlook(uuid),
 public.rose_image_request(text,uuid,bigint,text),public.rose_image_cancel(uuid),
 public.rose_image_claim(text[],integer),public.rose_image_heartbeat(uuid,text,integer),public.rose_image_spend(uuid,text,text[]),public.rose_image_fail(uuid,text,text),public.rose_image_complete(uuid,text,jsonb),
 public.rose_image_object_allowed(text,boolean) to authenticated;
commit;
