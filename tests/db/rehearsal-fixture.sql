-- Synthetic rows that resemble a project which has used the campaign tools BEFORE the publication gate.
-- COMMITS: disposable database only. Run as the login "postgres", like the scheduled worker.
\o /dev/null
create function pg_temp.item(p_name text,p_status text default 'draft') returns uuid language sql as $$
 insert into public.shopping_offers(name,category,url,image,description,status) values(p_name,'fashion','https://example.com/'||md5(p_name),'https://example.com/i.png','Synthetic',p_status) returning id $$;
create function pg_temp.art(c uuid) returns void language plpgsql as $$ declare r uuid; a uuid; f1 text:='references/'||gen_random_uuid()||'.png'; f2 text:='campaigns/'||c||'/'||gen_random_uuid()||'.png'; begin
 insert into storage.objects(bucket_id,name,metadata) select 'rose-executive-assets',f,jsonb_build_object('eTag','"'||md5(f)||'"','size',68,'mimetype','image/png') from unnest(array[f1,f2]) f;
 r:=public.rose_exec_register_asset(f1,'likeness',null,null,'Synthetic likeness authorization'); a:=public.rose_exec_register_asset(f2,'campaign_image',c,r,'Synthetic artwork provenance');
 perform public.rose_exec_attach_asset(c,a,'Synthetic visual inspection only'); perform public.rose_exec_attach_affiliate(c,'https://go.shopmy.us/p/TEST-FIXTURE','Synthetic attribution; never a live link'); end $$;
create function pg_temp.legacy(c uuid,k text) returns void language sql as $$ select public.rose_exec_record_output(c,k,case k when 'affiliate' then 'https://go.shopmy.us/p/OLD' when 'image' then 'https://example.com/any.jpg' end,'Synthetic old note: checked by a person') $$;
create temp table f(k text,c uuid);
insert into f select k,public.rose_exec_enqueue(pg_temp.item('Rehearsal '||k,case when k in ('text-ready','full-ready') then 'published' else 'draft' end))
 from unnest(array['text-ready','full-ready','held','half','edited','removed']) k;
select public.rose_exec_tick();
select pg_temp.legacy(c,k2) from f,unnest(array['affiliate','image','quality']) with ordinality u(k2,n) where k in ('text-ready','held') order by k,n;
select pg_temp.art(c) from f where k in ('full-ready','half','edited');
select pg_temp.legacy(c,'quality') from f where k='full-ready';
update public.shopping_offers set category='codes' where name='Rehearsal removed';
select public.rose_exec_tick();
update public.rose_exec_campaigns set status='blocked' where id=(select c from f where k='held');
-- Shop Manager edits do not change updated_at, so the old worker never notices this one.
update public.shopping_offers set description='Synthetic, edited later' where name='Rehearsal edited';
select public.rose_exec_enqueue(pg_temp.item('Rehearsal waiting'));
select pg_temp.item('Rehearsal without campaign','published');
do $$ begin if to_regclass('rose_ops.commands') is not null then
 insert into rose_ops.workstreams values('qa','QA','Synthetic','none',true); perform rose_ops.submit('SYNTHETIC-1','qa','Synthetic command',50,'none'); end if; end $$;
\o
select string_agg(k||'='||x.status,' ' order by k) from f join public.rose_exec_campaigns x on x.id=f.c;
