-- Proposed additive change. Apply only after inspecting existing columns, RLS and grants.
-- Uses the existing shopping_offers row permissions; no policy or grant changes.
begin;
alter table public.shopping_offers add column if not exists catalog jsonb;
alter table public.shopping_offers add constraint shopping_catalog_object
  check (catalog is null or jsonb_typeof(catalog) = 'object');
notify pgrst, 'reload schema';
commit;
-- Recovery: leave the nullable column unused and roll back the application deployment.
-- No existing records are rewritten. Do not drop the column after admins have saved data.
