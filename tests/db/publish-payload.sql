-- N1: replays what the real Shop Manager form saves when each kind of product is published.
-- Payloads come from tests/editor-publish-payload.cjs. Run from the repository root. Rolls back.
begin;
\ir gate-fixture.sql
\set fx `cat tests/fixtures/editor-publish.json`
select set_config('rose_qa.fx',:'fx',true) \g /dev/null
create function pg_temp.draft(p_kind text) returns uuid language plpgsql as $$ declare d jsonb:=current_setting('rose_qa.fx')::jsonb->'drafts'->p_kind; o public.shopping_offers; m jsonb; begin
 if p_kind='mobile' then
  -- The real capture function creates this row, and must still produce the columns the form was tested with.
  m:=public.rose_exec_capture_mobile(jsonb_build_object('name',d->>'name','url',d->>'url','brand',d->'catalog'->>'brand','price',d->'catalog'->>'imported_price','currency',d->'catalog'->>'imported_currency','source','safari_share'),'fashion');
  select * into o from public.shopping_offers where id=(m->>'product_id')::uuid;
  perform pg_temp.want((to_jsonb(o)-array['id','created_at','updated_at','catalog','catalog_brand_name','catalog_brand_slug','catalog_search_document'])=d-'catalog' and o.catalog-'import_price_checked_at'=(d->'catalog')-'import_price_checked_at','capture columns differ from fixture: '||to_jsonb(o)::text);
  return o.id;
 end if;
 insert into public.shopping_offers(name,category,url,image,brand_logo,code,description,status,featured,promo_genre,catalog)
  select n.name,n.category,n.url,n.image,n.brand_logo,n.code,n.description,n.status,n.featured,n.promo_genre,nullif(n.catalog,'null'::jsonb) from jsonb_populate_record(null::public.shopping_offers,d) n returning * into o;
 return o.id; end $$;
create function pg_temp.publish(p uuid,p_kind text,p_bump boolean) returns void language sql as $$
 update public.shopping_offers o set (name,category,url,image,brand_logo,code,description,status,featured,expires,publish_at,unpublish_at,catalog)=
  (select n.name,n.category,n.url,n.image,n.brand_logo,n.code,n.description,n.status,n.featured,n.expires,n.publish_at,n.unpublish_at,n.catalog from jsonb_populate_record(o,current_setting('rose_qa.fx')::jsonb->'publish'->p_kind) n),
  updated_at=case when p_bump then clock_timestamp()+interval '1 second' else o.updated_at end where id=p $$;
select pg_temp.run('N1 '||k||' publish'||case when b then ' (updated_at bumped)' else '' end||' keeps approval and is releasable',format($t$do $x$ declare p uuid:=pg_temp.draft(%L); c uuid:=pg_temp.fill(p); begin
 perform pg_temp.review(c); perform pg_temp.publish(p,%L,%L); perform pg_temp.want(pg_temp.live(c),'approval dropped'); perform public.rose_exec_tick(); perform public.rose_exec_tick();
 perform pg_temp.want(pg_temp.live(c) and pg_temp.label(c)='ready','worker dropped approval'); perform pg_temp.want((public.rose_exec_publication_status(c)->>'releasable')::boolean,'not releasable');
 -- Pressing "Assign to executive" or capturing again must not discard evidence either.
 perform public.rose_exec_enqueue(p); perform pg_temp.want(pg_temp.live(c),'reassigning discarded evidence');
 update public.shopping_offers set name='changed' where id=p; perform pg_temp.want(not pg_temp.live(c),'real change kept approval');
end $x$$t$,k,k,b)) from unnest(array['mobile','batch','legacy','manual']) k, unnest(array[false,true]) b;
select pg_temp.run('N1 '||k||' published midway keeps artwork and can be finished',format($t$do $x$ declare p uuid:=pg_temp.draft(%L); c uuid:=pg_temp.fill(p,false); begin
 perform pg_temp.publish(p,%L,true); perform public.rose_exec_tick(); perform public.rose_exec_tick();
 perform pg_temp.want((select status from public.rose_exec_tasks where campaign_id=c and kind='image')='done','worker wiped artwork');
 perform public.rose_exec_attach_affiliate(c,'https://go.shopmy.us/p/TEST-FIXTURE','Synthetic attribution; never a live link'); perform public.rose_exec_tick();
 -- The same registered image can be attached again without another upload.
 perform public.rose_exec_attach_asset(c,(select id from public.rose_exec_assets where campaign_id=c),'Synthetic second inspection only');
 perform pg_temp.review(c); perform pg_temp.want((public.rose_exec_publication_status(c)->>'releasable')::boolean,'cannot finish');
end $x$$t$,k,k)) from unnest(array['mobile','batch','legacy','manual']) k;
-- The form dates an undated price on publish, and the storefront then starts showing that price.
select pg_temp.run('Price date: undated publish starts showing a price and needs a new review',$t$do $x$ declare p uuid:=pg_temp.draft('undated'); c uuid:=pg_temp.fill(p); begin
 perform pg_temp.review(c); perform pg_temp.publish(p,'undated',false); perform pg_temp.want(not pg_temp.live(c),'approval survived a newly visible price');
 perform public.rose_exec_tick(); perform pg_temp.fill(p); perform pg_temp.review(c); perform pg_temp.want((public.rose_exec_publication_status(c)->>'releasable')::boolean,'cannot finish');
end $x$$t$);
select case when problem is null then 'PASS: ' else 'FAIL: ' end||name||coalesce(' -> '||problem,'') from result order by id;
do $$ begin if exists(select 1 from result where problem is not null) then raise exception 'Publish payload checks failed'; end if; end $$;
rollback;
