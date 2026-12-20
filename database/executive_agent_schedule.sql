-- Supabase pg_cron already installed. Run as database owner.
-- Resume without granting anonymous or external access.
select cron.schedule('rose-executive-worker','*/5 * * * *','select public.rose_exec_tick()');
-- To pause without losing history: update public.rose_exec_settings set paused=true where id=true;
-- To remove the schedule: select cron.unschedule('rose-executive-worker');
