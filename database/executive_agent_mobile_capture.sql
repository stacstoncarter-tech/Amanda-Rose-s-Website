-- Mobile capture uses the existing catalog and executive queue in one transaction.
-- No public publication, credentials, or new access grants to anonymous users.
begin;
create or replace function public.rose_exec_capture_mobile(p_capture jsonb,p_category text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 p public.shopping_offers; c uuid; reused boolean:=false; url text; name text; image text; logo text;
 brand text; descr text; price text; currency text; identity text; capture_source text; catalog jsonb;
begin
 perform public.rose_exec_assert_admin();
 if p_capture is null or jsonb_typeof(p_capture)<>'object' or octet_length(p_capture::text)>24000 then raise exception 'Invalid capture payload'; end if;
 url:=trim(coalesce(p_capture->>'url',''));
 name:=trim(coalesce(p_capture->>'name',''));
 image:=trim(coalesce(p_capture->>'image',''));
 logo:=trim(coalesce(p_capture->>'brand_logo',''));
 brand:=trim(coalesce(p_capture->>'brand',''));
 descr:=trim(coalesce(p_capture->>'description',''));
 price:=trim(coalesce(p_capture->>'price',''));
 currency:=trim(coalesce(p_capture->>'currency',''));
 capture_source:=p_capture->>'source';
 if p_category is null or p_category not in ('beauty','fashion','mom') then raise exception 'Choose a product category'; end if;
 if length(url)>4096 or url !~* '^https://[^/?#[:space:]@]+([/?#][^[:space:]]*)?$' then raise exception 'An HTTPS retailer URL without credentials is required'; end if;
 if length(name)>100 or length(brand)>100 or length(descr)>350 then raise exception 'Product detail is too long'; end if;
 if image<>'' and (length(image)>4096 or image !~* '^https://[^/?#[:space:]@]+([/?#][^[:space:]]*)?$') then raise exception 'Invalid image URL'; end if;
 if logo<>'' and (length(logo)>4096 or logo !~* '^https://[^/?#[:space:]@]+([/?#][^[:space:]]*)?$') then raise exception 'Invalid logo URL'; end if;
 if price<>'' and (price !~ '^[0-9]{1,8}([.][0-9]{1,2})?$' or currency !~ '^[A-Z]{3}$') then raise exception 'Invalid price and currency'; end if;
 if capture_source is null or capture_source not in ('safari_share','mobile_link') then raise exception 'Unknown capture source'; end if;
 identity:=public.rose_product_identity(url);
 if coalesce(identity,'')='' then raise exception 'Invalid product identity'; end if;
 -- Serialize concurrent mobile captures of the same catalog identity.
 perform pg_advisory_xact_lock(hashtextextended('rose-mobile:'||identity,0));
 select * into p from public.shopping_offers o where o.category<>'codes' and public.rose_product_identity(o.url)=identity order by o.created_at,o.id limit 1;
 if found then
  reused:=true;
 else
  if name='' then raise exception 'Enter the product name'; end if;
  catalog:=jsonb_build_object('capture_channel',capture_source,'imported_price',nullif(price,''),'imported_currency',case when price<>'' then currency else null end,'import_price_checked_at',case when price<>'' then now() else null end);
  if brand<>'' then catalog:=catalog||jsonb_build_object('brand',brand); end if;
  insert into public.shopping_offers(name,category,url,image,brand_logo,description,status,featured,catalog)
  values(name,p_category,url,image,logo,descr,'draft',false,catalog) returning * into p;
 end if;
 c:=public.rose_exec_enqueue(p.id);
 if c is null then raise exception 'Campaign queue failed'; end if;
 if not reused then
  insert into public.rose_exec_events(campaign_id,event,detail) values(c,'mobile_capture_saved','New draft captured by the signed-in mobile administrator.');
 end if;
 return jsonb_build_object('product_id',p.id,'campaign_id',c,'product_name',p.name,'product_status',p.status,'reused',reused);
end $$;
revoke all on function public.rose_exec_capture_mobile(jsonb,text) from public,anon,authenticated;
grant execute on function public.rose_exec_capture_mobile(jsonb,text) to authenticated,service_role;
commit;
