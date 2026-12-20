-- Test with synthetic catalog data and actual role policies. All fixture changes roll back.
begin;
select set_config('request.jwt.claim.sub',(select user_id::text from public.shop_admins limit 1),true);
set local role authenticated;
do $$
declare first jsonb; second jsonb; p public.shopping_offers; c public.rose_exec_campaigns; baseline integer;
begin
 perform public.rose_exec_assert_admin();
 select count(*) into baseline from public.shopping_offers;
 first:=public.rose_exec_capture_mobile('{"name":"EXEC MOBILE QA disposable outfit","url":"https://www.example.com/mobile-qa?variant=123&affiliate=sample","brand":"QA Brand","image":"https://example.com/qa.png","price":"29.99","currency":"USD","source":"safari_share"}','fashion');
 if first->>'reused'<>'false' or first->>'product_status'<>'draft' then raise exception 'New draft not created'; end if;
 select * into p from public.shopping_offers where id=(first->>'product_id')::uuid;
 if p.url<>'https://www.example.com/mobile-qa?variant=123&affiliate=sample' or p.featured or p.catalog->>'capture_channel'<>'safari_share' then raise exception 'Capture metadata or private state changed'; end if;
 select * into c from public.rose_exec_campaigns where id=(first->>'campaign_id')::uuid;
 if c.product_id<>p.id or (select count(*) from public.rose_exec_tasks where campaign_id=c.id)<>6 then raise exception 'Campaign task creation failed'; end if;
 second:=public.rose_exec_capture_mobile('{"name":"Do not overwrite","url":"https://example.com/mobile-qa?variant=999","source":"mobile_link"}','beauty');
 if second->>'reused'<>'true' or second->>'product_id'<>first->>'product_id' or second->>'campaign_id'<>first->>'campaign_id' then raise exception 'Repeat capture did not reuse product and campaign'; end if;
 if (select name from public.shopping_offers where id=p.id)<>p.name or (select category from public.shopping_offers where id=p.id)<>p.category then raise exception 'Duplicate capture modified existing product'; end if;
 if (select count(*) from public.shopping_offers)<>baseline+1 then raise exception 'Unexpected product count'; end if;
 begin
  perform public.rose_exec_capture_mobile('{"name":"Invalid","url":"javascript:alert(1)","source":"mobile_link"}','fashion');
  raise exception 'Unsafe URL accepted' using errcode='P0002';
 exception when raise_exception then null;
 end;
 begin
  perform public.rose_exec_capture_mobile('{"name":"Invalid","url":"https://user:pass@example.com/product","source":"mobile_link"}','fashion');
  raise exception 'Credential URL accepted' using errcode='P0002';
 exception when raise_exception then null;
 end;
 begin
  perform public.rose_exec_capture_mobile('{"name":"Invalid","url":"https://example.com/qa-other","source":"mobile_link","price":"-10","currency":"USD"}','fashion');
  raise exception 'Invalid price accepted' using errcode='P0002';
 exception when raise_exception then null;
 end;
end $$;
reset role;
set local role anon;
do $$ begin if has_function_privilege(current_user,'public.rose_exec_capture_mobile(jsonb,text)','execute') then raise exception 'Anon execute grant'; end if; end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$ begin
 begin
  perform public.rose_exec_capture_mobile('{"name":"Unauthorized","url":"https://example.com/qa","source":"mobile_link"}','fashion');
  raise exception 'Non-admin accepted' using errcode='P0002';
 exception when insufficient_privilege then null;
 end;
end $$;
reset role;
select 'PASS: private atomic mobile save/queue, canonical retry, preservation, URL and price validation, auth gates' as result;
rollback;
