-- Can unregistered artwork plus free text reach "ready"? Prints OPEN or CLOSED. Rolls back.
begin;
do $$ declare p uuid; c uuid; begin
 insert into public.shopping_offers(name,category,url,image,description,status) values('EXEC PROBE garment','fashion','https://example.com/probe','https://example.com/p.png','QA only','draft') returning id into p;
 c:=public.rose_exec_enqueue(p); perform public.rose_exec_tick();
 begin
  perform public.rose_exec_record_output(c,'affiliate','https://go.shopmy.us/p/TEST-FIXTURE','Synthetic legacy evidence, nothing was verified');
  perform public.rose_exec_record_output(c,'image','https://example.com/any-image.jpg','Synthetic legacy evidence, nothing was verified');
  perform public.rose_exec_record_output(c,'quality',null,'Synthetic legacy evidence, nothing was verified');
 exception when raise_exception then null; end;
 perform public.rose_exec_tick();
 perform set_config('rose_qa.probe',case (select status from public.rose_exec_campaigns where id=c) when 'ready' then 'OPEN' else 'CLOSED' end,true);
end $$;
select 'legacy path '||current_setting('rose_qa.probe');
rollback;
