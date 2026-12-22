-- Session-local helpers for gate tests: synthetic campaign with complete evidence, approval, assertions.
create function pg_temp.make(p_name text) returns uuid language plpgsql as $$
declare p uuid; c uuid; r uuid; a uuid; f1 text; f2 text; begin
 insert into public.shopping_offers(name,category,url,image,description,status) values(p_name,'fashion','https://example.com/'||gen_random_uuid(),'https://example.com/i.png','QA only','draft') returning id into p;
 c:=public.rose_exec_enqueue(p); perform public.rose_exec_tick();
 f1:='references/'||gen_random_uuid()||'.png'; f2:='campaigns/'||c||'/'||gen_random_uuid()||'.png';
 insert into storage.objects(bucket_id,name,metadata) values('rose-executive-assets',f1,'{"eTag":"r"}'),('rose-executive-assets',f2,'{"eTag":"a"}');
 r:=public.rose_exec_register_asset(f1,'likeness',null,null,'Synthetic likeness authorization');
 a:=public.rose_exec_register_asset(f2,'campaign_image',c,r,'Synthetic artwork provenance');
 perform public.rose_exec_attach_asset(c,a,'Synthetic visual inspection only');
 perform public.rose_exec_attach_affiliate(c,'https://go.shopmy.us/p/TEST-FIXTURE','Synthetic attribution; never a live link');
 return c; end $$;
create function pg_temp.review(p_c uuid,p_decision text default 'approved',p_note text default 'Synthetic combined review evidence only') returns jsonb language plpgsql as $$ begin
 return public.rose_exec_review_campaign(p_c,public.rose_exec_publication_status(p_c)->>'fingerprint',p_decision,
  '{"product_accuracy":true,"authorized_likeness":true,"claims_and_disclosure":true,"affiliate_attribution":true}',p_note); end $$;
create function pg_temp.live(p_c uuid) returns boolean language sql as $$ select (public.rose_exec_publication_status(p_c)->>'ready')::boolean $$;
create function pg_temp.label(p_c uuid) returns text language sql as $$ select status from public.rose_exec_campaigns where id=p_c $$;
create function pg_temp.want(p_ok boolean,p_what text) returns void language plpgsql as $$ begin if p_ok is not true then raise exception '%',p_what; end if; end $$;
