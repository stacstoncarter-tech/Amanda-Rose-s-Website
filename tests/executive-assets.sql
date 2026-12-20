-- Run only in an explicit rollback transaction. These are synthetic Storage metadata fixtures,
-- not actual uploaded image bytes; browser mocks separately exercise binary file upload.
begin;
select set_config('request.jwt.claim.sub',(select user_id::text from public.shop_admins limit 1),true);
do $$
declare p uuid; c uuid;
begin
 insert into public.shopping_offers(name,category,url,image,description,status)
 values('EXEC ASSET QA disposable garment','fashion','https://example.com/asset-qa','https://example.com/asset.png','QA only','draft') returning id into p;
 c:=public.rose_exec_enqueue(p);
 perform set_config('rose_qa.c',c::text,true);
 perform set_config('rose_qa.p',p::text,true);
 insert into storage.objects(bucket_id,name,metadata) values
 ('rose-executive-assets','references/00000000-0000-4000-8000-000000000001.png','{"mimetype":"image/png","size":68}'),
 ('rose-executive-assets','campaigns/'||c::text||'/00000000-0000-4000-8000-000000000002.png','{"mimetype":"image/png","size":68}');
end $$;
set local role authenticated;
do $$
declare c uuid:=current_setting('rose_qa.c')::uuid; p uuid:=current_setting('rose_qa.p')::uuid; r uuid; a uuid; path text:='campaigns/'||current_setting('rose_qa.c')||'/00000000-0000-4000-8000-000000000002.png';
begin
 perform public.rose_exec_assert_admin();
 if (select count(*) from storage.objects where bucket_id='rose-executive-assets' and (name like 'references/00000000-%' or name=path))<>2 then raise exception 'Authorized storage read failed'; end if;
 begin
  perform public.rose_exec_register_asset('references/00000000-0000-4000-8000-000000000099.png','likeness',null,null,'Synthetic missing-file test fixture');
  raise exception 'Missing upload accepted' using errcode='P0002';
 exception when raise_exception then null;
 end;
 r:=public.rose_exec_register_asset('references/00000000-0000-4000-8000-000000000001.png','likeness',null,null,'Synthetic authorization fixture only');
 if r<>public.rose_exec_register_asset('references/00000000-0000-4000-8000-000000000001.png','likeness',null,null,'Synthetic authorization fixture only') then raise exception 'Retry was not idempotent'; end if;
 a:=public.rose_exec_register_asset(path,'campaign_image',c,r,'Synthetic campaign image provenance');
 if (select status from public.rose_exec_tasks where campaign_id=c and kind='image')='done' then raise exception 'Upload alone completed image'; end if;
 perform public.rose_exec_attach_asset(c,a,'Synthetic visual inspection test only');
 if (select output->>'asset_id' from public.rose_exec_tasks where campaign_id=c and kind='image')<>a::text then raise exception 'Attachment missing'; end if;
 begin
  perform public.rose_exec_attach_affiliate(c,'https://example.com/not-affiliate','Synthetic invalid affiliate link test');
  raise exception 'Invalid affiliate accepted' using errcode='P0002';
 exception when raise_exception then null;
 end;
 perform public.rose_exec_attach_affiliate(c,'https://go.shopmy.us/p/TEST-FIXTURE','Synthetic attribution test only; never a live link');
 if (select output->>'verification_method' from public.rose_exec_tasks where campaign_id=c and kind='affiliate')<>'administrator_attestation' then raise exception 'Attribution evidence missing'; end if;
 if (select status from public.rose_exec_tasks where campaign_id=c and kind='quality')<>'queued' then raise exception 'Quality incorrectly completed'; end if;
 if (select status from public.shopping_offers where id=p)<>'draft' then raise exception 'Unexpected publication'; end if;
 update public.shopping_offers set description='Synthetic changed revision',updated_at=clock_timestamp() where id=p;
 begin
  perform public.rose_exec_attach_asset(c,a,'Synthetic stale image evidence test');
  raise exception 'Stale image accepted' using errcode='P0002';
 exception when raise_exception then null;
 end;
end $$;
reset role;
set local role anon;
do $$ begin
 if has_table_privilege(current_user,'public.rose_exec_assets','select') or has_function_privilege(current_user,'public.rose_exec_register_asset(text,text,uuid,uuid,text)','execute') then raise exception 'Anonymous asset grant'; end if;
 if exists(select 1 from storage.objects where bucket_id='rose-executive-assets') then raise exception 'Anonymous storage leak'; end if;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$ begin
 if exists(select 1 from public.rose_exec_assets) or exists(select 1 from storage.objects where bucket_id='rose-executive-assets') then raise exception 'Non-admin read leak'; end if;
 begin
  perform public.rose_exec_register_asset('references/00000000-0000-4000-8000-000000000001.png','likeness',null,null,'Synthetic unauthorized test fixture');
  raise exception 'Non-admin write allowed' using errcode='P0002';
 exception when insufficient_privilege then null;
 end;
end $$;
reset role;
select 'PASS: private asset, reference provenance, retry, image review, attribution evidence, stale revision and access controls' as result;
rollback;
