-- Session-local helpers for gate tests: synthetic campaign with complete evidence, approval, assertions.
create function pg_temp.fill(p uuid,p_affiliate boolean default true,p_type text default 'ai') returns uuid language plpgsql as $$
declare c uuid; r uuid; a uuid; f1 text; f2 text; begin
 c:=public.rose_exec_enqueue(p); perform public.rose_exec_tick();
 f1:='references/'||gen_random_uuid()||'.png'; f2:='campaigns/'||c||'/'||gen_random_uuid()||'.png';
 insert into storage.objects(bucket_id,name,metadata) values('rose-executive-assets',f1,'{"eTag":"r"}'),('rose-executive-assets',f2,'{"eTag":"a"}');
 r:=public.rose_exec_register_asset(f1,'likeness',null,null,'Synthetic likeness authorization');
 a:=public.rose_exec_register_asset(f2,'campaign_image',c,r,'Synthetic artwork provenance');
 if p_type is not null then perform public.rose_exec_set_image_type(a,p_type); end if;
 perform public.rose_exec_attach_asset(c,a,'Synthetic visual inspection only');
 if p_affiliate then perform public.rose_exec_attach_affiliate(c,'https://go.shopmy.us/p/TEST-FIXTURE','Synthetic attribution; never a live link'); end if;
 return c; end $$;
create function pg_temp.make(p_name text,p_type text default 'ai') returns uuid language plpgsql as $$ declare p uuid; begin
 insert into public.shopping_offers(name,category,url,image,description,status) values(p_name,'fashion','https://example.com/'||gen_random_uuid(),'https://example.com/i.png','QA only','draft') returning id into p;
 return pg_temp.fill(p,true,p_type); end $$;
create function pg_temp.review(p_c uuid,p_decision text default 'approved',p_note text default 'Synthetic combined review evidence only') returns jsonb language plpgsql as $$ begin
 return public.rose_exec_review_campaign(p_c,public.rose_exec_publication_status(p_c)->>'fingerprint',p_decision,
  '{"product_accuracy":true,"authorized_likeness":true,"image_type":true,"claims_and_disclosure":true,"affiliate_attribution":true}',p_note); end $$;
create function pg_temp.live(p_c uuid) returns boolean language sql as $$ select (public.rose_exec_publication_status(p_c)->>'ready')::boolean $$;
create function pg_temp.label(p_c uuid) returns text language sql as $$ select status from public.rose_exec_campaigns where id=p_c $$;
create function pg_temp.want(p_ok boolean,p_what text) returns void language plpgsql as $$ begin if p_ok is not true then raise exception '%',p_what; end if; end $$;
create temp table result(id serial,name text,problem text);
-- Runs one check as the first administrator in its own savepoint and records the outcome.
create function pg_temp.run(p_name text,p_sql text) returns void language plpgsql as $$ declare m text; begin
 begin
  perform set_config('request.jwt.claim.sub',(select user_id::text from public.shop_admins order by user_id limit 1),true);
  execute p_sql; raise exception 'undo' using errcode='P0099';
 exception when sqlstate 'P0099' then m:=null; when others then m:=sqlerrm; end;
 insert into result(name,problem) values(p_name,m); end $$;
