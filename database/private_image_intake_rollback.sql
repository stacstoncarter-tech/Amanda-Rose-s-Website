-- Refuses to run while any image record or stored original exists. Export and remove those deliberately first.
begin;
do $$ begin
 if exists(select 1 from public.rose_private_images) or exists(select 1 from storage.objects where bucket_id='rose-private-originals') then
  raise exception 'Private originals exist; rollback refused';
 end if;
end $$;
drop policy rose_private_originals_read on storage.objects;
drop policy rose_private_originals_insert on storage.objects;
drop policy rose_private_originals_delete_unfinished on storage.objects;
drop function public.rose_private_image_review(uuid,text,text),public.rose_private_image_complete(text),
 public.rose_private_image_reserve(text,bigint,text,text,uuid,text,text),public.rose_private_image_usage(),
 public.rose_private_image_lookup(text[]),public.rose_private_image_admin();
drop table public.rose_private_images,public.rose_private_image_settings;
-- Supabase blocks direct bucket deletion on some versions; if so, delete the empty bucket in the dashboard.
delete from storage.buckets where id='rose-private-originals';
commit;
