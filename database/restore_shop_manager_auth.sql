-- Restore the previous administrator-only write and draft-read rules.
drop policy if exists "temporary open offers read" on public.shopping_offers;
drop policy if exists "temporary open offers insert" on public.shopping_offers;
drop policy if exists "temporary open offers update" on public.shopping_offers;
drop policy if exists "temporary open offers delete" on public.shopping_offers;
create or replace function public.rose_find_offer_url(p_url text)
returns setof public.shopping_offers language sql stable security invoker set search_path = '' as $$
 select o.* from public.shopping_offers o
 where exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid()))
 and public.rose_product_identity(o.url)=public.rose_product_identity(p_url)
 order by o.created_at,o.id limit 1;
$$;
revoke execute on function public.rose_find_offer_url(text) from anon;
notify pgrst,'reload schema';
