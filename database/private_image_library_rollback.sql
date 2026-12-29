-- Removes the Reference Librarian. Run it before private_image_intake_rollback.sql.
-- LOST: every tag, permission note and record of which original a reference came from. Export them first.
-- KEPT: imported images, and the campaign system's own records with their source notes.
-- Refuses while a reference made here is still in use: remove it on the page first, so that nothing stays usable
-- without the record of its permission.
begin;
set local lock_timeout='3s';
do $$ begin
 if exists(select 1 from public.rose_private_image_references where removed_at is null) then raise exception 'References are still in use; rollback refused'; end if;
 if exists(select 1 from public.rose_private_images where status='deleting') then raise exception 'A deletion has not finished; rollback refused'; end if;
 if exists(select 1 from public.rose_private_image_copies c join storage.objects o on o.bucket_id='rose-executive-assets' and o.name=c.path) then raise exception 'A copy for a reference was never finished; delete it on the page first'; end if;
end $$;
drop trigger rose_private_image_guard on public.rose_exec_assets;
drop trigger rose_private_image_guard on public.rose_exec_tasks;
drop function public.rose_private_image_guard(),public.rose_private_image_reference_check(uuid);
drop function public.rose_private_image_tag(uuid[],jsonb,boolean),public.rose_private_image_browse(jsonb,integer,integer),public.rose_private_image_overview(),
 public.rose_private_image_promote(uuid,text,text),public.rose_private_image_reference_remove(uuid,text,uuid[]),public.rose_private_image_reference_uses(uuid),public.rose_private_image_delete(uuid[],boolean),
 public.rose_private_image_copy_plan(uuid,text),public.rose_private_image_reference_ready(uuid,text),public.rose_private_image_reference_link(uuid,uuid);
drop table public.rose_private_image_references,public.rose_private_image_copies,public.rose_private_image_history;
drop index public.rose_private_images_created_idx;
alter table public.rose_private_images drop column subject,drop column permission,drop column tag_source,drop column look,drop column pose,drop column setting,drop column intended_use,drop column tagged_by,drop column tagged_at;
notify pgrst,'reload schema';
commit;
