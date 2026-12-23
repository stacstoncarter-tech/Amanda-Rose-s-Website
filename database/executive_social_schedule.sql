-- LAST STEP, owner-approved only: runs the social sender every five minutes. Needs pg_cron and pg_net, and two Vault
-- secrets created in the Supabase dashboard (never here): social_sender_url and social_sender_secret (32+ characters,
-- the same value as the function's SOCIAL_SENDER_SECRET). Posts still go out only while the switches are on.
-- pg_net waits in the background; the long limit keeps it from hanging up on a run that is still working.
select cron.schedule('rose-social-sender','*/5 * * * *',$job$
 select net.http_post(url:=(select decrypted_secret from vault.decrypted_secrets where name='social_sender_url'),
  headers:=jsonb_build_object('Content-Type','application/json','x-social-secret',(select decrypted_secret from vault.decrypted_secrets where name='social_sender_secret')),
  body:='{}'::jsonb,timeout_milliseconds:=150000)
 where exists(select 1 from public.rose_social_settings where enabled) or exists(select 1 from public.rose_social_posts where state in ('scheduled','preparing','sending','removing'));
$job$);
-- To stop: select cron.unschedule('rose-social-sender');
