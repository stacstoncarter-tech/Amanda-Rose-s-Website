-- Private original-image intake. CANDIDATE ONLY: not applied to any live project.
-- Apply after shop_admins exists. It does not touch the campaign tables and may be applied after the campaign
-- gate and release files.
--
-- WHERE ORIGINALS ARE KEPT is an owner decision, held in rose_private_image_settings.store:
--   'external' (the default): the original stays with the owner, for example in Google Drive or iCloud. Only its
--      checksum, size, type and name are recorded here, with one small private JPEG preview made in the browser.
--   'website': the unchanged original itself is stored in the private bucket.
-- Change it with: update public.rose_private_image_settings set store='website' where id;
-- An import can also ask for no picture at all ('none' on the record): only the details are recorded then.
-- Records made under the other setting stay valid. Nothing here connects to Google Drive.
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
-- A completed original is immutable here. private_image_library.sql adds permanent deletion. A deleted photo leaves
-- only its checksum, who deleted it and when, so that a later import asks before bringing it back.
-- If it stops with 'lock timeout', nothing was changed: another request was using the file list. Run it again.
begin;
-- The rules on storage.objects need a brief exclusive lock. While it waits, every visitor waits behind it.
set local lock_timeout='3s';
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
 store text not null default 'external' check(store in ('external','website')),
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
 store text not null check(store in ('external','website','none')),
 -- The size of the file kept here: the original, its preview, or 0 for no picture, which also has no path.
 stored_bytes bigint not null check(stored_bytes between 0 and 52428800),
 object_path text unique generated always as (case store when 'none' then null when 'external' then 'previews/'||left(sha256,2)||'/'||sha256||'.jpg'
  else 'originals/'||left(sha256,2)||'/'||sha256||'.'||case media_type when 'image/jpeg' then 'jpg' else substr(media_type,7) end end) stored,
 original_name text not null check(length(original_name) between 1 and 255),
 source text not null check(source in ('file','zip')),
 batch_id uuid not null,
 batch_note text check(length(batch_note)<=500),
 status text not null default 'uploading' check(status in ('uploading','pending','accepted','rejected','deleting')),
 review_note text check(length(review_note)<=1500),
 created_by uuid not null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check(case store when 'website' then stored_bytes=byte_size when 'external' then stored_bytes between 1 and 1048576 else stored_bytes=0 end)
);
create index rose_private_images_batch_idx on public.rose_private_images(batch_id);
create index rose_private_images_status_idx on public.rose_private_images(status,created_at);
alter table public.rose_private_images enable row level security;
revoke all on public.rose_private_images from public,anon,authenticated,service_role;
grant select on public.rose_private_images to authenticated;
create policy rose_private_images_admin_read on public.rose_private_images for select to authenticated
 using(exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid())));

-- All that is kept of a deleted photo. Finishing a new, deliberate import removes the mark.
create table public.rose_private_image_deletions(
 sha256 text primary key check(sha256 ~ '^[0-9a-f]{64}$'),
 deleted_by uuid not null,
 deleted_at timestamptz not null default now()
);
alter table public.rose_private_image_deletions enable row level security;
revoke all on public.rose_private_image_deletions from public,anon,authenticated,service_role;

-- Every signed-in upload or deletion in ANY bucket evaluates these rules, so they name no library table: a locked or
-- broken library must not stop campaign files. The functions return before reading anything when the bucket is another
-- one, whatever order the planner chooses. For the private bucket an error refuses the request.
-- Bytes can only be added at a reserved path, and only replaced (via delete) before completion.
-- Supabase Storage is believed to check this rule again with the final metadata, which would refuse an object
-- of another size. That is UNVERIFIED on a live project; the cap and completion check do not depend on it.
create function public.rose_private_image_may_add(p_bucket text,p_name text,p_size text) returns boolean language plpgsql volatile security definer set search_path='' as $$
begin
 if p_bucket is distinct from 'rose-private-originals' then return false; end if;
 return exists(select 1 from public.shop_admins a where a.user_id=auth.uid()) and exists(select 1 from public.rose_private_images i where i.object_path=p_name and i.status='uploading'
  and coalesce(p_size,i.stored_bytes::text)=i.stored_bytes::text);
end $$;
-- Deletable: a file no record refers to, or an unfinished upload that is the caller's own or idle for an hour.
-- A completed or reviewed original never is. Two devices signed in to one account count as the same administrator.
create function public.rose_private_image_may_delete(p_bucket text,p_name text) returns boolean language plpgsql volatile security definer set search_path='' as $$
begin
 if p_bucket is distinct from 'rose-private-originals' then return false; end if;
 return exists(select 1 from public.shop_admins a where a.user_id=auth.uid()) and not exists(select 1 from public.rose_private_images i where i.object_path=p_name
  and not(i.status='uploading' and (i.created_by=auth.uid() or i.updated_at<now()-interval '1 hour')));
end $$;
create policy rose_private_originals_read on storage.objects for select to authenticated
 using(bucket_id='rose-private-originals' and exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid())));
create policy rose_private_originals_insert on storage.objects for insert to authenticated
 with check(bucket_id='rose-private-originals' and public.rose_private_image_may_add(bucket_id,name,metadata->>'size'));
create policy rose_private_originals_delete on storage.objects for delete to authenticated
 using(bucket_id='rose-private-originals' and public.rose_private_image_may_delete(bucket_id,name));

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
 select i.store='none' or exists(select 1 from storage.objects o where o.bucket_id='rose-private-originals' and o.name=i.object_path
  and o.metadata->>'size'=i.stored_bytes::text and o.metadata->>'mimetype'=case i.store when 'external' then 'image/jpeg' else i.media_type end)
$$;
-- Counts real stored bytes, not just declared ones: the larger of the two for each reservation, plus objects
-- with no row. An object whose size is unknown counts as the largest allowed file.
create function public.rose_private_image_used() returns bigint language sql stable security definer set search_path='' as $$
 select coalesce(sum(greatest(i.stored_bytes,o.bytes)),0)::bigint from public.rose_private_images i
 full join (select x.name,case when jsonb_typeof(x.metadata->'size')='number' then (x.metadata->>'size')::numeric else 52428800 end as bytes
  from storage.objects x where x.bucket_id='rose-private-originals') o on o.name=i.object_path
$$;

-- Every file kept for a checksum, also under a path that an earlier storage choice used. Not granted.
create function public.rose_private_image_stored_files(p_hashes text[]) returns table(sha256 text,path text) language sql stable security definer set search_path='' as $$
 select split_part(split_part(o.name,'/',3),'.',1),o.name::text from storage.objects o where o.bucket_id='rose-private-originals' and split_part(split_part(o.name,'/',3),'.',1)=any(p_hashes)
$$;

-- stored=false on a completed row means its object is missing. status 'deleted' needs a deliberate choice to import.
-- subject is who a person marked in the photo; it exists once private_image_library.sql is applied.
-- people_ok answers whether the photo may be used as campaign artwork or sent to an image service, as far as the
-- people in it are concerned. It is true only for "Amanda alone": a photo that shows a child or other people, that
-- nobody has marked, or that was deleted counts as one that may show a child. Callers must refuse unless it is true.
create function public.rose_private_image_lookup(p_hashes text[]) returns table(sha256 text,status text,stored boolean,subject text,people_ok boolean)
language plpgsql stable security definer set search_path='' as $$
begin
 perform public.rose_private_image_admin();
 if coalesce(cardinality(p_hashes),0) not between 1 and 500 then raise exception 'Provide 1 to 500 checksums'; end if;
 return query select i.sha256,case when i.status='uploading' and exists(select 1 from public.rose_private_image_deletions d where d.sha256=i.sha256) then 'deleted' else i.status end,public.rose_private_image_stored(i),to_jsonb(i)->>'subject',coalesce(to_jsonb(i)->>'subject'='amanda_alone' and i.status in ('pending','accepted'),false)
   from public.rose_private_images i where i.sha256=any(p_hashes)
  union all select d.sha256,'deleted',false,null,false from public.rose_private_image_deletions d where d.sha256=any(p_hashes) and not exists(select 1 from public.rose_private_images i where i.sha256=d.sha256);
end $$;

create function public.rose_private_image_usage() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform public.rose_private_image_admin();
 return (select jsonb_build_object('enabled',s.enabled,'store',s.store,'max_total_bytes',s.max_total_bytes,'used_bytes',public.rose_private_image_used(),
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
  and o.name ~ '^(originals|previews)/[0-9a-f]{2}/[0-9a-f]{64}[.](jpg|png|webp|heic|heif)$'
  and not exists(select 1 from public.rose_private_images i where i.object_path=o.name) order by o.name limit 500;
end $$;

-- Album and file-sharing links open private photos for whoever holds them, so no text saved here may hold one.
-- This finds plainly written web addresses. The page also finds disguised ones.
create function public.rose_private_image_has_link(p_text text) returns boolean language sql immutable security invoker set search_path='' as $$
 select coalesce(p_text ~* '(://|(^|[^a-z0-9.-])(www[.]|([a-z0-9-]+[.])*(icloud(-content)?[.]com|share[.]icloud|photos[.]app[.]goo[.]gl|goo[.]gl|photos[.]google[.]com|drive[.]google[.]com|dropbox(usercontent)?[.]com|db[.]tt|1drv[.]ms|onedrive[.]live[.]com)([.]cn)?(:[0-9]+)?[/#?]))',false)
$$;
create function public.rose_private_image_text(p_text text,p_max integer) returns text language plpgsql immutable security invoker set search_path='' as $$
declare t text:=nullif(trim(regexp_replace(coalesce(p_text,''),U&'[\0001-\0009\000B-\001F\007F-\009F\202A-\202E\2066-\2069]','','g')),'');
begin
 if public.rose_private_image_has_link(t) then raise exception 'Remove the link. Photo-sharing and other web addresses are never saved here'; end if;
 if length(t)>p_max then raise exception 'Use at most % characters',p_max; end if;
 return t;
end $$;

-- One row per import, so every file in it can be accounted for: saved, duplicate, set aside or not saved.
create table public.rose_private_image_batches(
 id uuid primary key,
 label text not null,
 found integer not null check(found between 0 and 5000),
 duplicates jsonb not null default '[]',
 aside jsonb not null default '[]',
 deleted integer not null default 0,
 names_removed boolean not null default false,
 created_by uuid not null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
alter table public.rose_private_image_batches enable row level security;
revoke all on public.rose_private_image_batches from public,anon,authenticated,service_role;
grant select on public.rose_private_image_batches to authenticated;
create policy rose_private_image_batches_admin_read on public.rose_private_image_batches for select to authenticated
 using(exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid())));
-- Keeps counts and reasons, removes file names. Internal.
create function public.rose_private_image_names_off(p_list jsonb) returns jsonb language sql immutable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(case when e->>'name'='Deleted photo' then e else e||'{"name":"Name removed"}' end order by k),'[]') from jsonb_array_elements(p_list) with ordinality x(e,k)
$$;
-- Removes the file names an import recorded for duplicates, videos and other files left out. Saving it again keeps them off.
create function public.rose_private_image_batch_forget(p_id uuid) returns boolean language plpgsql security definer set search_path='' as $$
begin
 perform public.rose_private_image_admin();
 update public.rose_private_image_batches b set names_removed=true,duplicates=public.rose_private_image_names_off(b.duplicates),aside=public.rose_private_image_names_off(b.aside) where b.id=p_id;
 if not found then raise exception 'Import not found'; end if;
 return true;
end $$;
-- Repeating it replaces the counts. duplicates: [{sha256,name}], aside: [{name,reason}] for videos and other files
-- that were not imported. The name of a deleted photo is not kept.
create function public.rose_private_image_batch(p_id uuid,p_label text,p_found integer,p_duplicates jsonb,p_aside jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
declare u uuid:=public.rose_private_image_admin(); l text:=coalesce(public.rose_private_image_text(p_label,80),'Batch '||to_char(now() at time zone 'utc','YYYY-MM-DD HH24:MI')||' UTC'); x jsonb;
begin
 if jsonb_typeof(p_duplicates) is distinct from 'array' or jsonb_typeof(p_aside) is distinct from 'array' or octet_length(p_duplicates::text)+octet_length(p_aside::text)>2000000 then raise exception 'Invalid batch list'; end if;
 for x in select * from jsonb_array_elements(p_duplicates||p_aside) loop
  if jsonb_typeof(x->'name') is distinct from 'string' or length(x->>'name') not between 1 and 255 then raise exception 'Invalid batch list'; end if;
 end loop;
 insert into public.rose_private_image_batches as b(id,label,found,duplicates,aside,created_by) values(p_id,l,p_found,
  (select coalesce(jsonb_agg(case when exists(select 1 from public.rose_private_image_deletions g where g.sha256=e->>'sha256') then '{"name":"Deleted photo"}'::jsonb else jsonb_build_object('sha256',e->>'sha256','name',case when public.rose_private_image_has_link(e->>'name') then 'unnamed' else e->>'name' end) end),'[]') from jsonb_array_elements(p_duplicates) e where e->>'sha256' ~ '^[0-9a-f]{64}$'),
  (select coalesce(jsonb_agg(jsonb_build_object('name',case when public.rose_private_image_has_link(e->>'name') then 'unnamed' else e->>'name' end,'reason',left(e->>'reason',120))),'[]') from jsonb_array_elements(p_aside) e),u)
 on conflict(id) do update set label=case when nullif(trim(p_label),'') is null then b.label else excluded.label end,found=excluded.found,duplicates=excluded.duplicates,aside=excluded.aside,updated_at=now()
  where b.created_by=excluded.created_by;
 if not found then raise exception 'This batch belongs to another administrator'; end if;
 update public.rose_private_image_batches b set duplicates=public.rose_private_image_names_off(b.duplicates),aside=public.rose_private_image_names_off(b.aside) where b.id=p_id and b.names_removed;
 return true;
end $$;

-- p_store is what the page believes the setting is, or 'none' to keep no picture, and p_stored the size of the preview
-- it will upload. p_again is the administrator's deliberate choice to import a deleted photo. 'remove' lists files that
-- an earlier attempt left and that must be deleted before an import without a picture can finish.
create function public.rose_private_image_reserve(p_sha256 text,p_bytes bigint,p_type text,p_name text,p_batch uuid,p_source text,p_note text,p_store text default 'website',p_stored bigint default null,p_again boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=public.rose_private_image_admin(); s public.rose_private_image_settings; i public.rose_private_images; clean text; keep text; kept bigint; before bigint; note text:=public.rose_private_image_text(p_note,500);
begin
 -- The settings row lock serializes reservations, so concurrent batches cannot jointly pass the cap.
 select * into s from public.rose_private_image_settings where id for update;
 if not found or not s.enabled then raise exception 'Private image intake is disabled'; end if;
 if p_store is distinct from s.store and p_store is distinct from 'none' then raise exception 'The storage choice changed. Reload this page'; end if;
 keep:=p_store; kept:=case keep when 'website' then p_bytes when 'none' then 0 else p_stored end;
 if kept is null then raise exception 'The preview size is missing'; end if;
 -- Reservations untouched for a day with no stored bytes are abandoned. The one being resumed is kept.
 delete from public.rose_private_images x where x.status='uploading' and x.updated_at<now()-interval '1 day'
  and (x.sha256,x.byte_size,x.media_type) is distinct from (p_sha256,p_bytes,p_type)
  and not exists(select 1 from storage.objects o where o.bucket_id='rose-private-originals' and o.name=x.object_path);
 select * into i from public.rose_private_images x where x.sha256=p_sha256 for update;
 if found and i.status='deleting' then raise exception 'The deletion of this photo has not finished. Finish it in the Private Image Library first'; end if;
 if p_again is not true and (i.id is null or i.status='uploading') and exists(select 1 from public.rose_private_image_deletions d where d.sha256=p_sha256) then
  raise exception 'This photo was deleted from the library. Choose "Import again" to bring it back';
 end if;
 if i.id is not null then
  if i.byte_size is distinct from p_bytes or i.media_type is distinct from p_type then raise exception 'Checksum already belongs to a different file'; end if;
  if i.status in ('accepted','rejected') and not public.rose_private_image_stored(i) then raise exception 'Reviewed original is missing from storage'; end if;
  -- Resuming keeps the reservation alive; a pending row whose object vanished may be uploaded again.
  if i.status='uploading' or (i.status='pending' and not public.rose_private_image_stored(i)) then
   -- Taking over an idle upload also takes over the right to replace its bytes.
   -- An unfinished upload moves to the batch and the storage choice that finish it.
   before:=i.stored_bytes;
   update public.rose_private_images x set status='uploading',updated_at=now(),store=keep,stored_bytes=kept,
    batch_id=case when i.status='uploading' then p_batch else x.batch_id end,batch_note=case when i.status='uploading' then note else x.batch_note end,
    created_by=case when x.updated_at<now()-interval '1 hour' then u else x.created_by end where x.id=i.id returning * into i;
   if i.stored_bytes>before and public.rose_private_image_used()>s.max_total_bytes then raise exception 'Private storage limit reached'; end if;
  end if;
  return jsonb_build_object('id',i.id,'status',i.status,'object_path',i.object_path,'remove',case when i.store='none' and i.status='uploading' then (select coalesce(jsonb_agg(f.path),'[]') from public.rose_private_image_stored_files(array[p_sha256]) f) else '[]' end);
 end if;
 if public.rose_private_image_used()+kept>s.max_total_bytes then raise exception 'Private storage limit reached'; end if;
 clean:=trim(regexp_replace(coalesce(p_name,''),U&'[\0001-\001F\007F-\009F\202A-\202E\2066-\2069]','','g'));
 insert into public.rose_private_images(sha256,byte_size,media_type,store,stored_bytes,original_name,source,batch_id,batch_note,created_by)
 values(p_sha256,p_bytes,p_type,keep,kept,case when public.rose_private_image_has_link(clean) then 'unnamed' else coalesce(nullif(left(clean,255),''),'unnamed') end,p_source,p_batch,note,u)
 returning * into i;
 return jsonb_build_object('id',i.id,'status',i.status,'object_path',i.object_path,'remove',case when keep='none' then (select coalesce(jsonb_agg(f.path),'[]') from public.rose_private_image_stored_files(array[p_sha256]) f) else '[]' end);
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
  if not found and i.store<>'none' then raise exception 'Private upload not found'; end if;
  if i.store='none' and exists(select 1 from public.rose_private_image_stored_files(array[p_sha256])) then raise exception 'A file of this photo is still stored. Try again'; end if;
  if not public.rose_private_image_stored(i) then raise exception 'Stored file does not match the reservation'; end if;
  update public.rose_private_images x set status='pending',updated_at=now() where x.id=i.id returning * into i;
  delete from public.rose_private_image_deletions d where d.sha256=i.sha256;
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
  select l.object_path into p from public.rose_private_image_leftovers() l where split_part(l.object_path,'/',3) like p_sha256||'.%' and p_sha256 ~ '^[0-9a-f]{64}$' limit 1;
  return case when p is null then jsonb_build_object('status','none') else jsonb_build_object('status','leftover','object_path',p) end;
 end if;
 if i.status in ('accepted','rejected','deleting') or (i.status='pending' and public.rose_private_image_stored(i)) then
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

create function public.rose_private_image_review(p_id uuid,p_status text,p_note text) returns boolean language plpgsql security definer set search_path='' as $$
begin
 perform public.rose_private_image_admin();
 if p_status is null or p_status not in ('accepted','rejected') then raise exception 'Decision must be accepted or rejected'; end if;
 if p_note is null or length(trim(p_note)) not between 10 and 1500 then raise exception 'Document the review'; end if;
 update public.rose_private_images set status=p_status,review_note=public.rose_private_image_text(p_note,1500),updated_at=now() where id=p_id and status='pending';
 if not found then raise exception 'Only a pending image can be reviewed'; end if;
 return true;
end $$;

do $$ declare f record; begin
 for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace='public'::regnamespace and p.proname like 'rose\_private\_image\_%' loop
  execute format('revoke all on function %s from public,anon,authenticated,service_role',f.sig);
  if f.sig::text !~ 'rose_private_image_(stored|used|admin|text|has_link|names_off)' then execute format('grant execute on function %s to authenticated',f.sig); end if;
 end loop;
end $$;
notify pgrst,'reload schema';
commit;
