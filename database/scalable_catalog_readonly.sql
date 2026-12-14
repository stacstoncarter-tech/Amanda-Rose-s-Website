-- Supabase default privileges may grant write privileges when a view is created.
-- These catalog views are read models only; writes continue through shopping_offers RLS.
revoke all on public.rose_offer_catalog,public.rose_public_catalog from public,anon,authenticated;
grant select on public.rose_offer_catalog,public.rose_public_catalog to anon,authenticated;
notify pgrst,'reload schema';
