-- Run inside a transaction; never commit these test fixtures.
do $$
declare prod uuid; camp uuid; result jsonb; total int; before_count int;
begin
 select count(*) into before_count from public.shopping_offers;
 insert into public.shopping_offers(name,category,url,image,description,status)
 values('EXEC QA disposable garment','fashion','https://example.com/exec-test','https://example.com/item.jpg','QA only','draft') returning id into prod;
 result:=public.rose_exec_tick();
 select id into camp from public.rose_exec_campaigns where product_id=prod;
 if camp is null then raise exception 'Auto pickup failed'; end if;
 if public.rose_exec_enqueue(prod)<>camp then raise exception 'Idempotency failed'; end if;
 select count(*) into total from public.rose_exec_tasks where campaign_id=camp and status='done' and kind in ('creative','copy');
 if total<>2 then raise exception 'Creative and copy workers failed'; end if;
 if (select count(*) from public.rose_exec_tasks where campaign_id=camp and status='blocked')<>4 then raise exception 'Missing integrations not blocked'; end if;
 if (select count(*) from public.rose_exec_agents where active and capability in ('creative','copy','affiliate','image','quality','distribution'))<>6 then raise exception 'Specialist creation failed'; end if;
 begin
  perform public.rose_exec_record_output(camp,'affiliate','https://example.com/not-affiliate','Test only verification evidence');
  raise exception 'Rejected affiliate not blocked' using errcode='P0002';
 exception when raise_exception then null;
 end;
 begin
  perform public.rose_exec_record_output(camp,'quality',null,'QA only fake review evidence');
  raise exception 'Quality accepted without inputs' using errcode='P0002';
 exception when raise_exception then null;
 end;
 perform public.rose_exec_record_output(camp,'affiliate','https://go.shopmy.us/p/TEST-FIXTURE','Non-live transaction test; no real affiliate verification');
 -- Since executive_publication_gate.sql: image URLs and free-text quality are refused, so this path never reaches ready.
 -- The approved path is covered by executive-publication-gate.sql.
 begin
  perform public.rose_exec_record_output(camp,'image','https://example.com/image.jpg','Non-live transaction test; no real image verification');
  raise exception 'Unregistered image accepted' using errcode='P0002';
 exception when raise_exception then null;
 end;
 begin
  perform public.rose_exec_record_output(camp,'quality',null,'Non-live transaction test; quality shape only');
  raise exception 'Free-text quality accepted' using errcode='P0002';
 exception when raise_exception then null;
 end;
 perform public.rose_exec_tick();
 if (select status from public.rose_exec_campaigns where id=camp)<>'blocked' then raise exception 'Unreviewed campaign was not blocked'; end if;
 if (select status from public.shopping_offers where id=prod)<>'draft' then raise exception 'Unexpected public publish'; end if;
 if (select count(*) from public.shopping_offers)<>before_count+1 then raise exception 'Unexpected offer changes'; end if;
 update public.shopping_offers set description='Changed QA only',updated_at=clock_timestamp() where id=prod;
 perform public.rose_exec_tick();
 if (select status from public.rose_exec_campaigns where id=camp)<>'blocked' or (select status from public.rose_exec_tasks where campaign_id=camp and kind='affiliate')<>'blocked' then raise exception 'Stale evidence not invalidated'; end if;
 update public.rose_exec_settings set paused=true where id=true;
 if (public.rose_exec_tick()->>'status')<>'paused' then raise exception 'Pause failed'; end if;
end $$;
-- Simulate anonymous and a nonmember; existing admin membership cannot be forged by public roles.
set local role anon;
do $$ begin
 if has_table_privilege(current_user,'public.rose_exec_campaigns','select') then raise exception 'Anon read grant'; end if;
 if has_function_privilege(current_user,'public.rose_exec_tick()','execute') then raise exception 'Anon execute grant'; end if;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$ begin
 if exists(select 1 from public.rose_exec_campaigns) then raise exception 'Non-admin read'; end if;
 begin perform public.rose_exec_tick(); raise exception 'Non-admin execute allowed' using errcode='P0002';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'PASS: auto capture, delegation, deduplication, draft-only safety, evidence gates, pause and access control' as result;
