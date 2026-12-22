-- Private original-image intake. CANDIDATE ONLY: not applied to any live project.
-- Applying this creates storage use on the website project. Whether originals belong here
-- or in Google Drive is an owner decision; do not apply before it is made.
--
-- Flow: reserve (row + cap check) -> upload object at the checksum path -> complete (server confirms object).
-- The checksum is reported by the administrator's browser. The database binds it to the path and
-- checks stored size and type, but does NOT recompute SHA-256 from stored bytes. A consumer
-- must hash the downloaded object before relying on it.
--
-- Librarian contract: read rows with status='pending', download object_path from the private bucket,
-- verify sha256, then record the decision with rose_private_image_review. 'pending' is not permission to
-- use a likeness or to publish. No Librarian code exists in this repository, so the consumer is unverified.
begin;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('rose-private-originals','rose-private-originals',false,52428800,array['image/jpeg','image/png','image/webp','image/heic','image/heif']);

create table public.rose_private_image_settings(
 id boolean primary key default true check(id),
 enabled boolean not null default true,
 max_total_bytes bigint not null default 524288000 check(max_total_bytes>=0)
);
insert into public.rose_private_image_settings default values;
alter table public.rose_private_image_settings enable row level security;
revoke all on public.rose_private_image_settings from public,anon,authenticated;

create table public.rose_private_images(
 id uuid primary key default gen_random_uuid(),
 sha256 text not null unique check(sha256 ~ '^[0-9a-f]{64}$'),
 byte_size bigint not null check(byte_size between 1 and 52428800),
 media_type text not null check(media_type in ('image/jpeg','image/png','image/webp','image/heic','image/heif')),
 object_path text not null unique generated always as ('originals/'||left(sha256,2)||'/'||sha256||'.'||
  case media_type when 'image/jpeg' then 'jpg' else substr(media_type,7) end) stored,
 original_name text not null check(length(original_name) between 1 and 255),
 source text not null check(source in ('file','zip')),
 batch_id uuid not null,
 batch_note text check(length(batch_note)<=500),
 status text not null default 'uploading' check(status in ('uploading','pending','accepted','rejected')),
 review_note text check(length(review_note)<=1500),
 created_by uuid not null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index rose_private_images_status_idx on public.rose_private_images(status,created_at);
alter table public.rose_private_images enable row level security;
revoke all on public.rose_private_images from public,anon,authenticated;
grant select on public.rose_private_images to authenticated;
create policy rose_private_images_admin_read on public.rose_private_images for select to authenticated
 using(exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid())));

-- Bytes can only be added at a reserved path, and only replaced (via delete) before completion.
create policy rose_private_originals_read on storage.objects for select to authenticated
 using(bucket_id='rose-private-originals' and exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid())));
create policy rose_private_originals_insert on storage.objects for insert to authenticated
 with check(bucket_id='rose-private-originals' and exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid()))
 and exists(select 1 from public.rose_private_images i where i.object_path=storage.objects.name and i.status='uploading'));
create policy rose_private_originals_delete_unfinished on storage.objects for delete to authenticated
 using(bucket_id='rose-private-originals' and exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid()))
 and exists(select 1 from public.rose_private_images i where i.object_path=storage.objects.name and i.status='uploading'));

-- Writes go through definer functions so a signed-in browser cannot set status or skip the cap.
create function public.rose_private_image_admin() returns uuid language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null or not exists(select 1 from public.shop_admins a where a.user_id=u) then
  raise exception 'Administrator access required' using errcode='42501';
 end if;
 return u;
end $$;

create function public.rose_private_image_lookup(p_hashes text[]) returns table(sha256 text,status text)
language plpgsql stable security definer set search_path='' as $$
begin
 perform public.rose_private_image_admin();
 if coalesce(cardinality(p_hashes),0) not between 1 and 500 then raise exception 'Provide 1 to 500 checksums'; end if;
 return query select i.sha256,i.status from public.rose_private_images i where i.sha256=any(p_hashes);
end $$;

create function public.rose_private_image_usage() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform public.rose_private_image_admin();
 return (select jsonb_build_object('enabled',s.enabled,'max_total_bytes',s.max_total_bytes,
  'used_bytes',(select coalesce(sum(i.byte_size),0) from public.rose_private_images i),
  'unfinished',(select count(*) from public.rose_private_images i where i.status='uploading')) from public.rose_private_image_settings s);
end $$;

create function public.rose_private_image_reserve(p_sha256 text,p_bytes bigint,p_type text,p_name text,p_batch uuid,p_source text,p_note text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=public.rose_private_image_admin(); s public.rose_private_image_settings; i public.rose_private_images;
begin
 -- The settings row lock serializes reservations, so concurrent batches cannot jointly pass the cap.
 select * into s from public.rose_private_image_settings where id for update;
 if not found or not s.enabled then raise exception 'Private image intake is disabled'; end if;
 select * into i from public.rose_private_images x where x.sha256=p_sha256;
 if found then
  if i.byte_size is distinct from p_bytes or i.media_type is distinct from p_type then raise exception 'Checksum already belongs to a different file'; end if;
  return jsonb_build_object('id',i.id,'status',i.status,'object_path',i.object_path);
 end if;
 -- Abandoned reservations with no stored bytes stop counting toward the cap after a day.
 delete from public.rose_private_images x where x.status='uploading' and x.updated_at<now()-interval '1 day'
  and not exists(select 1 from storage.objects o where o.bucket_id='rose-private-originals' and o.name=x.object_path);
 if (select coalesce(sum(x.byte_size),0) from public.rose_private_images x)+p_bytes>s.max_total_bytes then
  raise exception 'Private storage limit reached';
 end if;
 insert into public.rose_private_images(sha256,byte_size,media_type,original_name,source,batch_id,batch_note,created_by)
 values(p_sha256,p_bytes,p_type,left(regexp_replace(coalesce(nullif(p_name,''),'unnamed'),'[[:cntrl:]]','','g'),255),p_source,p_batch,nullif(trim(p_note),''),u)
 returning * into i;
 return jsonb_build_object('id',i.id,'status',i.status,'object_path',i.object_path);
end $$;

create function public.rose_private_image_complete(p_sha256 text) returns jsonb language plpgsql security definer set search_path='' as $$
declare i public.rose_private_images; o record;
begin
 perform public.rose_private_image_admin();
 select * into i from public.rose_private_images x where x.sha256=p_sha256 for update;
 if not found then raise exception 'Reservation not found'; end if;
 if i.status='uploading' then
  select x.metadata into o from storage.objects x where x.bucket_id='rose-private-originals' and x.name=i.object_path;
  if not found then raise exception 'Private upload not found'; end if;
  if (o.metadata->>'size') is distinct from i.byte_size::text or (o.metadata->>'mimetype') is distinct from i.media_type then
   raise exception 'Stored file does not match the reservation';
  end if;
  update public.rose_private_images x set status='pending',updated_at=now() where x.id=i.id returning * into i;
 end if;
 return jsonb_build_object('id',i.id,'status',i.status,'object_path',i.object_path);
end $$;

create function public.rose_private_image_review(p_id uuid,p_status text,p_note text) returns void language plpgsql security definer set search_path='' as $$
begin
 perform public.rose_private_image_admin();
 if p_status is null or p_status not in ('accepted','rejected') then raise exception 'Decision must be accepted or rejected'; end if;
 if p_note is null or length(trim(p_note)) not between 10 and 1500 then raise exception 'Document the review'; end if;
 update public.rose_private_images set status=p_status,review_note=trim(p_note),updated_at=now() where id=p_id and status='pending';
 if not found then raise exception 'Only a pending image can be reviewed'; end if;
end $$;

do $$ declare f record; begin
 for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace='public'::regnamespace and p.proname like 'rose\_private\_image\_%' loop
  execute format('revoke all on function %s from public,anon,authenticated,service_role',f.sig);
  execute format('grant execute on function %s to authenticated',f.sig);
 end loop;
end $$;
commit;
