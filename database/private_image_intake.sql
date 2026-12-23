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
-- An unattended Librarian cannot use this yet: rose_private_image_review requires a signed-in shop_admins
-- member, and service_role has neither execute on it nor any privilege on these tables. Such a consumer would
-- need select on rose_private_images, read access to this bucket, and its own review function that records
-- which worker decided. Add those with the consumer, not before it.
--
-- Recovery: rose_private_image_release clears an unfinished reservation, including one with wrong size or type.
-- A completed original is immutable here. If its bytes turn out not to match the checksum, reject it in review;
-- freeing that checksum then needs the project owner (Storage API delete plus SQL).
begin;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('rose-private-originals','rose-private-originals',false,52428800,array['image/jpeg','image/png','image/webp','image/heic','image/heif'])
on conflict(id) do nothing;
-- A bucket left by an earlier rollback is reused only if it is still private with the same limits.
do $$ begin
 if not exists(select 1 from storage.buckets b where b.id='rose-private-originals' and b.public is false and b.file_size_limit=52428800
  and b.allowed_mime_types @> array['image/jpeg','image/png','image/webp','image/heic','image/heif']
  and b.allowed_mime_types <@ array['image/jpeg','image/png','image/webp','image/heic','image/heif']) then
  raise exception 'Existing rose-private-originals bucket is public or has different limits';
 end if;
end $$;

create table public.rose_private_image_settings(
 id boolean primary key default true check(id),
 enabled boolean not null default true,
 max_total_bytes bigint not null default 524288000 check(max_total_bytes>=0)
);
insert into public.rose_private_image_settings default values;
alter table public.rose_private_image_settings enable row level security;
revoke all on public.rose_private_image_settings from public,anon,authenticated,service_role;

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
revoke all on public.rose_private_images from public,anon,authenticated,service_role;
grant select on public.rose_private_images to authenticated;
create policy rose_private_images_admin_read on public.rose_private_images for select to authenticated
 using(exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid())));

-- Bytes can only be added at a reserved path, and only replaced (via delete) before completion.
-- Supabase Storage is believed to check this policy again with the final metadata, which would refuse an object
-- of another size. That is UNVERIFIED on a live project; the cap and completion check do not depend on it.
create policy rose_private_originals_read on storage.objects for select to authenticated
 using(bucket_id='rose-private-originals' and exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid())));
create policy rose_private_originals_insert on storage.objects for insert to authenticated
 with check(bucket_id='rose-private-originals' and exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid()))
 and exists(select 1 from public.rose_private_images i where i.object_path=storage.objects.name and i.status='uploading'
  and coalesce(storage.objects.metadata->>'size',i.byte_size::text)=i.byte_size::text));
-- Deletable: a file no record refers to, or an unfinished upload that is the caller's own or idle for an hour.
-- A completed or reviewed original never is. Two devices signed in to one account count as the same administrator.
create policy rose_private_originals_delete on storage.objects for delete to authenticated
 using(bucket_id='rose-private-originals' and exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid()))
 and not exists(select 1 from public.rose_private_images i where i.object_path=storage.objects.name
  and not(i.status='uploading' and (i.created_by=(select auth.uid()) or i.updated_at<now()-interval '1 hour'))));

-- Writes go through definer functions so a signed-in browser cannot set status or skip the cap.
create function public.rose_private_image_admin() returns uuid language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null or not exists(select 1 from public.shop_admins a where a.user_id=u) then
  raise exception 'Administrator access required' using errcode='42501';
 end if;
 return u;
end $$;

-- Internal helpers; not granted to any client role.
create function public.rose_private_image_stored(i public.rose_private_images) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from storage.objects o where o.bucket_id='rose-private-originals' and o.name=i.object_path
  and o.metadata->>'size'=i.byte_size::text and o.metadata->>'mimetype'=i.media_type)
$$;
-- Counts real stored bytes, not just declared ones: the larger of the two for each reservation, plus objects
-- with no row. An object whose size is unknown counts as the largest allowed file.
create function public.rose_private_image_used() returns bigint language sql stable security definer set search_path='' as $$
 select coalesce(sum(greatest(i.byte_size,o.bytes)),0)::bigint from public.rose_private_images i
 full join (select x.name,case when jsonb_typeof(x.metadata->'size')='number' then (x.metadata->>'size')::numeric else 52428800 end as bytes
  from storage.objects x where x.bucket_id='rose-private-originals') o on o.name=i.object_path
$$;

-- stored=false on a completed row means its object is missing.
create function public.rose_private_image_lookup(p_hashes text[]) returns table(sha256 text,status text,stored boolean)
language plpgsql stable security definer set search_path='' as $$
begin
 perform public.rose_private_image_admin();
 if coalesce(cardinality(p_hashes),0) not between 1 and 500 then raise exception 'Provide 1 to 500 checksums'; end if;
 return query select i.sha256,i.status,public.rose_private_image_stored(i) from public.rose_private_images i where i.sha256=any(p_hashes);
end $$;

create function public.rose_private_image_usage() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform public.rose_private_image_admin();
 return (select jsonb_build_object('enabled',s.enabled,'max_total_bytes',s.max_total_bytes,'used_bytes',public.rose_private_image_used(),
  'leftover_files',l.files,'leftover_bytes',l.bytes,
  'unfinished',(select count(*) from public.rose_private_images i where i.status='uploading')) from public.rose_private_image_settings s,
  (select count(*) as files,coalesce(sum(case when jsonb_typeof(o.metadata->'size')='number' then (o.metadata->>'size')::numeric else 52428800 end),0)::bigint as bytes
   from storage.objects o where o.bucket_id='rose-private-originals' and not exists(select 1 from public.rose_private_images i where i.object_path=o.name)) l);
end $$;

-- Files no record refers to. Only checksum paths are listed: any other name was put there by hand and may be
-- private, so it is counted above but handled in the Storage dashboard.
create function public.rose_private_image_leftovers() returns table(object_path text) language plpgsql stable security definer set search_path='' as $$
begin
 perform public.rose_private_image_admin();
 return query select o.name::text from storage.objects o where o.bucket_id='rose-private-originals'
  and o.name ~ '^originals/[0-9a-f]{2}/[0-9a-f]{64}[.](jpg|png|webp|heic|heif)$'
  and not exists(select 1 from public.rose_private_images i where i.object_path=o.name) order by o.name limit 500;
end $$;

create function public.rose_private_image_reserve(p_sha256 text,p_bytes bigint,p_type text,p_name text,p_batch uuid,p_source text,p_note text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=public.rose_private_image_admin(); s public.rose_private_image_settings; i public.rose_private_images; clean text;
begin
 -- The settings row lock serializes reservations, so concurrent batches cannot jointly pass the cap.
 select * into s from public.rose_private_image_settings where id for update;
 if not found or not s.enabled then raise exception 'Private image intake is disabled'; end if;
 -- Reservations untouched for a day with no stored bytes are abandoned. The one being resumed is kept.
 delete from public.rose_private_images x where x.status='uploading' and x.updated_at<now()-interval '1 day'
  and (x.sha256,x.byte_size,x.media_type) is distinct from (p_sha256,p_bytes,p_type)
  and not exists(select 1 from storage.objects o where o.bucket_id='rose-private-originals' and o.name=x.object_path);
 select * into i from public.rose_private_images x where x.sha256=p_sha256 for update;
 if found then
  if i.byte_size is distinct from p_bytes or i.media_type is distinct from p_type then raise exception 'Checksum already belongs to a different file'; end if;
  if i.status in ('accepted','rejected') and not public.rose_private_image_stored(i) then raise exception 'Reviewed original is missing from storage'; end if;
  -- Resuming keeps the reservation alive; a pending row whose object vanished may be uploaded again.
  if i.status='uploading' or (i.status='pending' and not public.rose_private_image_stored(i)) then
   -- Taking over an idle upload also takes over the right to replace its bytes.
   update public.rose_private_images x set status='uploading',updated_at=now(),
    created_by=case when x.updated_at<now()-interval '1 hour' then u else x.created_by end where x.id=i.id returning * into i;
  end if;
  return jsonb_build_object('id',i.id,'status',i.status,'object_path',i.object_path);
 end if;
 if public.rose_private_image_used()+p_bytes>s.max_total_bytes then raise exception 'Private storage limit reached'; end if;
 clean:=trim(regexp_replace(coalesce(p_name,''),U&'[\0001-\001F\007F-\009F\202A-\202E\2066-\2069]','','g'));
 insert into public.rose_private_images(sha256,byte_size,media_type,original_name,source,batch_id,batch_note,created_by)
 values(p_sha256,p_bytes,p_type,coalesce(nullif(left(clean,255),''),'unnamed'),p_source,p_batch,nullif(trim(p_note),''),u)
 returning * into i;
 return jsonb_build_object('id',i.id,'status',i.status,'object_path',i.object_path);
end $$;

create function public.rose_private_image_complete(p_sha256 text) returns jsonb language plpgsql security definer set search_path='' as $$
declare i public.rose_private_images;
begin
 perform public.rose_private_image_admin();
 select * into i from public.rose_private_images x where x.sha256=p_sha256 for update;
 if not found then raise exception 'Reservation not found'; end if;
 if i.status='uploading' then
  -- Storage's single-file delete locks the object first, so this waits for a delete in progress, and a later
  -- delete waits for this and then sees a completed row. By QA's source reading, the batch-delete endpoint in
  -- tagged versions v1.11 to v1.33 may not lock first: a hand-made batch delete at the exact moment of
  -- completion can then leave a record without its file. Lookup reports that, and choosing the file again
  -- repairs it. Check the live Storage version before release. Needs UPDATE on storage.objects and BYPASSRLS for the function
  -- owner; Supabase's published setup gives postgres both. Not verified on a live project.
  perform 1 from storage.objects o where o.bucket_id='rose-private-originals' and o.name=i.object_path for share;
  if not found then raise exception 'Private upload not found'; end if;
  if not public.rose_private_image_stored(i) then raise exception 'Stored file does not match the reservation'; end if;
  update public.rose_private_images x set status='pending',updated_at=now() where x.id=i.id returning * into i;
 end if;
 return jsonb_build_object('id',i.id,'status',i.status,'object_path',i.object_path);
end $$;

-- Clears an unfinished reservation. If bytes are stored, returns 'uploading' and the path: delete that object
-- through the Storage API, then call again. Without a record it returns 'none', or 'leftover' and a path when
-- bytes with that checksum name remain. Never removes a completed original or another administrator's active upload.
create function public.rose_private_image_release(p_sha256 text) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=public.rose_private_image_admin(); i public.rose_private_images; p text;
begin
 select * into i from public.rose_private_images x where x.sha256=p_sha256 for update;
 if not found then
  select l.object_path into p from public.rose_private_image_leftovers() l where l.object_path like 'originals/__/'||p_sha256||'.%' and p_sha256 ~ '^[0-9a-f]{64}$' limit 1;
  return case when p is null then jsonb_build_object('status','none') else jsonb_build_object('status','leftover','object_path',p) end;
 end if;
 if i.status in ('accepted','rejected') or (i.status='pending' and public.rose_private_image_stored(i)) then
  raise exception 'Completed originals cannot be released';
 end if;
 if i.status='uploading' and i.created_by<>u and i.updated_at>=now()-interval '1 hour' then
  raise exception 'Another administrator is uploading this image. Try again in an hour';
 end if;
 if exists(select 1 from storage.objects o where o.bucket_id='rose-private-originals' and o.name=i.object_path) then
  update public.rose_private_images x set status='uploading',updated_at=now(),created_by=u where x.id=i.id;
  return jsonb_build_object('status','uploading','object_path',i.object_path);
 end if;
 delete from public.rose_private_images x where x.id=i.id;
 return jsonb_build_object('status','released');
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
  if f.sig::text !~ 'rose_private_image_(stored|used|admin)' then execute format('grant execute on function %s to authenticated',f.sig); end if;
 end loop;
end $$;
commit;
