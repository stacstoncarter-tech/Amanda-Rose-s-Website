-- Additive catalog read models. Existing rows, publication state and RLS policies are preserved.
-- Rollback frontend first; these read-only objects can remain in place.
create or replace function public.rose_catalog_meta(p_id uuid, p_catalog jsonb)
returns jsonb language sql immutable security invoker set search_path = '' as $$
 select coalesce('{"3270fd21-b412-465b-a543-f9b2545cd40e": {"brand": "Aerie", "department": "fashion", "shopping_category": "clothing", "subcategory": "Activewear"}, "2d6768b5-50ad-47d6-99f5-692b9b99533f": {"brand": "Fashion Nova", "department": "fashion", "shopping_category": "clothing", "subcategory": "Dresses"}, "4010be9b-2a90-4403-a6ff-15a95c6e64c2": {"brand": "Amazon", "department": "fashion", "shopping_category": "clothing", "subcategory": "Tops"}, "8a223993-ef81-450f-8491-6347c378a369": {"brand": "Halara", "department": "fashion", "shopping_category": "clothing", "subcategory": "Activewear"}, "a356c666-c827-453c-baa4-f3b7a36a99ed": {"brand": "Fashion Nova", "department": "fashion", "shopping_category": "clothing", "subcategory": "Outerwear"}, "fd846dc5-7894-445e-974e-815f26ca29c2": {"brand": "Fashion Nova", "department": "fashion", "shopping_category": "clothing", "subcategory": "Outerwear"}, "98219731-781e-41a7-9926-a44012d71bd6": {"brand": "Aerie", "department": "fashion", "shopping_category": "intimates-lounge", "subcategory": "Bras"}, "b2af4f27-2260-4e76-a0db-5201e4609c54": {"brand": "Fashion Nova", "department": "fashion", "shopping_category": "clothing", "subcategory": "Outerwear"}, "e26d6843-6546-4e2b-b659-ceffc0d12f4e": {"brand": "Beekeepers Naturals"}, "207b4b36-441f-495c-8967-62361bdd216d": {"brand": "Wild"}, "f042920c-9333-4388-9621-192b9e41ecb2": {"brand": "Kitsch"}, "eeb9d0f8-4bc2-4133-8138-289366acd22f": {"brand": "Cured Nutrition"}}'::jsonb -> p_id::text, '{}'::jsonb) || coalesce(p_catalog,'{}'::jsonb);
$$;
create or replace function public.rose_catalog_slug(p_text text)
returns text language sql immutable security invoker set search_path = '' as $$
 select trim(both '-' from regexp_replace(regexp_replace(normalize(lower(coalesce(p_text,'')),NFD),'[̀-ͯ]','','g'),'[^a-z0-9]+','-','g'));
$$;
create or replace function public.rose_catalog_brand(p_id uuid,p_catalog jsonb,p_url text)
returns text language sql immutable security invoker set search_path = '' as $$
 select coalesce(nullif(btrim(public.rose_catalog_meta(p_id,p_catalog)->>'brand'),''),regexp_replace(split_part(split_part(lower(p_url),'://',2),'/',1),'^www\.',''));
$$;
create or replace function public.rose_product_identity(p_url text)
returns text language sql immutable security invoker set search_path = '' as $$
 select regexp_replace(regexp_replace(split_part(split_part(coalesce(p_url,''),'#',1),'?',1),'^https?://(www\.)?','','i'),'/$','');
$$;
-- Both views enforce the querying role's existing row policies.
create or replace view public.rose_offer_catalog with (security_invoker=true) as
select o.*,
 public.rose_catalog_meta(id,catalog) as effective_catalog,
 public.rose_catalog_brand(id,catalog,url) as brand_name,
 public.rose_catalog_slug(public.rose_catalog_brand(id,catalog,url)) as brand_slug,
 coalesce(nullif(public.rose_catalog_meta(id,catalog)->>'department',''),case when category in ('lifestyle','wellness') then 'home' else category end) as department_id,
 coalesce(public.rose_catalog_meta(id,catalog)->>'shopping_category','') as category_id,
 public.rose_catalog_slug(public.rose_catalog_meta(id,catalog)->>'subcategory') as subcategory_slug,
 coalesce(public.rose_catalog_meta(id,catalog)->'collections','[]'::jsonb) as collection_ids,
 coalesce(public.rose_catalog_meta(id,catalog)->'related_content_ids','[]'::jsonb) as content_ids,
 coalesce(public.rose_catalog_meta(id,catalog)->>'deal_type','') as deal_kind,
 (featured or coalesce(public.rose_catalog_meta(id,catalog)->'collections','[]'::jsonb) ? 'favorites') as in_favorites,
 ((coalesce(public.rose_catalog_meta(id,catalog)->'collections','[]'::jsonb) ? 'shop-my-videos') or jsonb_array_length(coalesce(public.rose_catalog_meta(id,catalog)->'related_content_ids','[]'::jsonb))>0) as in_videos,
 to_tsvector('simple',coalesce(name,'')||' '||coalesce(description,'')||' '||public.rose_catalog_brand(id,catalog,url)) as search_document
from public.shopping_offers o;
create or replace view public.rose_public_catalog with (security_invoker=true) as
select * from public.rose_offer_catalog
where status='published' and (publish_at is null or publish_at<=now())
 and (unpublish_at is null or unpublish_at>now()) and (expires is null or expires>=current_date)
 and length(name)>0 and url ~* '^https?://';
-- SELECT only. Anonymous callers remain restricted by shopping_offers RLS.
grant select on public.rose_offer_catalog,public.rose_public_catalog to anon,authenticated;
create index if not exists shopping_offers_catalog_order_idx on public.shopping_offers (status,created_at desc,id desc);
create index if not exists shopping_offers_catalog_brand_idx on public.shopping_offers (public.rose_catalog_slug(public.rose_catalog_brand(id,catalog,url)),created_at desc,id desc);
create index if not exists shopping_offers_catalog_name_idx on public.shopping_offers (name,id);
create index if not exists shopping_offers_catalog_meta_idx on public.shopping_offers using gin (catalog jsonb_path_ops);
create index if not exists shopping_offers_catalog_search_idx on public.shopping_offers using gin (to_tsvector('simple',coalesce(name,'')||' '||coalesce(description,'')||' '||public.rose_catalog_brand(id,catalog,url)));
create index if not exists shopping_offers_identity_idx on public.shopping_offers (public.rose_product_identity(url));
-- Read-only, security-invoker aggregate: never returns drafts to anonymous users.
create or replace function public.rose_catalog_brands(p_search text default '',p_offset integer default 0,p_limit integer default 50)
returns table(brand_slug text,brand_name text,brand_logo text,find_count bigint,total_count bigint)
language sql stable security invoker set search_path = '' as $$
 with brands as (
 select c.brand_slug,min(c.brand_name) as brand_name,max(nullif(c.brand_logo,'')) as brand_logo,count(*) as find_count
 from public.rose_public_catalog c
 where c.brand_name ilike '%'||left(coalesce(p_search,''),100)||'%'
 group by c.brand_slug
 ) select b.*,count(*) over() as total_count from brands b
 order by b.brand_name,b.brand_slug offset greatest(p_offset,0) limit least(greatest(p_limit,1),100);
$$;
-- Admin duplicate lookup uses the same canonical URL identity and existing RLS.
create or replace function public.rose_find_offer_url(p_url text)
returns setof public.shopping_offers language sql stable security invoker set search_path = '' as $$
 select o.* from public.shopping_offers o
 where exists(select 1 from public.shop_admins a where a.user_id=(select auth.uid()))
 and public.rose_product_identity(o.url)=public.rose_product_identity(p_url)
 order by o.created_at,o.id limit 1;
$$;
revoke execute on function public.rose_find_offer_url(text) from public,anon;
grant execute on function public.rose_find_offer_url(text) to authenticated;
grant execute on function public.rose_catalog_meta(uuid,jsonb),public.rose_catalog_slug(text),public.rose_catalog_brand(uuid,jsonb,text),public.rose_product_identity(text),public.rose_catalog_brands(text,integer,integer) to anon,authenticated;
notify pgrst,'reload schema';
