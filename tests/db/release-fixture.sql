-- Session-local helpers for publication tests, added to gate-fixture.sql. Synthetic metadata only.
create function pg_temp.become(p_who text) returns void language plpgsql as $$ begin
 perform set_config('request.jwt.claim.sub',case p_who when 'one' then '00000000-0000-4000-8000-00000000ad01' when 'two' then '00000000-0000-4000-8000-00000000ad02' when 'stranger' then '00000000-0000-4000-8000-00000000beef' else '' end,false); end $$;
create function pg_temp.must_fail(p_sql text,p_like text) returns void language plpgsql as $$
declare m text; begin
 begin execute p_sql; exception when others then m:=sqlerrm; end;
 if m is null then raise exception 'Accepted but should fail: %',p_sql; end if;
 if m not ilike p_like then raise exception 'Wrong rejection "%" for %',m,p_sql; end if; end $$;
-- An approved campaign on a published product, with realistic Storage metadata. Returns the campaign.
create function pg_temp.approved(p_name text,p_type text default 'ai') returns uuid language plpgsql as $$ declare c uuid; begin
 c:=pg_temp.make(p_name,p_type);
 update storage.objects set metadata=jsonb_build_object('eTag','"'||md5(name)||'"','size',68,'mimetype','image/png') where bucket_id='rose-executive-assets';
 perform pg_temp.review(c);
 update public.shopping_offers set status='published' where id=(select product_id from public.rose_exec_campaigns where id=c);
 return c; end $$;
create function pg_temp.fp(p_c uuid) returns text language sql as $$ select public.rose_exec_publication_status(p_c)->>'fingerprint' $$;
create function pg_temp.site(p_c uuid) returns text language sql as $$ select public.rose_exec_publication_status(p_c)->'publication'->>'state' $$;
create function pg_temp.product(p_c uuid) returns uuid language sql as $$ select product_id from public.rose_exec_campaigns where id=p_c $$;
create function pg_temp.dist(p_c uuid) returns text language sql as $$ select status from public.rose_exec_tasks where campaign_id=p_c and kind='distribution' $$;
-- What Storage records for a finished upload of the reviewed bytes.
create function pg_temp.upload(p_plan jsonb,p_etag text default null) returns void language sql as $$
 insert into storage.objects(bucket_id,name,metadata) select 'rose-campaign-public',p_plan->>'public_path',jsonb_build_object('eTag',coalesce(p_etag,(select etag from public.rose_exec_releases where id=(p_plan->>'release_id')::uuid)),'size',(p_plan->>'size')::int,'mimetype',p_plan->>'mimetype') $$;
create function pg_temp.publish(p_c uuid) returns jsonb language plpgsql as $$ declare j jsonb; begin
 j:=public.rose_exec_release_prepare(p_c,pg_temp.fp(p_c)); if j->>'state'='preparing' then perform pg_temp.upload(j); end if;
 return public.rose_exec_release_publish((j->>'release_id')::uuid,pg_temp.fp(p_c)); end $$;
