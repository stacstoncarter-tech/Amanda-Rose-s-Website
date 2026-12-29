-- The empty rose-private-originals bucket is left in place, because Supabase Storage blocks SQL deletes from its
-- tables. Remove it in the Storage dashboard or with the Storage API (DELETE /storage/v1/bucket/rose-private-originals).
-- Leaving it is harmless: it stays private with no access policies, and reapplying the migration reuses it.
-- Refuses to run while any image record or stored original exists. Export and remove those deliberately first.
-- LOST: the marks of deleted photos. After a new install, importing such a photo again is not questioned.
-- If it stops with 'lock timeout', nothing was changed: run it again.
begin;
set local lock_timeout='3s';
do $$ begin
 if exists(select 1 from public.rose_private_images) or exists(select 1 from storage.objects where bucket_id='rose-private-originals') then
  raise exception 'Private originals exist; rollback refused';
 end if;
end $$;
drop policy rose_private_originals_read on storage.objects;
drop policy rose_private_originals_insert on storage.objects;
drop policy rose_private_originals_delete on storage.objects;
drop function public.rose_private_image_review(uuid,text,text),public.rose_private_image_batch(uuid,text,integer,jsonb,jsonb),public.rose_private_image_batch_forget(uuid),public.rose_private_image_names_off(jsonb),public.rose_private_image_complete(text),public.rose_private_image_release(text),
 public.rose_private_image_reserve(text,bigint,text,text,uuid,text,text,text,bigint,boolean),public.rose_private_image_usage(),
 public.rose_private_image_lookup(text[]),
 public.rose_private_image_leftovers(),public.rose_private_image_used(),public.rose_private_image_may_add(text,text,text),public.rose_private_image_may_delete(text,text),public.rose_private_image_stored_files(text[]),public.rose_private_image_stored(public.rose_private_images),public.rose_private_image_admin(),
 public.rose_private_image_text(text,integer),public.rose_private_image_has_link(text);
drop table public.rose_private_image_deletions,public.rose_private_image_batches,public.rose_private_images,public.rose_private_image_settings;
notify pgrst,'reload schema';
commit;
