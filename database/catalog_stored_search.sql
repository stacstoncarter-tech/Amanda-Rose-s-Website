-- Compute the existing brand and full-text expressions when an offer changes.
-- The catalog views retain their existing columns, permissions and RLS behavior.
-- A change to the legacy brand defaults requires recomputing these stored values.
set local lock_timeout = '3s';

alter table public.shopping_offers
  add column catalog_brand_name text generated always as (
    public.rose_catalog_brand(id, catalog, url)
  ) stored,
  add column catalog_brand_slug text generated always as (
    public.rose_catalog_slug(public.rose_catalog_brand(id, catalog, url))
  ) stored,
  add column catalog_search_document tsvector generated always as (
    to_tsvector('simple', coalesce(name, '') || ' ' || coalesce(description, '') ||
      public.rose_catalog_brand(id, catalog, url))
  ) stored;

create index shopping_offers_catalog_brand_stored_idx on public.shopping_offers
  (catalog_brand_slug, created_at desc, id desc);
create index shopping_offers_catalog_search_stored_idx on public.shopping_offers
  using gin (catalog_search_document);

create or replace view public.rose_offer_catalog with (security_invoker=true) as
select o.id, o.name, o.category, o.url, o.image, o.code, o.description,
 o.featured, o.status, o.expires, o.created_at, o.updated_at, o.brand_logo,
 o.promo_genre, o.publish_at, o.unpublish_at, o.catalog,
 public.rose_catalog_meta(id,catalog) as effective_catalog,
 o.catalog_brand_name as brand_name,
 o.catalog_brand_slug as brand_slug,
 coalesce(nullif(public.rose_catalog_meta(id,catalog)->>'department',''),case when category in ('lifestyle','wellness') then 'home' else category end) as department_id,
 coalesce(public.rose_catalog_meta(id,catalog)->>'shopping_category','') as category_id,
 public.rose_catalog_slug(public.rose_catalog_meta(id,catalog)->>'subcategory') as subcategory_slug,
 coalesce(public.rose_catalog_meta(id,catalog)->'collections','[]'::jsonb) as collection_ids,
 coalesce(public.rose_catalog_meta(id,catalog)->'related_content_ids','[]'::jsonb) as content_ids,
 coalesce(public.rose_catalog_meta(id,catalog)->>'deal_type','') as deal_kind,
 (featured or coalesce(public.rose_catalog_meta(id,catalog)->'collections','[]'::jsonb) ? 'favorites') as in_favorites,
 ((coalesce(public.rose_catalog_meta(id,catalog)->'collections','[]'::jsonb) ? 'shop-my-videos') or jsonb_array_length(coalesce(public.rose_catalog_meta(id,catalog)->'related_content_ids','[]'::jsonb))>0) as in_videos,
 o.catalog_search_document as search_document
from public.shopping_offers o;
-- The replacement indexes cover the original catalog expressions.
-- To reverse, restore the prior rose_offer_catalog definition with its explicit
-- original column list, recreate its expression indexes, then drop the stored columns.
drop index public.shopping_offers_catalog_brand_idx;
drop index public.shopping_offers_catalog_search_idx;

-- Refresh statistics after backfilling stored columns and rebuilding indexes.
analyze public.shopping_offers;
notify pgrst, 'reload schema';
