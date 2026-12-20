-- Phase 2: private, administrator-only reference and creative output intake.
-- No public assets, product mutations, provider calls, or automatic publication.
begin;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('rose-executive-assets','rose-executive-assets',false,10485760,array['image/jpeg','image/png','image/webp'])
on conflict(id) do nothing;

create table if not exists public.rose_exec_assets(
 id uuid primary key default gen_random_uuid(),
 object_path text not null unique,
 kind text not null check(kind in ('likeness','pose','campaign_image')),
 campaign_id uuid references public.rose_exec_campaigns(id),
 source_revision timestamptz,
 reference_id uuid references public.rose_exec_assets(id),
 source_note text not null check(length(trim(source_note)) between 20 and 1500),
 created_by uuid default auth.uid(),
 created_at timestamptz not null default now(),
 check((kind='campaign_image' and campaign_id is not null and source_revision is not null and reference_id is not null)
    or (kind in ('likeness','pose') and campaign_id is null and source_revision is null and reference_id is null))
);
create index if not exists rose_exec_assets_campaign_idx on public.rose_exec_assets(campaign_id,created_at desc);
alter table public.rose_exec_assets enable row level security;
revoke all on public.rose_exec_assets from public,anon,authenticated;
grant select,insert on public.rose_exec_assets to authenticated,service_role;
create policy rose_exec_asset_admin_read on public.rose_exec_assets for select to authenticated
 using(exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid())));
create policy rose_exec_asset_admin_insert on public.rose_exec_assets for insert to authenticated
 with check(exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid())));
create policy rose_exec_storage_read on storage.objects for select to authenticated
 using(bucket_id='rose-executive-assets' and exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid())));
create policy rose_exec_storage_insert on storage.objects for insert to authenticated
 with check(bucket_id='rose-executive-assets' and exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid())));
-- Failed registration can clean up an unreferenced object, never a registered asset.
create policy rose_exec_storage_orphan_delete on storage.objects for delete to authenticated
 using(bucket_id='rose-executive-assets' and exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid()))
 and not exists(select 1 from public.rose_exec_assets x where x.object_path=storage.objects.name));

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

revoke all on function public.rose_exec_current_campaign(uuid),public.rose_exec_register_asset(text,text,uuid,uuid,text),
 public.rose_exec_attach_asset(uuid,uuid,text),public.rose_exec_attach_affiliate(uuid,text,text) from public,anon,authenticated;
grant execute on function public.rose_exec_current_campaign(uuid),public.rose_exec_register_asset(text,text,uuid,uuid,text),
 public.rose_exec_attach_asset(uuid,uuid,text),public.rose_exec_attach_affiliate(uuid,text,text) to authenticated,service_role;
commit;
