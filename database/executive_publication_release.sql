-- Website publication of approved Executive campaigns.
-- Apply after executive_publication_gate.sql. Reverse with executive_publication_release_rollback.sql.
-- Reapplying the gate file replaces two functions changed here (rose_exec_guard_task and
-- rose_exec_publication_status), so apply this file again straight after it. Until then publishing fails
-- closed. Roll this file back BEFORE rolling back the gate.
--
-- WHAT BECOMES PUBLIC: one copy of the approved campaign artwork, in its own public bucket under an
-- unguessable name, and the reviewed ShopMy link. The private bucket is only read here, never changed.
-- Anonymous visitors get exactly three values (file name, link and image type) from one function,
-- rose_public_campaign(product), and only while every check passes at that moment.
--
-- WHO CAN PUBLISH: only an administrator signed in through the website API. The worker, service_role and
-- the management connection (SQL editor included, even when it impersonates a user) are refused, because
-- their database session is not the API's own login role, "authenticator". A database owner could still
-- remove these guards deliberately; nothing here can prevent that.
-- EMERGENCY STOP from the management connection: update public.rose_exec_releases set state='down' where state='live';
--
-- PROOF THAT THE PUBLIC FILE IS THE REVIEWED FILE: Storage records a size and an MD5-based eTag for every
-- object. Both must be equal for the public and private objects, and the private object is part of the
-- approved fingerprint. The browser inspects the bytes for metadata before upload; the database cannot read
-- file contents, so that inspection is NOT enforced here.
--
-- LOCK ORDER: campaign, release, product, storage objects. "preparing" and "live" can only move to "down",
-- and "down" is final. Only files of "down" releases may be deleted, so deletion never races publishing.
-- A release belongs to one review: approving the same evidence again still needs a new Publish.
begin;
set local lock_timeout='3s';
do $$ begin
 if to_regprocedure('public.rose_exec_publication_state(uuid)') is null then raise exception 'Apply executive_publication_gate.sql first'; end if;
end $$;

create table if not exists public.rose_exec_releases(
 id uuid primary key default gen_random_uuid(),
 campaign_id uuid not null references public.rose_exec_campaigns(id),
 product_id uuid not null,
 review_id bigint not null references public.rose_exec_reviews(id),
 fingerprint text not null check(fingerprint ~ '^[0-9a-f]{64}$'),
 source_path text not null,
 public_path text not null unique check(public_path ~ '^[0-9a-f]{64}[.](png|jpeg|webp)$'),
 size bigint not null check(size>0),
 etag text not null check(etag ~ '^"?[0-9a-f]{32}(-[0-9]+)?"?$'),
 mimetype text not null check(mimetype in ('image/png','image/jpeg','image/webp')),
 shop_url text not null check(shop_url ~* '^https://([a-z0-9-]+[.])?shopmy[.]us/[^[:space:]]+$'),
 retailer_url text not null,
 state text not null default 'preparing' check(state in ('preparing','live','down')),
 public_object uuid,
 prepared_by uuid not null, prepared_at timestamptz not null default clock_timestamp(),
 published_by uuid, published_at timestamptz,
 ended_by uuid, ended_at timestamptz, end_reason text,
 check(state<>'live' or (public_object is not null and published_by is not null and published_at is not null))
);
create unique index if not exists rose_exec_releases_live_product_idx on public.rose_exec_releases(product_id) where state='live';
create unique index if not exists rose_exec_releases_live_idx on public.rose_exec_releases(campaign_id) where state='live';
create unique index if not exists rose_exec_releases_preparing_idx on public.rose_exec_releases(campaign_id) where state='preparing';
create index if not exists rose_exec_releases_campaign_idx on public.rose_exec_releases(campaign_id,prepared_at desc);
alter table public.rose_exec_releases enable row level security;
revoke all on public.rose_exec_releases from public,anon,authenticated,service_role;
grant select on public.rose_exec_releases to authenticated,service_role;
drop policy if exists rose_exec_release_admin_read on public.rose_exec_releases;
create policy rose_exec_release_admin_read on public.rose_exec_releases for select to authenticated
 using(exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid())));

-- An existing bucket is accepted only if it is recognisably this one. Reopening a bucket the rollback closed
-- would make its leftover files public again, so those must be removed first.
do $$ declare b storage.buckets; begin
 select * into b from storage.buckets where id='rose-campaign-public';
 if not found then
  insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
   values('rose-campaign-public','rose-campaign-public',true,10485760,array['image/jpeg','image/png','image/webp']);
  return;
 end if;
 if b.file_size_limit is distinct from 10485760 or b.allowed_mime_types is distinct from array['image/jpeg','image/png','image/webp'] then
  raise exception 'Bucket rose-campaign-public exists with other limits; inspect it before applying';
 end if;
 if b.public is not true then
  if exists(select 1 from storage.objects o where o.bucket_id=b.id) then raise exception 'Bucket rose-campaign-public still holds files from before the rollback; remove them in Storage first'; end if;
  update storage.buckets set public=true where id=b.id;
 end if;
end $$;

-- Uploads only to a name reserved by rose_exec_release_prepare. No update policy: nothing can be overwritten.
drop policy if exists rose_campaign_public_read on storage.objects;
create policy rose_campaign_public_read on storage.objects for select to authenticated
 using(bucket_id='rose-campaign-public' and exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid())));
drop policy if exists rose_campaign_public_insert on storage.objects;
create policy rose_campaign_public_insert on storage.objects for insert to authenticated
 with check(bucket_id='rose-campaign-public' and exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid()))
  and exists(select 1 from public.rose_exec_releases r where r.public_path=storage.objects.name and r.state='preparing'));
drop policy if exists rose_campaign_public_delete on storage.objects;
create policy rose_campaign_public_delete on storage.objects for delete to authenticated
 using(bucket_id='rose-campaign-public' and exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid()))
  and not exists(select 1 from public.rose_exec_releases r where r.public_path=storage.objects.name and r.state<>'down'));

-- The signed-in administrator behind this request, or an error. "authenticator" is the login role of the
-- Supabase API; see WHO CAN PUBLISH above.
create or replace function public.rose_exec_release_actor() returns uuid
language plpgsql stable security invoker set search_path=pg_catalog,pg_temp as $$
declare me uuid:=(select auth.uid());
begin
 if session_user<>'authenticator' or current_setting('role',true) is distinct from 'authenticated' or me is null
  or not exists(select 1 from public.shop_admins a where a.user_id=me) then
  raise exception 'Only an administrator signed in on the website can publish or take down a campaign' using errcode='42501';
 end if;
 return me;
end $$;

create or replace function public.rose_exec_release_guard() returns trigger
language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $$
begin
 if tg_op='INSERT' then
  if new.state<>'preparing' then raise exception 'A publication starts as preparing'; end if;
  if new.prepared_by is distinct from public.rose_exec_release_actor() then raise exception 'A publication must name the signed-in administrator'; end if;
  return new;
 end if;
 if (to_jsonb(new)-array['state','public_object','published_by','published_at','ended_by','ended_at','end_reason'])
  is distinct from (to_jsonb(old)-array['state','public_object','published_by','published_at','ended_by','ended_at','end_reason']) then raise exception 'A publication record cannot be changed'; end if;
 if old.state='down' then raise exception 'This publication has ended'; end if;
 if new.state='down' then
  if (new.public_object,new.published_by,new.published_at) is distinct from (old.public_object,old.published_by,old.published_at) then raise exception 'A publication record cannot be changed'; end if;
  new.ended_at:=clock_timestamp(); new.end_reason:=coalesce(new.end_reason,'Stopped from the management connection');
  return new;
 end if;
 if old.state='preparing' and new.state='live' then
  if new.published_by is distinct from public.rose_exec_release_actor() then raise exception 'A publication must name the signed-in administrator'; end if;
  return new;
 end if;
 raise exception 'A publication can only go live once or be taken down';
end $$;
-- The website task never outlasts the publication it describes, whoever ended it.
create or replace function public.rose_exec_release_ended() returns trigger
language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $$
begin
 update public.rose_exec_tasks set status='blocked',output='{}'::jsonb,updated_at=clock_timestamp(),reason='Taken down from the website: '||new.end_reason||'. Social posting is not built.'
  where campaign_id=new.campaign_id and kind='distribution' and status='done';
 insert into public.rose_exec_events(campaign_id,event,detail) values(new.campaign_id,'website_taken_down','Website publication '||new.id||' ended: '||new.end_reason||'.');
 return null;
end $$;
drop trigger if exists rose_exec_release_guard on public.rose_exec_releases;
create trigger rose_exec_release_guard before insert or update on public.rose_exec_releases for each row execute function public.rose_exec_release_guard();
drop trigger if exists rose_exec_release_ended on public.rose_exec_releases;
create trigger rose_exec_release_ended after update on public.rose_exec_releases for each row when (old.state='live' and new.state='down') execute function public.rose_exec_release_ended();

-- The only evidence that can complete the distribution task.
create or replace function public.rose_exec_release_receipt(p_release public.rose_exec_releases) returns jsonb
language sql stable security invoker set search_path=pg_catalog,pg_temp set timezone='UTC' as $$
 select jsonb_build_object('channel','website','release_id',p_release.id,'page','product.html?id='||p_release.product_id,'published_at',p_release.published_at,'note','Website only. No social post was made.');
$$;
create or replace function public.rose_exec_release_reason() returns text
language sql immutable security invoker set search_path=pg_catalog,pg_temp as $$ select 'Published to the website only. Social posting is not built.' $$;
-- Same as in executive_publication_gate.sql except for the distribution rule.
create or replace function public.rose_exec_guard_task() returns trigger language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $$
begin
 -- Always lock the campaign, whatever its label: this closes the gap between editing evidence in one
 -- transaction and marking the campaign ready in another.
 perform 1 from public.rose_exec_campaigns c
  where c.id in (case when tg_op<>'INSERT' then old.campaign_id end,case when tg_op<>'DELETE' then new.campaign_id end) order by c.id for update;
 if tg_op='DELETE' then return old; end if;
 if new.status='done' and new.kind='distribution' and not exists(select 1 from public.rose_exec_releases r where r.campaign_id=new.campaign_id and r.state='live'
  and new.output=public.rose_exec_release_receipt(r) and new.reason=public.rose_exec_release_reason()) then
  raise exception 'Distribution is completed only by the verified website publishing adapter';
 end if;
 if new.status='done' and new.kind='quality' and ((new.output->>'review_id')=public.rose_exec_valid_review(new.campaign_id)::text) is not true then
  raise exception 'Quality requires an approved combined review of the current evidence';
 end if;
 return new;
end $$;

-- The published object is still the one that was compared, in a bucket that is still public.
create or replace function public.rose_exec_release_file_ok(p_release public.rose_exec_releases) returns boolean
language sql stable security invoker set search_path=pg_catalog,pg_temp as $$
 select exists(select 1 from storage.objects o where o.bucket_id='rose-campaign-public' and o.name=p_release.public_path and o.id=p_release.public_object
  and o.metadata->>'eTag'=p_release.etag and o.metadata->>'size'=p_release.size::text and o.metadata->>'mimetype'=p_release.mimetype);
$$;
-- Raises unless this exact evidence may be public right now. Returns the review it rests on. Internal.
create or replace function public.rose_exec_release_check(p_campaign uuid,p_fingerprint text) returns bigint
language plpgsql stable security invoker set search_path=pg_catalog,pg_temp as $$
declare s jsonb:=public.rose_exec_publication_state(p_campaign); v bigint;
begin
 if p_fingerprint is null or s->>'fingerprint' is distinct from p_fingerprint then raise exception 'Campaign changed since it was displayed; refresh and review it again'; end if;
 v:=public.rose_exec_valid_review(p_campaign);
 if (s->'releasable') is distinct from 'true'::jsonb or v is null then
  raise exception 'This campaign cannot be published now (%)',coalesce((select string_agg(replace(x,'_',' '),', ') from jsonb_array_elements_text(s->'release_blockers') x),'not confirmed');
 end if;
 return v;
end $$;

-- Step 1: reserve a public name for the reviewed file. Safe to repeat: a retry gets the same reservation.
create or replace function public.rose_exec_release_prepare(p_campaign uuid,p_fingerprint text) returns jsonb
language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $$
declare me uuid:=public.rose_exec_release_actor(); c public.rose_exec_campaigns; r public.rose_exec_releases; o storage.objects; b jsonb; v bigint; ext text;
begin
 select * into c from public.rose_exec_campaigns where id=p_campaign for update;
 if not found then raise exception 'Unknown campaign'; end if;
 perform 1 from public.shopping_offers where id=c.product_id for share;
 v:=public.rose_exec_release_check(c.id,p_fingerprint);
 b:=public.rose_exec_publication_binding(c.id);
 select * into o from storage.objects where bucket_id='rose-executive-assets' and name=b->'artwork'->>'path';
 ext:=case o.metadata->>'mimetype' when 'image/png' then 'png' when 'image/jpeg' then 'jpeg' when 'image/webp' then 'webp' end;
 if ext is null or coalesce(o.metadata->>'size','') !~ '^[1-9][0-9]{0,8}$' or coalesce(o.metadata->>'eTag','') !~ '^"?[0-9a-f]{32}(-[0-9]+)?"?$' then
  raise exception 'Storage has no usable type, size or checksum for the approved artwork, so a public copy cannot be verified';
 end if;
 select * into r from public.rose_exec_releases x where x.campaign_id=c.id and x.state='live' and x.review_id=v and x.fingerprint=p_fingerprint and public.rose_exec_release_file_ok(x);
 if not found then
  select * into r from public.rose_exec_releases x where x.campaign_id=c.id and x.state='preparing' for update;
  -- A reservation for other evidence, or holding a file that is not the reviewed one, is never reused.
  if found and (r.review_id<>v or r.fingerprint<>p_fingerprint or r.etag<>o.metadata->>'eTag' or exists(select 1 from storage.objects x where x.bucket_id='rose-campaign-public' and x.name=r.public_path
    and ((x.metadata->>'eTag',x.metadata->>'size',x.metadata->>'mimetype') is distinct from (r.etag,r.size::text,r.mimetype)))) then
   update public.rose_exec_releases set state='down',ended_by=me,end_reason='Preparation replaced' where id=r.id; r:=null;
  end if;
  if r.id is null then
   insert into public.rose_exec_releases(campaign_id,product_id,review_id,fingerprint,source_path,public_path,size,etag,mimetype,shop_url,retailer_url,prepared_by)
    values(c.id,c.product_id,v,p_fingerprint,o.name,replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','')||'.'||ext,(o.metadata->>'size')::bigint,o.metadata->>'eTag',o.metadata->>'mimetype',
     b->'affiliate'->>'url',c.product->>'url',me) returning * into r;
  end if;
 end if;
 return jsonb_build_object('release_id',r.id,'state',r.state,'source_path',r.source_path,'public_path',r.public_path,'size',r.size,'mimetype',r.mimetype);
end $$;

-- Step 2, after the upload: compare both files and go live. Repeating it after a lost reply changes nothing.
create or replace function public.rose_exec_release_publish(p_release uuid,p_fingerprint text) returns jsonb
language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $$
declare me uuid:=public.rose_exec_release_actor(); c uuid; r public.rose_exec_releases; o storage.objects; replaced jsonb;
begin
 select campaign_id into c from public.rose_exec_releases where id=p_release;
 if not found then raise exception 'Unknown publication'; end if;
 perform 1 from public.rose_exec_campaigns where id=c for update;
 select * into r from public.rose_exec_releases where id=p_release for update;
 if r.state='down' then raise exception 'This publication was replaced or taken down; refresh and publish again'; end if;
 perform 1 from public.shopping_offers where id=r.product_id for share;
 if r.fingerprint is distinct from p_fingerprint or public.rose_exec_release_check(c,p_fingerprint)<>r.review_id then raise exception 'Campaign changed since it was displayed; refresh and review it again'; end if;
 select * into o from storage.objects where bucket_id='rose-executive-assets' and name=r.source_path for share;
 if not found or (o.metadata->>'eTag',o.metadata->>'size',o.metadata->>'mimetype') is distinct from (r.etag,r.size::text,r.mimetype) then raise exception 'The approved artwork changed; refresh and review it again'; end if;
 select * into o from storage.objects where bucket_id='rose-campaign-public' and name=r.public_path for share;
 if not found then raise exception 'The public copy was not found; press Publish to website again'; end if;
 if (o.metadata->>'eTag',o.metadata->>'size',o.metadata->>'mimetype') is distinct from (r.etag,r.size::text,r.mimetype) then raise exception 'The public copy is not identical to the approved artwork; nothing was published'; end if;
 if not exists(select 1 from storage.buckets where id='rose-campaign-public' and public) then raise exception 'The public artwork bucket is not public; nothing was published'; end if;
 if r.state='live' then
  if o.id is distinct from r.public_object then raise exception 'The public file was replaced after publishing; take the campaign down'; end if;
  return jsonb_build_object('release_id',r.id,'state','live','published_at',r.published_at,'replaced','[]'::jsonb);
 end if;
 with ended as (update public.rose_exec_releases set state='down',ended_by=me,end_reason='Replaced by a newer approved version' where campaign_id=c and state='live' returning public_path)
  select coalesce(jsonb_agg(public_path),'[]'::jsonb) into replaced from ended;
 update public.rose_exec_releases set state='live',public_object=o.id,published_by=me,published_at=clock_timestamp() where id=r.id returning * into r;
 update public.rose_exec_tasks set status='done',reason=public.rose_exec_release_reason(),output=public.rose_exec_release_receipt(r),updated_at=clock_timestamp() where campaign_id=c and kind='distribution';
 if not found then raise exception 'Distribution task missing'; end if;
 insert into public.rose_exec_events(campaign_id,event,detail) values(c,'website_published','Website publication '||r.id||' is live on the product page. No social post was made.');
 return jsonb_build_object('release_id',r.id,'state','live','published_at',r.published_at,'replaced',replaced);
end $$;

-- Works whatever state the evidence is in, and also abandons an unfinished publication. The file itself is
-- deleted through Storage afterwards.
create or replace function public.rose_exec_release_takedown(p_release uuid) returns jsonb
language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $$
declare me uuid:=public.rose_exec_release_actor(); c uuid; r public.rose_exec_releases;
begin
 select campaign_id into c from public.rose_exec_releases where id=p_release;
 if not found then raise exception 'Unknown publication'; end if;
 perform 1 from public.rose_exec_campaigns where id=c for update;
 select * into r from public.rose_exec_releases where id=p_release for update;
 if r.state<>'down' then update public.rose_exec_releases set state='down',ended_by=me,end_reason=case r.state when 'live' then 'Administrator pressed Take down' else 'Unfinished publication abandoned' end where id=r.id returning * into r; end if;
 return jsonb_build_object('release_id',r.id,'state',r.state,'public_path',r.public_path);
end $$;

-- Everything an anonymous visitor can learn: the public file name, the reviewed link and the reviewed image
-- type (photo, layout or ai), or null. The page chooses the label from the type.
-- One product per call. The gate runs only when that product has a live release (unique index lookup).
create or replace function public.rose_public_campaign(p_product uuid) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare r public.rose_exec_releases; s jsonb;
begin
 select * into r from public.rose_exec_releases where product_id=p_product and state='live';
 if not found then return null; end if;
 if not public.rose_exec_release_file_ok(r) or not exists(select 1 from storage.buckets where id='rose-campaign-public' and public)
  or not exists(select 1 from public.rose_public_catalog o where o.id=p_product) then return null; end if;
 s:=public.rose_exec_publication_state(r.campaign_id);
 if (s->'releasable'='true'::jsonb and s->>'fingerprint'=r.fingerprint and s->'preview'->>'product_id'=p_product::text
  and s->'preview'->>'affiliate_url'=r.shop_url and s->'preview'->>'image_type' in ('photo','layout','ai') and public.rose_exec_valid_review(r.campaign_id)=r.review_id) is not true then return null; end if;
 return jsonb_build_object('artwork',r.public_path,'shop_url',r.shop_url,'image_type',s->'preview'->>'image_type');
exception when others then return null;
end $$;

-- What administrators see. Runs as the caller; row policies decide access. Never fails, because the worker
-- also reads the status this is part of.
create or replace function public.rose_exec_release_info(p_campaign uuid,p_status jsonb) returns jsonb
language plpgsql stable security invoker set search_path=pg_catalog,pg_temp as $$
declare r public.rose_exec_releases; st text:='none'; file boolean:=false;
begin
 select * into r from public.rose_exec_releases where campaign_id=p_campaign and state<>'down' order by (state='live') desc limit 1;
 if found then
  st:=r.state; file:=public.rose_exec_release_file_ok(r);
  if st='live' and (file and p_status->'releasable'='true'::jsonb and p_status->>'fingerprint'=r.fingerprint
   and exists(select 1 from public.rose_exec_tasks t where t.campaign_id=p_campaign and t.kind='quality' and t.output->>'review_id'=r.review_id::text)) is not true then st:='lapsed'; end if;
 end if;
 return jsonb_build_object('channel','website','social','not_built','state',st,'available',coalesce(st<>'live' and p_status->'releasable'='true'::jsonb,false),
  'release_id',r.id,'published_at',r.published_at,'public_path',r.public_path,'file_ok',file);
exception when others then return jsonb_build_object('channel','website','social','not_built','state','unknown','available',false);
end $$;
-- Same as in executive_publication_gate.sql, plus the live website state.
create or replace function public.rose_exec_publication_status(p_campaign uuid) returns jsonb
language plpgsql stable security invoker set search_path=pg_catalog,pg_temp as $$
declare s jsonb;
begin
 perform public.rose_exec_assert_admin();
 if current_user in ('postgres','service_role','supabase_admin') then s:=public.rose_exec_publication_state(p_campaign);
 else s:=public.rose_exec_publication_admin(p_campaign); end if;
 return s||jsonb_build_object('publication',public.rose_exec_release_info(p_campaign,s));
end $$;

-- Public files that should be removed (up to 100), and live publications that no longer show. Those need the
-- full check, so they are examined 50 at a time: pass "next" back until it is null.
create or replace function public.rose_exec_release_problems(p_after uuid default null) returns jsonb
language plpgsql stable security invoker set search_path=pg_catalog,pg_temp as $$
declare files jsonb:='[]'; r record; n integer:=0; last uuid;
begin
 perform public.rose_exec_assert_admin();
 if p_after is null then
  select coalesce(jsonb_agg(jsonb_build_object('path',x.name,'release_id',x.id,'campaign_id',x.campaign_id,'product',x.product,'reason',x.reason) order by x.created_at,x.name),'[]') into files from (
   select o.name,o.created_at,l.id,l.campaign_id,c.product->>'name' as product,case when l.id is null then 'unknown' when l.state='preparing' then 'unfinished' else 'ended' end as reason
   from storage.objects o left join public.rose_exec_releases l on l.public_path=o.name left join public.rose_exec_campaigns c on c.id=l.campaign_id
   where o.bucket_id='rose-campaign-public' and (l.id is null or l.state='down' or (l.state='preparing' and l.prepared_at<now()-interval '15 minutes')) order by o.created_at,o.name limit 100) x;
 end if;
 for r in select l.id,l.campaign_id,l.public_path,c.product->>'name' as product from public.rose_exec_releases l join public.rose_exec_campaigns c on c.id=l.campaign_id
  where l.state='live' and (p_after is null or l.id>p_after) order by l.id limit 50 loop
  n:=n+1; last:=r.id;
  if public.rose_exec_publication_queue(array[r.campaign_id])->0->'publication'->>'state' is distinct from 'live' then
   files:=files||jsonb_build_array(jsonb_build_object('path',r.public_path,'release_id',r.id,'campaign_id',r.campaign_id,'product',r.product,'reason','lapsed'));
  end if;
 end loop;
 return jsonb_build_object('files',files,'next',case when n=50 then last end);
end $$;

revoke all on function public.rose_exec_release_actor(),public.rose_exec_release_guard(),public.rose_exec_release_ended(),public.rose_exec_release_receipt(public.rose_exec_releases),public.rose_exec_release_reason(),
 public.rose_exec_release_file_ok(public.rose_exec_releases),public.rose_exec_release_check(uuid,text),public.rose_exec_release_prepare(uuid,text),public.rose_exec_release_publish(uuid,text),
 public.rose_exec_release_takedown(uuid),public.rose_public_campaign(uuid),public.rose_exec_release_info(uuid,jsonb),public.rose_exec_release_problems(uuid) from public,anon,authenticated,service_role;
-- service_role can read the state but not publish or take down.
grant execute on function public.rose_exec_release_file_ok(public.rose_exec_releases),public.rose_exec_release_info(uuid,jsonb),public.rose_exec_release_problems(uuid) to authenticated,service_role;
grant execute on function public.rose_exec_release_prepare(uuid,text),public.rose_exec_release_publish(uuid,text),public.rose_exec_release_takedown(uuid) to authenticated;
grant execute on function public.rose_public_campaign(uuid) to anon,authenticated;
notify pgrst,'reload schema';
commit;
