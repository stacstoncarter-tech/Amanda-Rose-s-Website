-- Session-local helpers for social publishing tests, added to gate-fixture.sql and release-fixture.sql. Synthetic only.
create function pg_temp.jpeg(p_name text,p_type text default 'ai',p_mime text default 'image/jpeg') returns uuid language plpgsql as $$ declare c uuid; begin
 c:=pg_temp.make(p_name,p_type);
 update storage.objects set metadata=jsonb_build_object('eTag','"'||md5(name)||'"','size',68,'mimetype',p_mime) where bucket_id='rose-executive-assets' and metadata->>'mimetype' is null;
 perform pg_temp.review(c); update public.shopping_offers set status='published' where id=(select product_id from public.rose_exec_campaigns where id=c); return c; end $$;
create function pg_temp.soon(p_after interval default '1 hour') returns text language sql as $$ select to_char(date_trunc('minute',clock_timestamp()+p_after) at time zone 'America/New_York','YYYY-MM-DD"T"HH24:MI') $$;
-- Approves the drafted text as the signed-in administrator. Returns the post.
create function pg_temp.approve(p_c uuid,p_platform text default 'instagram',p_body text default null,p_at text default pg_temp.soon()) returns uuid language plpgsql as $$ declare d jsonb; begin
 d:=public.rose_social_draft(p_c,p_platform);
 return (public.rose_social_approve(p_c,p_platform,d,coalesce(p_body,d->>'body'),p_at,null,60)->>'id')::uuid; end $$;
-- Test-only time travel: an approved post cannot be changed otherwise. Needs a superuser.
create function pg_temp.shift(p_post uuid,p_by interval) returns void language plpgsql as $$ begin
 set local session_replication_role=replica;
 update public.rose_social_posts set scheduled_at=scheduled_at-p_by,expires_at=expires_at-p_by,claimed_at=claimed_at-p_by,next_at=next_at-p_by where id=p_post;
 set local session_replication_role=origin; end $$;
create function pg_temp.st(p_post uuid) returns text language sql security definer as $$ select state||coalesce(':'||reason,'') from public.rose_social_posts where id=p_post $$;
