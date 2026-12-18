-- TEMPORARY development access requested by the site owner.
-- WARNING: anyone with the public Supabase key can read draft offers and create,
-- edit, publish, or delete shopping_offers until rollback is applied.
-- Apply only alongside the open-manager frontend release.
create policy "temporary open offers read" on public.shopping_offers
 for select to anon using (true);
create policy "temporary open offers insert" on public.shopping_offers
 for insert to anon with check (true);
create policy "temporary open offers update" on public.shopping_offers
 for update to anon using (true) with check (true);
create policy "temporary open offers delete" on public.shopping_offers
 for delete to anon using (true);
create or replace function public.rose_find_offer_url(p_url text)
returns setof public.shopping_offers language sql stable security invoker set search_path = '' as $$
 select o.* from public.shopping_offers o
 where public.rose_product_identity(o.url)=public.rose_product_identity(p_url)
 order by o.created_at,o.id limit 1;
$$;
grant execute on function public.rose_find_offer_url(text) to anon;
notify pgrst,'reload schema';
