-- Reference Librarian: tags for private originals, and making one of them a likeness or pose reference.
-- CANDIDATE ONLY: not applied to any live project.
-- Apply after private_image_intake.sql and after executive_publication_release.sql. Reverse with
-- private_image_library_rollback.sql.
--
-- People decide everything here. Nothing recognises faces, guesses who is in a photo or sorts by age, and there is
-- no field for it. "Amanda alone" is a statement by the signed-in administrator; the database cannot see a photo.
--
-- A REFERENCE comes only from an image marked "Amanda alone" with written permission. The database enforces it for
-- references made here, by registering them with the released rose_exec_register_asset. A file uploaded directly in
-- Creative Production is a different path: that page asks this library about its checksum, which the database cannot.
-- NEW ARTWORK: two triggers, on rose_exec_assets and rose_exec_tasks, refuse a new link to a reference, and a new
-- attachment of artwork made with one, unless this library allows its photo. See rose_private_image_reference_check.
-- They look only at the moment of linking or attaching. Existing links, approvals and publications are not checked.
-- The campaign system copies a reference's note into its review history for good, so the note holds only a reference
-- number. Source and permission are kept here.
--
-- REMOVING a reference keeps its record, because finished artwork points to it, but moves the record's file path to
-- revoked/<id>. The released checks need that file, so from that moment no campaign can be reviewed, published or
-- shown with it, and the released storage rule lets an administrator delete the file. No released function, rule,
-- trigger or column changes; the two triggers are additions. Live campaigns that use it are named first and are taken down in the same step.
--
-- DELETING a photo is permanent and has two steps, because files can only be deleted through the Storage API.
-- rose_private_image_delete first clears the tags and marks the photo 'deleting', and returns its files. Called again
-- once the files are gone, it removes the record. Interrupted, it stays listed as unfinished and can be continued.
-- What remains is in rose_private_image_deletions. Database backups made earlier still hold the old record.
begin;
set local lock_timeout='3s';
do $$ begin
 if to_regprocedure('public.rose_private_image_batch(uuid,text,integer,jsonb,jsonb)') is null then raise exception 'Apply private_image_intake.sql first'; end if;
 if to_regprocedure('public.rose_exec_register_asset(text,text,uuid,uuid,text)') is null or to_regprocedure('public.rose_exec_release_takedown(uuid)') is null then raise exception 'Apply the campaign files first'; end if;
end $$;

alter table public.rose_private_images
 add column subject text check(subject in ('amanda_alone','other_people','child','unsure')),
 add column permission text,
 add column tag_source text, add column look text, add column pose text, add column setting text, add column intended_use text,
 add column tagged_by uuid, add column tagged_at timestamptz;
create index rose_private_images_created_idx on public.rose_private_images(created_at desc,id);

create table public.rose_private_image_references(
 id uuid primary key default gen_random_uuid(),
 image_id uuid not null references public.rose_private_images(id),
 asset_id uuid not null unique references public.rose_exec_assets(id),
 kind text not null check(kind in ('likeness','pose')),
 file_path text not null,
 converted boolean not null,
 permission text not null,
 -- Made earlier in Creative Production, and found to be this photo.
 linked boolean not null default false,
 created_by uuid not null,
 created_at timestamptz not null default now(),
 removed_by uuid, removed_at timestamptz, removed_reason text,
 check((removed_at is null)=(removed_by is null) and (removed_at is null)=(removed_reason is null))
);
create unique index rose_private_image_references_active_idx on public.rose_private_image_references(image_id,kind) where removed_at is null and not linked;
alter table public.rose_private_image_references enable row level security;
revoke all on public.rose_private_image_references from public,anon,authenticated,service_role;
grant select on public.rose_private_image_references to authenticated;
create policy rose_private_image_references_admin_read on public.rose_private_image_references for select to authenticated
 using(exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid())));

-- Full copies planned for the campaign bucket, written down before they are sent. A file at a planned path that never
-- became a reference is listed on the page and is part of deleting its photo. A path is random and says nothing, so it
-- is kept for a day after the photo is deleted, in case an interrupted upload arrives late.
create table public.rose_private_image_copies(
 path text primary key,
 image_id uuid,
 kind text not null,
 created_at timestamptz not null default now()
);
alter table public.rose_private_image_copies enable row level security;
revoke all on public.rose_private_image_copies from public,anon,authenticated,service_role;

-- Who marked what about the people in a photo. Deleted with the photo.
create table public.rose_private_image_history(
 id bigint generated always as identity primary key,
 image_id uuid not null references public.rose_private_images(id) on delete cascade,
 was text, now text,
 changed_by uuid not null,
 changed_at timestamptz not null default now()
);
create index rose_private_image_history_idx on public.rose_private_image_history(image_id);
alter table public.rose_private_image_history enable row level security;
revoke all on public.rose_private_image_history from public,anon,authenticated,service_role;

-- Sets only the tags that are given; an empty text clears one. All or nothing for the whole selection.
-- Marking "Amanda alone" a photo that was ever marked a child or other people needs p_confirm.
create function public.rose_private_image_tag(p_ids uuid[],p_tags jsonb,p_confirm boolean default false) returns integer language plpgsql security definer set search_path='' as $$
declare u uuid:=public.rose_private_image_admin(); n integer; k text; s text;
begin
 if coalesce(cardinality(p_ids),0) not between 1 and 500 then raise exception 'Choose 1 to 500 images'; end if;
 if jsonb_typeof(p_tags) is distinct from 'object' or p_tags='{}' then raise exception 'Choose a tag to change'; end if;
 for k in select jsonb_object_keys(p_tags) loop
  if k not in ('subject','permission','source','look','pose','setting','use') or jsonb_typeof(p_tags->k)<>'string' then raise exception 'Unknown tag'; end if;
 end loop;
 s:=nullif(p_tags->>'subject','');
 if s is not null and s not in ('amanda_alone','other_people','child','unsure') then raise exception 'Unknown tag'; end if;
 perform 1 from public.rose_private_images i where i.id=any(p_ids) order by i.id for update;
 -- The recorded permission and subject are what an active reference rests on.
 if (p_tags ? 'subject' or p_tags ? 'permission') and exists(select 1 from public.rose_private_image_references r join public.rose_private_images i on i.id=r.image_id where r.image_id=any(p_ids) and r.removed_at is null
  and ((p_tags ? 'subject' and s is distinct from i.subject) or (p_tags ? 'permission' and public.rose_private_image_text(p_tags->>'permission',1000) is distinct from i.permission))) then
  raise exception 'An image in this selection is in use as a reference. Remove the reference before changing who is in it or its permission';
 end if;
 if p_tags ? 'subject' then
  if s='amanda_alone' and p_confirm is not true then
   select count(*) into n from public.rose_private_images i where i.id=any(p_ids) and i.subject is distinct from s and (i.subject in ('child','other_people') or exists(select 1 from public.rose_private_image_history h where h.image_id=i.id and h.was in ('child','other_people')));
   if n>0 then raise exception 'Confirm the change: % marked as a child or other people before',case n when 1 then '1 photo was' else n||' photos were' end; end if;
  end if;
  insert into public.rose_private_image_history(image_id,was,now,changed_by) select i.id,i.subject,s,u from public.rose_private_images i where i.id=any(p_ids) and i.subject is distinct from s and i.status not in ('uploading','deleting');
 end if;
 update public.rose_private_images i set
  subject=case when p_tags ? 'subject' then s else i.subject end,
  permission=case when p_tags ? 'permission' then public.rose_private_image_text(p_tags->>'permission',1000) else i.permission end,
  tag_source=case when p_tags ? 'source' then public.rose_private_image_text(p_tags->>'source',80) else i.tag_source end,
  look=case when p_tags ? 'look' then public.rose_private_image_text(p_tags->>'look',80) else i.look end,
  pose=case when p_tags ? 'pose' then public.rose_private_image_text(p_tags->>'pose',80) else i.pose end,
  setting=case when p_tags ? 'setting' then public.rose_private_image_text(p_tags->>'setting',80) else i.setting end,
  intended_use=case when p_tags ? 'use' then public.rose_private_image_text(p_tags->>'use',80) else i.intended_use end,
  tagged_by=u,tagged_at=now() where i.id=any(p_ids) and i.status not in ('uploading','deleting');
 get diagnostics n=row_count;
 if n<>(select count(distinct x) from unnest(p_ids) x) then raise exception 'An image in this selection no longer exists. Refresh the list'; end if;
 return n;
end $$;

-- Campaigns whose artwork was made with this reference. Internal.
create function public.rose_private_image_reference_uses(p_asset uuid) returns table(campaign_id uuid,name text,live boolean) language sql stable security definer set search_path='' as $$
 select c.id,c.product->>'name',exists(select 1 from public.rose_exec_releases l join public.rose_exec_assets a on a.object_path=l.source_path where l.campaign_id=c.id and l.state='live' and a.reference_id=p_asset)
 from public.rose_exec_campaigns c where c.status<>'archived' and exists(select 1 from public.rose_exec_assets a where a.campaign_id=c.id and a.reference_id=p_asset)
  or exists(select 1 from public.rose_exec_releases l join public.rose_exec_assets a on a.object_path=l.source_path where l.campaign_id=c.id and l.state='live' and a.reference_id=p_asset)
 order by 2,1
$$;

-- Newest first. ids lists every match (up to 500) so a whole batch can be tagged at once.
create function public.rose_private_image_browse(p_filter jsonb,p_limit integer,p_offset integer) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare f jsonb:=coalesce(p_filter,'{}'); m uuid[]; n integer; out jsonb; again text[];
begin
 perform public.rose_private_image_admin();
 if p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset<0 then raise exception 'Invalid page'; end if;
 if f->>'duplicate' is not null then select array_agg(distinct d->>'sha256') into again from public.rose_private_image_batches b cross join lateral jsonb_array_elements(b.duplicates) d where d ? 'sha256'; end if;
 select coalesce(array_agg(i.id order by i.created_at desc,i.id),'{}') into m from public.rose_private_images i where i.status not in ('uploading','deleting')
  and (f->>'batch' is null or i.batch_id::text=f->>'batch')
  and (f->>'status' is null or i.status=f->>'status')
  and (f->>'type' is null or i.media_type=f->>'type')
  and (f->>'subject' is null or coalesce(i.subject,'unmarked')=f->>'subject')
  and (f->>'source' is null or i.tag_source=f->>'source') and (f->>'look' is null or i.look=f->>'look')
  and (f->>'pose' is null or i.pose=f->>'pose') and (f->>'setting' is null or i.setting=f->>'setting') and (f->>'use' is null or i.intended_use=f->>'use')
  and (f->>'reference' is null or exists(select 1 from public.rose_private_image_references r where r.image_id=i.id and r.removed_at is null))
  and (f->>'duplicate' is null or i.sha256=any(again));
 n:=cardinality(m);
 select coalesce(jsonb_agg(to_jsonb(x)-'position' order by x.position),'[]') into out from (
  select p.position,i.id,i.sha256,i.byte_size,i.media_type,i.store,i.stored_bytes,i.object_path,i.original_name,i.source as arrived_as,i.batch_id,i.batch_note,i.status,i.review_note,i.created_at,
   i.subject,i.permission,i.tag_source as source,i.look,i.pose,i.setting,i.intended_use as use,(select b.label from public.rose_private_image_batches b where b.id=i.batch_id) as batch,
   (select coalesce(jsonb_agg(jsonb_build_object('batch',b.label,'name',d->>'name') order by b.created_at),'[]') from public.rose_private_image_batches b cross join lateral jsonb_array_elements(b.duplicates) d
     where d->>'sha256'=i.sha256 and b.duplicates @> jsonb_build_array(jsonb_build_object('sha256',i.sha256))) as duplicates,
   (select coalesce(jsonb_agg(jsonb_build_object('was',h.was,'now',h.now,'at',h.changed_at,'by',h.changed_by) order by h.id),'[]') from public.rose_private_image_history h where h.image_id=i.id) as history,
   (select coalesce(jsonb_agg(r.kind order by r.kind),'[]') from public.rose_private_image_references r where r.image_id=i.id and r.removed_at is null) as reference
  from unnest(m[p_offset+1:p_offset+p_limit]) with ordinality p(id,position) join public.rose_private_images i on i.id=p.id) x;
 return jsonb_build_object('total',n,'rows',out,'ids',to_jsonb(m[1:500]));
end $$;

-- Values in use, for the filters, and what happened to every file of every import.
create function public.rose_private_image_overview() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform public.rose_private_image_admin();
 return jsonb_build_object(
  'tags',(select jsonb_object_agg(k,v) from (select t.k,jsonb_agg(distinct t.v) filter(where t.v is not null) as v from public.rose_private_images i
    cross join lateral (values('source',i.tag_source),('look',i.look),('pose',i.pose),('setting',i.setting),('use',i.intended_use)) t(k,v) group by t.k) z),
  'batches',(select coalesce(jsonb_agg(to_jsonb(z) order by z.created_at desc),'[]') from (
    select x.id,b.label,min(coalesce(b.created_at,x.at)) as created_at,b.found,sum(x.saved)::int as saved,sum(x.unfinished)::int as unfinished,
     coalesce(jsonb_array_length(b.duplicates),0) as duplicates,coalesce(b.aside,'[]') as aside,coalesce(b.names_removed,true) as names_removed,coalesce(b.deleted,0)+sum(x.deleting)::int as deleted
    from (select i.batch_id as id,min(i.created_at) as at,count(*) filter(where i.status not in ('uploading','deleting')) as saved,count(*) filter(where i.status='uploading') as unfinished,count(*) filter(where i.status='deleting') as deleting from public.rose_private_images i group by i.batch_id
     union all select q.id,q.created_at,0,0,0 from public.rose_private_image_batches q) x left join public.rose_private_image_batches b on b.id=x.id
    group by x.id,b.id) z),
  -- Deletions that were started and not finished: whole photos, and previews whose file is still there.
  'deleting',(select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'name',i.original_name,'preview_only',i.status<>'deleting') order by i.updated_at),'[]') from public.rose_private_images i
    where i.status='deleting' or i.status<>'uploading' and i.store='none' and i.sha256 in (select split_part(split_part(o.name,'/',3),'.',1) from storage.objects o where o.bucket_id='rose-private-originals')),
  -- Full copies sent for a reference that was never saved, also when their photo has since been deleted.
  'copies',(select coalesce(jsonb_agg(jsonb_build_object('path',c.path,'image_id',c.image_id,'name',i.original_name) order by c.created_at),'[]') from public.rose_private_image_copies c left join public.rose_private_images i on i.id=c.image_id
    where exists(select 1 from storage.objects o where o.bucket_id='rose-executive-assets' and o.name=c.path) and not exists(select 1 from public.rose_exec_assets a where a.object_path=c.path)),
  -- References made directly in Creative Production whose file has the size and type of a photo here. Only the page can
  -- compare the bytes, and it does before showing one.
  'older',(select coalesce(jsonb_agg(jsonb_build_object('asset_id',a.id,'image_id',i.id,'sha256',i.sha256,'name',i.original_name,'subject',i.subject,'kind',a.kind,'file_path',a.object_path,'created_at',a.created_at,'permission',a.source_note,
     'uses',(select coalesce(jsonb_agg(to_jsonb(q)),'[]') from public.rose_private_image_reference_uses(a.id) q)) order by a.created_at),'[]')
    from public.rose_exec_assets a join storage.objects o on o.bucket_id='rose-executive-assets' and o.name=a.object_path join public.rose_private_images i on i.byte_size::text=o.metadata->>'size' and i.media_type=o.metadata->>'mimetype'
    where a.kind<>'campaign_image' and i.status not in ('uploading','deleting') and not exists(select 1 from public.rose_private_image_references r where r.asset_id=a.id)),
  'references',(select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'image_id',r.image_id,'name',i.original_name,'kind',r.kind,'converted',r.converted,'permission',r.permission,'created_at',r.created_at,'linked',r.linked,
     'removed_at',r.removed_at,'removed_reason',r.removed_reason,'file_path',r.file_path,
     'file_kept',exists(select 1 from storage.objects o where o.bucket_id='rose-executive-assets' and o.name=r.file_path),
     'uses',(select coalesce(jsonb_agg(to_jsonb(q)),'[]') from public.rose_private_image_reference_uses(r.asset_id) q)) order by r.removed_at is not null,r.created_at desc),'[]')
    from public.rose_private_image_references r join public.rose_private_images i on i.id=r.image_id));
end $$;

-- What a photo must be to become a reference. Locks it. Internal.
create function public.rose_private_image_reference_ready(p_image uuid,p_kind text) returns public.rose_private_images language plpgsql security definer set search_path='' as $$
declare i public.rose_private_images;
begin
 select * into i from public.rose_private_images x where x.id=p_image for update;
 if not found or i.status in ('uploading','deleting') then raise exception 'Image not found'; end if;
 if p_kind is null or p_kind not in ('likeness','pose') then raise exception 'Choose likeness or pose'; end if;
 if i.status='rejected' then raise exception 'This image was set aside and cannot be a reference'; end if;
 if i.subject is distinct from 'amanda_alone' then raise exception 'Only an image marked "Amanda alone" can be a reference'; end if;
 if i.permission is null or not public.rose_exec_evidence_ok(i.permission) then raise exception 'Write down the permission first, in at least 20 characters'; end if;
 return i;
end $$;

-- Makes one original a reference, in two steps. This one checks the photo, writes down where its copy will go and
-- returns that path. JPEG, PNG and WebP up to 10 MB must be the unchanged original, so the released check for identical
-- files keeps working. HEIC and larger files cannot be stored there, so the page converts them to JPEG.
create function public.rose_private_image_copy_plan(p_image uuid,p_kind text) returns text language plpgsql security definer set search_path='' as $$
declare u uuid:=public.rose_private_image_admin(); i public.rose_private_images; p text;
begin
 i:=public.rose_private_image_reference_ready(p_image,p_kind);
 if exists(select 1 from public.rose_private_image_references x where x.image_id=i.id and x.kind=p_kind and x.removed_at is null and not x.linked) then raise exception 'This image is already a % reference',p_kind; end if;
 delete from public.rose_private_image_copies c where c.created_at<now()-interval '1 day' and not exists(select 1 from storage.objects o where o.bucket_id='rose-executive-assets' and o.name=c.path);
 p:='references/'||gen_random_uuid()||'.'||case when i.media_type in ('image/heic','image/heif') or i.byte_size>10485760 then 'jpeg' else split_part(i.media_type,'/',2) end;
 insert into public.rose_private_image_copies(path,image_id,kind) values(p,i.id,p_kind);
 return p;
end $$;
-- The second step, once the copy is stored. The database compares size and type, not the bytes. Repeating it with the
-- same file returns the same reference.
create function public.rose_private_image_promote(p_image uuid,p_kind text,p_path text) returns uuid language plpgsql security definer set search_path='' as $$
declare u uuid:=public.rose_private_image_admin(); i public.rose_private_images; r public.rose_private_image_references; conv boolean; asset uuid; number uuid:=gen_random_uuid();
begin
 i:=public.rose_private_image_reference_ready(p_image,p_kind);
 select * into r from public.rose_private_image_references x where x.image_id=i.id and x.kind=p_kind and x.removed_at is null and not x.linked;
 if found then
  if r.file_path=p_path then return r.id; end if;
  raise exception 'This image is already a % reference',p_kind;
 end if;
 if not exists(select 1 from public.rose_private_image_copies c where c.path=p_path and c.image_id=i.id and c.kind=p_kind) then raise exception 'This copy was not started here. Start again'; end if;
 conv:=i.media_type in ('image/heic','image/heif') or i.byte_size>10485760;
 -- Waits for a deletion of this file that is already running.
 perform 1 from storage.objects o where o.bucket_id='rose-executive-assets' and o.name=p_path
  and case when conv then o.metadata->>'mimetype'='image/jpeg' else o.metadata->>'mimetype'=i.media_type and o.metadata->>'size'=i.byte_size::text end for share;
 if not found then raise exception 'The private copy does not match this original'; end if;
 asset:=public.rose_exec_register_asset(p_path,p_kind,null,null,'Private library reference '||number||'. Its source and permission are recorded in the Private Image Library.');
 insert into public.rose_private_image_references(id,image_id,asset_id,kind,file_path,converted,permission,created_by) values(number,i.id,asset,p_kind,p_path,conv,i.permission,u) returning * into r;
 delete from public.rose_private_image_copies c where c.path=p_path;
 if i.status='pending' then update public.rose_private_images x set status='accepted',review_note='Chosen as a private '||p_kind||' reference',updated_at=now() where x.id=i.id; end if;
 return r.id;
end $$;

-- Lists a reference made earlier in Creative Production under the photo it shows, so that it can be removed with
-- rose_private_image_reference_remove. The page has compared the bytes; the database compares size and type.
create function public.rose_private_image_reference_link(p_image uuid,p_asset uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare u uuid:=public.rose_private_image_admin(); i public.rose_private_images; a public.rose_exec_assets; found_id uuid;
begin
 select * into i from public.rose_private_images x where x.id=p_image and x.status not in ('uploading','deleting') for update;
 if not found then raise exception 'Image not found'; end if;
 select r.id into found_id from public.rose_private_image_references r where r.asset_id=p_asset and r.image_id=p_image; if found then return found_id; end if;
 select x.* into a from public.rose_exec_assets x join storage.objects o on o.bucket_id='rose-executive-assets' and o.name=x.object_path
  where x.id=p_asset and x.kind in ('likeness','pose') and o.metadata->>'size'=i.byte_size::text and o.metadata->>'mimetype'=i.media_type;
 if not found then raise exception 'This reference does not match this photo'; end if;
 insert into public.rose_private_image_references(image_id,asset_id,kind,file_path,converted,permission,linked,created_by) values(i.id,a.id,a.kind,a.object_path,false,'Made in Creative Production. See its note there.',true,u) returning id into found_id;
 return found_id;
end $$;

-- p_live must name every live campaign that uses the reference, as shown to the administrator. If another one has
-- gone live since, nothing changes and the error says so. Returns the file that can now be deleted through Storage.
create function public.rose_private_image_reference_remove(p_reference uuid,p_reason text,p_live uuid[]) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=public.rose_private_image_admin(); r public.rose_private_image_references; why text:=public.rose_private_image_text(p_reason,500); missing text; live uuid[]; c uuid;
begin
 if why is null or length(why)<10 then raise exception 'Write a reason of at least 10 characters'; end if;
 select * into r from public.rose_private_image_references x where x.id=p_reference;
 if not found then raise exception 'Reference not found'; end if;
 -- Campaigns first, like the released functions: a publication either finishes before this and is counted, or finds
 -- the reference gone.
 perform 1 from public.rose_exec_campaigns x where x.id in (select a.campaign_id from public.rose_exec_assets a where a.reference_id=r.asset_id) order by x.id for update;
 select * into r from public.rose_private_image_references x where x.id=p_reference for update;
 if r.removed_at is not null then return jsonb_build_object('file_path',r.file_path,'taken_down',0); end if;
 select string_agg(q.name,', ') filter(where q.campaign_id<>all(coalesce(p_live,'{}'))),coalesce(array_agg(q.campaign_id),'{}') into missing,live from public.rose_private_image_reference_uses(r.asset_id) q where q.live;
 if missing is not null then raise exception 'This reference is used by a live campaign: %. Refresh, then confirm that it will be taken down',missing; end if;
 update public.rose_exec_releases l set state='down',ended_by=u,end_reason=case l.state when 'live' then 'Its reference photo was removed' else 'Unfinished publication abandoned: its reference photo was removed' end
  where l.state<>'down' and exists(select 1 from public.rose_exec_assets a where a.object_path=l.source_path and a.reference_id=r.asset_id);
 update public.rose_exec_assets a set object_path='revoked/'||a.id where a.id=r.asset_id;
 for c in select q.campaign_id from public.rose_private_image_reference_uses(r.asset_id) q loop
  insert into public.rose_exec_events(campaign_id,event,detail) values(c,'reference_removed','The private '||r.kind||' reference used for this artwork was removed. New artwork, attachment and review are needed.');
 end loop;
 update public.rose_private_image_references x set removed_by=u,removed_at=now(),removed_reason=why where x.id=r.id;
 return jsonb_build_object('file_path',r.file_path,'taken_down',cardinality(live));
end $$;

-- All or nothing for the selection. p_preview_only keeps the record and its tags, and removes only the picture kept here.
-- Returns the files still to delete through Storage and how many photos are unfinished. Call it again after deleting
-- them. Repeating it is safe, and photos that are already gone are ignored.
create function public.rose_private_image_delete(p_ids uuid[],p_preview_only boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=public.rose_private_image_admin(); n integer; files jsonb; gone uuid[]; hashes text[]; imports uuid[];
begin
 if coalesce(cardinality(p_ids),0) not between 1 and 500 or p_preview_only is null then raise exception 'Choose 1 to 500 images'; end if;
 perform 1 from public.rose_private_images i where i.id=any(p_ids) order by i.id for update;
 if exists(select 1 from public.rose_private_images i where i.id=any(p_ids) and i.status='uploading') then raise exception 'An image in this selection is still being uploaded'; end if;
 -- A record without a path no longer protects its file, so the existing storage rule allows deleting it.
 if p_preview_only then
  update public.rose_private_images i set store='none',stored_bytes=0,updated_at=now() where i.id=any(p_ids) and i.store<>'none';
 else
  select count(distinct r.image_id) into n from public.rose_private_image_references r where r.image_id=any(p_ids) and r.removed_at is null;
  if n>0 then raise exception '% in this selection % in use as a reference. Remove the reference first, under "References made here"',n||case n when 1 then ' photo' else ' photos' end,case n when 1 then 'is' else 'are' end; end if;
  insert into public.rose_private_image_deletions(sha256,deleted_by) select i.sha256,u from public.rose_private_images i where i.id=any(p_ids) and i.status<>'deleting' on conflict do nothing;
  delete from public.rose_private_image_history h where h.image_id=any(p_ids);
  update public.rose_private_images i set status='deleting',store='none',stored_bytes=0,batch_note=null,review_note=null,subject=null,permission=null,tag_source=null,look=null,pose=null,setting=null,intended_use=null,
   tagged_by=null,tagged_at=null,updated_at=now() where i.id=any(p_ids) and i.status<>'deleting';
 end if;
 select array_agg(i.sha256) into hashes from public.rose_private_images i where i.id=any(p_ids);
 -- A removed reference, or one that was never saved, may have left its full copy behind. That is a file of this photo too.
 with f as (select i.id,'rose-private-originals' as bucket,p.path from public.rose_private_image_stored_files(hashes) p join public.rose_private_images i on i.sha256=p.sha256
   union select r.image_id,'rose-executive-assets',r.file_path from public.rose_private_image_references r join public.rose_private_images i on i.id=r.image_id and i.status='deleting'
    where r.image_id=any(p_ids) and exists(select 1 from storage.objects o where o.bucket_id='rose-executive-assets' and o.name=r.file_path)
   union select c.image_id,'rose-executive-assets',c.path from public.rose_private_image_copies c join public.rose_private_images i on i.id=c.image_id and i.status='deleting'
    where c.image_id=any(p_ids) and exists(select 1 from storage.objects o where o.bucket_id='rose-executive-assets' and o.name=c.path))
 select coalesce(jsonb_agg(jsonb_build_object('bucket',f.bucket,'path',f.path) order by f.path),'[]'),count(distinct f.id),
  (select array_agg(i.id) from public.rose_private_images i where i.id=any(p_ids) and i.status='deleting' and i.id not in (select g.id from f g)) into files,n,gone from f;
 if gone is not null then
  select array_agg(i.sha256),array_agg(distinct i.batch_id) into hashes,imports from public.rose_private_images i where i.id=any(gone);
  update public.rose_private_image_batches b set deleted=b.deleted+(select count(*) from public.rose_private_images i where i.id=any(gone) and i.batch_id=b.id),
   duplicates=(select coalesce(jsonb_agg(case when e->>'sha256'=any(hashes) then '{"name":"Deleted photo"}'::jsonb else e end order by k),'[]') from jsonb_array_elements(b.duplicates) with ordinality d(e,k))
   where b.id in (select i.batch_id from public.rose_private_images i where i.id=any(gone)) or exists(select 1 from jsonb_array_elements(b.duplicates) e where e->>'sha256'=any(hashes));
  -- Finished artwork points to the asset record of a removed reference, so that row stays. Its note holds only a number,
  -- except for one made in Creative Production.
  update public.rose_exec_assets a set source_note='Photo deleted from the Private Image Library.' where a.id in (select r.asset_id from public.rose_private_image_references r where r.image_id=any(gone) and r.linked);
  update public.rose_private_image_copies c set image_id=null where c.image_id=any(gone);
  delete from public.rose_private_image_references r where r.image_id=any(gone);
  delete from public.rose_private_images i where i.id=any(gone);
  -- When nothing of an import is left, the names of its other files go too.
  update public.rose_private_image_batches b set names_removed=true,duplicates=public.rose_private_image_names_off(b.duplicates),aside=public.rose_private_image_names_off(b.aside)
   where b.id=any(imports) and not exists(select 1 from public.rose_private_images i where i.batch_id=b.id);
 end if;
 return jsonb_build_object('files',files,'left',n);
end $$;

-- Refuses a likeness reference whose photo this library knows, unless it is "Amanda alone" and not set aside, being
-- deleted or unfinished: the same answer as people_ok in rose_private_image_lookup. A reference it does not know passes.
-- Known means: made or listed here, or, for one made in Creative Production, a photo here of the same size and type.
-- The database cannot compare bytes, so of two different pictures of exactly the same size and type, one can answer
-- for the other. That refuses too much, never too little. The lock makes a change of the mark at the same moment
-- finish first, or wait. Internal.
create function public.rose_private_image_reference_check(p_asset uuid) returns void language plpgsql volatile security definer set search_path='' as $$
declare i public.rose_private_images;
begin
 for i in select x.* from public.rose_private_images x where x.id in (
   select r.image_id from public.rose_private_image_references r where r.asset_id=p_asset
   union all select m.id from public.rose_exec_assets a join storage.objects o on o.bucket_id='rose-executive-assets' and o.name=a.object_path
    join public.rose_private_images m on m.byte_size::text=o.metadata->>'size' and m.media_type=o.metadata->>'mimetype'
    where a.id=p_asset and not exists(select 1 from public.rose_private_image_references r where r.asset_id=p_asset)) order by x.id for share of x loop
  if (i.subject='amanda_alone' and i.status in ('pending','accepted')) is not true then
   raise exception 'This likeness reference cannot be used: the Private Image Library does not say that it shows only Amanda, so it might show a child or someone else. Choose another reference. If it shows only Amanda, mark it that way in the library first';
  end if;
 end loop;
end $$;
create function public.rose_private_image_guard() returns trigger language plpgsql volatile security definer set search_path='' as $$
begin
 if tg_table_name='rose_exec_assets' then
  if new.reference_id is not null and (tg_op='INSERT' or new.reference_id is distinct from old.reference_id) then perform public.rose_private_image_reference_check(new.reference_id); end if;
 elsif new.kind='image' and new.status='done' and (tg_op='INSERT' or (new.kind,new.status,new.output,new.campaign_id) is distinct from (old.kind,old.status,old.output,old.campaign_id)) then
  perform public.rose_private_image_reference_check(a.reference_id) from public.rose_exec_assets a where a.id::text=new.output->>'asset_id' and a.reference_id is not null;
 end if;
 return new;
end $$;
-- The name sorts after the released triggers, so their refusals and campaign lock come first.
create trigger rose_private_image_guard before insert or update on public.rose_exec_assets for each row execute function public.rose_private_image_guard();
create trigger rose_private_image_guard before insert or update on public.rose_exec_tasks for each row execute function public.rose_private_image_guard();

do $$ declare f record; begin
 for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in ('rose_private_image_tag','rose_private_image_reference_uses','rose_private_image_browse','rose_private_image_overview','rose_private_image_promote','rose_private_image_reference_remove','rose_private_image_reference_ready','rose_private_image_reference_link','rose_private_image_copy_plan','rose_private_image_delete','rose_private_image_reference_check','rose_private_image_guard') loop
  execute format('revoke all on function %s from public,anon,authenticated,service_role',f.sig);
  if f.sig::text !~ 'reference_(uses|ready|check)|_guard' then execute format('grant execute on function %s to authenticated',f.sig); end if;
 end loop;
end $$;
notify pgrst,'reload schema';
commit;
