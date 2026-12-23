-- Instagram and Facebook publishing of campaigns that are live on the website.
-- Apply after executive_publication_release.sql. Reverse with executive_social_rollback.sql, BEFORE rolling back
-- the release file. Reapplying is safe and never turns sending on.
--
-- OFF BY DEFAULT: one global switch and one per platform. Nothing here contacts Meta. A separate server-side
-- sender (supabase/functions/social-sender) asks for work through functions only service_role may run. No token is
-- ever stored here, and Meta's error text is never stored, only its numeric codes.
--
-- APPROVAL: a signed-in administrator approves one account, image, link, final text and time. Those columns can
-- never be changed afterwards. Everything is compared with the live website campaign again when the post is
-- claimed and once more immediately before it is sent. A difference ends the approval for good.
--
-- NEVER TWICE: rose_social_begin moves a post to "sending" once and nothing moves it back. A lost, late or unclear
-- answer becomes needs_review, which no function sends again. One post per campaign and platform.
--
-- LOCK ORDER: product, campaign, release (by trigger), then social post. Code holding a post never locks a campaign.
--
-- THE WEBSITE NEVER DEPENDS ON THIS: the one trigger on a released table gives up quickly and quietly, nothing here
-- has a foreign key to a released table, and whatever locks a campaign waits at most three seconds for a lock.
--
-- A RESTORED COPY MUST NOT POST AGAIN: if the sender has not run for 30 minutes, sending switches itself off.
begin;
set local lock_timeout='3s';
do $$ begin
 if to_regprocedure('public.rose_public_campaign(uuid)') is null or to_regprocedure('public.rose_exec_release_actor()') is null then raise exception 'Apply executive_publication_release.sql first'; end if;
end $$;

create table if not exists public.rose_social_settings(
 id boolean primary key default true check(id),
 enabled boolean not null default false,
 instagram_enabled boolean not null default false, instagram_account text check(instagram_account ~ '^[0-9]{5,25}$'), instagram_name text,
 facebook_enabled boolean not null default false, facebook_account text check(facebook_account ~ '^[0-9]{5,25}$'), facebook_name text,
 time_zone text not null default 'America/New_York',
 sender_seen_at timestamptz,
 -- When sending was last known to be going: set by switching on and by every run of the sender.
 alive_at timestamptz, off_reason text
);
insert into public.rose_social_settings(id) values(true) on conflict do nothing;

create table if not exists public.rose_social_posts(
 id uuid primary key default gen_random_uuid(),
 campaign_id uuid not null, release_id uuid not null, -- no foreign keys, see above
 platform text not null check(platform in ('instagram','facebook')),
 account text not null, account_name text not null,
 product_name text not null,
 fingerprint text not null, image_path text not null, image_size bigint not null, image_md5 text not null check(image_md5 ~ '^[0-9a-f]{32}$'),
 image_mimetype text not null, image_type text not null check(image_type in ('photo','layout','ai')), alt_text text not null,
 shop_url text not null, body text not null,
 scheduled_at timestamptz not null, expires_at timestamptz not null check(expires_at>scheduled_at), time_zone text not null,
 approved_by uuid not null, approved_at timestamptz not null default clock_timestamp(),
 -- Everything above is the approval and never changes.
 state text not null default 'scheduled' check(state in ('scheduled','preparing','sending','sent','needs_review','failed','void','missed','cancelled',
  'closed_found','closed_not_found','removal_requested','removing','remove_by_hand','removed')),
 reason text, attempts integer not null default 0, next_at timestamptz, claim uuid, claimed_at timestamptz,
 container_id text, remote_id text, permalink text, sent_at timestamptz,
 readback text check(readback in ('pending','matched','different','unreadable')), readback_attempts integer not null default 0,
 updated_at timestamptz not null default clock_timestamp()
);
-- States that end without anything having been posted (or after removal) allow a new approval. All others block one.
create unique index if not exists rose_social_posts_one_idx on public.rose_social_posts(campaign_id,platform)
 where state not in ('failed','void','missed','cancelled','removed');
create index if not exists rose_social_posts_due_idx on public.rose_social_posts(scheduled_at) where state='scheduled';
create table if not exists public.rose_social_events(
 id bigint generated always as identity primary key, post_id uuid references public.rose_social_posts(id),
 at timestamptz not null default clock_timestamp(), actor uuid, event text not null, reason text
);
create index if not exists rose_social_events_post_idx on public.rose_social_events(post_id,id);
alter table public.rose_social_settings enable row level security; alter table public.rose_social_posts enable row level security; alter table public.rose_social_events enable row level security;
revoke all on public.rose_social_settings,public.rose_social_posts,public.rose_social_events from public,anon,authenticated,service_role;
revoke all on sequence public.rose_social_events_id_seq from public,anon,authenticated,service_role;

-- History cannot be rewritten, whoever asks.
create or replace function public.rose_social_guard() returns trigger language plpgsql set search_path=pg_catalog,pg_temp as $$
declare open text[]:=array['state','reason','attempts','next_at','claim','claimed_at','container_id','remote_id','permalink','sent_at','readback','readback_attempts','updated_at'];
begin
 if tg_op in ('DELETE','TRUNCATE') or tg_table_name='rose_social_events' then raise exception 'Social publishing history cannot be changed'; end if;
 if to_jsonb(new)-open is distinct from to_jsonb(old)-open then raise exception 'An approved post cannot be changed; cancel it and approve again'; end if;
 if old.remote_id is not null and new.remote_id is distinct from old.remote_id then raise exception 'A post keeps its platform ID'; end if;
 if new.state is distinct from old.state and not (case old.state
   when 'scheduled' then new.state in ('preparing','void','missed','cancelled')
   when 'preparing' then new.state in ('scheduled','sending','failed','void','missed','cancelled')
   when 'sending' then new.state in ('sent','needs_review','failed')
   when 'needs_review' then new.state in ('sent','closed_found','closed_not_found')
   when 'sent' then new.state='removal_requested' when 'closed_found' then new.state='removed'
   when 'removal_requested' then new.state='removing' when 'removing' then new.state in ('removed','remove_by_hand')
   when 'remove_by_hand' then new.state in ('removed','removal_requested') else false end) then
  raise exception 'A social post cannot go from % to %',old.state,new.state;
 end if;
 new.updated_at:=clock_timestamp(); return new;
end $$;
drop trigger if exists rose_social_guard on public.rose_social_posts;
create trigger rose_social_guard before update or delete on public.rose_social_posts for each row execute function public.rose_social_guard();
drop trigger if exists rose_social_guard on public.rose_social_events;
create trigger rose_social_guard before update or delete on public.rose_social_events for each row execute function public.rose_social_guard();
drop trigger if exists rose_social_guard_all on public.rose_social_posts;
create trigger rose_social_guard_all before truncate on public.rose_social_posts for each statement execute function public.rose_social_guard();
drop trigger if exists rose_social_guard_all on public.rose_social_events;
create trigger rose_social_guard_all before truncate on public.rose_social_events for each statement execute function public.rose_social_guard();
create or replace function public.rose_social_log(p_post uuid,p_event text,p_reason text default null,p_actor uuid default null) returns void
language sql volatile security invoker set search_path=pg_catalog,pg_temp as $$ insert into public.rose_social_events(post_id,event,reason,actor) values(p_post,p_event,p_reason,p_actor) $$;

-- The opening lines every post must have, in the words the product page uses for the same image type.
create or replace function public.rose_social_opening(p_type text) returns text language sql immutable set search_path=pg_catalog,pg_temp as $$
 select 'Affiliate link: Amanda may earn a commission if you buy.'||chr(10)||case p_type when 'photo' then 'Campaign photo.' when 'layout' then 'Campaign image made from a photo.'
  when 'ai' then 'AI-generated image, for illustration only. It is not a real photo of Amanda and does not mean she has used this product.' end;
$$;
create or replace function public.rose_social_clean(p_text text) returns text language sql immutable set search_path=pg_catalog,pg_temp as $$
 select btrim(replace(replace(coalesce(p_text,''),chr(13)||chr(10),chr(10)),chr(13),chr(10)),E' \n\t');
$$;
-- Length as Meta's strictest plausible count: characters outside the basic plane, such as most emoji, count twice.
create or replace function public.rose_social_length(p_text text) returns integer language sql immutable set search_path=pg_catalog,pg_temp as $$
 select length(p_text)+length(regexp_replace(p_text,'[^\U00010000-\U0010FFFF]','','g'));
$$;
create or replace function public.rose_social_limit(p_platform text) returns integer language sql immutable set search_path=pg_catalog,pg_temp as $$
 select case p_platform when 'instagram' then 2200 when 'facebook' then 5000 end;
$$;
-- Null if the text may be approved, otherwise what to fix. The wording rules are a help, not proof: they refuse some
-- harmless sentences and cannot catch every claim, so the administrator must still read the text.
create or replace function public.rose_social_text_problem(p_platform text,p_type text,p_url text,p_body text) returns text
language plpgsql immutable set search_path=pg_catalog,pg_temp as $$
declare opening text:=public.rose_social_opening(p_type); rest text; plain text; w text; links integer:=0; over integer;
 use text:='us(e|es|ed|ing)';
 verb text:='wear(s|ing)?|wore|worn|tr(y|ies|ied|ying)|test(s|ed|ing)?|lov(e|es|ed|ing)|ador(e|es|ed)|own(s|ed)?|bought|swears?|obsessed|recommend(s|ed)?|enjoy(s|ed)?|reach(es)? for|relies|rely|approv(e|es|ed)|endors(e|es|ed)|vouch(es|ed)?';
 chosen text:='pick(s|ed)?|cho(ose|oses|se|sen)|select(s|ed)?|curat(es|ed)|hand-?picked';
 no_ text:='(not|no|never|non|without|zero|[a-z]+n''t|free (of|from))'; near text:='[^.!?\n]{0,25}';
 pic text:='(photo(s|graph|graphs)?|pictures?|pics?|images?|shots?|snapshots?|selfies?)';
begin
 if opening is null or public.rose_social_limit(p_platform) is null then return 'Unknown platform or image type'; end if;
 if p_body is null or left(p_body,length(opening)+1)<>opening||chr(10) then return 'The text must start with the affiliate disclosure and image label exactly as drafted'; end if;
 over:=public.rose_social_length(p_body)-public.rose_social_limit(p_platform);
 if over>0 then return 'The text is '||over||' characters too long. Shorten it; it is never cut automatically'; end if;
 if p_body ~ '[\u0001-\u0009\u000b-\u001f\u007f-\u009f\u00ad\u061c\u115f\u1160\u180e\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\u2800\u3164\ufeff\uffa0]' then return 'The text contains hidden characters. Retype the part you pasted'; end if;
 rest:=substr(p_body,length(opening)+1);
 plain:=regexp_replace(translate(normalize(regexp_replace(rest,'[\u200c\u200d\ufe0f]','','g'),NFKC),'‘’ʼ。‐‑','''''''.--'),'[ \u00a0]+',' ','g');
 for w in select btrim(x,'("''[)],.!?:;') from regexp_split_to_table(plain,'\s+') x loop
  if w=p_url then links:=links+1;
  -- Any name.ending counts as a link, whatever the ending: a list of endings is never complete.
  elsif w ~* '[a-z][a-z0-9+.-]*://|\ywww\.|[[:alnum:]_-]\.([[:alpha:]]{2,}|xn--[a-z0-9-]+)\y|\y\d{1,3}(\.\d{1,3}){3}\y' then return 'Only the reviewed ShopMy link may appear in the text. If "'||left(w,60)||'" is not a link, put a space after the full stop'; end if;
 end loop;
 if links<>1 then return 'The reviewed ShopMy link must appear exactly once, on its own or between spaces'; end if;
 plain:=replace(plain,p_url,' ');
 if plain ~ '(^|[^[:alnum:]_])@[[:alnum:]_]' then return 'Account tags (@name) are not allowed: they notify that account and can suggest a partnership'; end if;
 if p_platform='instagram' and (select count(*) from regexp_matches(plain,'#[[:alnum:]_]','g'))>30 then return 'Instagram allows at most 30 hashtags'; end if;
 -- "We used recycled wool" is about making the product; "we used it" is about using it.
 if plain ~* ('\y(i|i''ve|i''m|she|she''s|amanda( rose)?(''s| has| is)?)\y[^.!?\n]{0,40}\y('||use||'|'||verb||'|'||chosen||')\y')
  or plain ~* ('\ywe(''ve|''re)?\y[^.!?\n]{0,40}\y('||verb||')\y') or plain ~* '\ywe(''ve|''re)?\y[^.!?\n]{0,20}\yus(e|ed|ing) (it|this|these|those|them|one|daily|every)\y'
  or plain ~* '\y(my|our|her|amanda''s|amanda rose''s)\y[^.!?\n]{0,25}\y(favou?rites?|fave|go-to|must-have|routine|holy grail|closet|skin|hair|staple|pick|choice|experience|review|approval|recommendation|endorsement)\y'
  or plain ~* '\y(worked|works|perfect) for (me|us|her|amanda)\y' or plain ~* ('\y(seen on (me|her|amanda)|('||use||'|'||verb||'|'||chosen||') by (me|amanda))\y') or plain ~* '\yamanda( rose)?[ -](tested|approved|loved|endorsed)\y'
 then return 'The text suggests that Amanda used, approved or recommends the product. Describe the product instead'; end if;
 if plain ~* ('\y'||no_||'\y'||near||'\y(ads?|adverts?|advertis(ement|ements|ing)|sponsor(s|ed|ship)?|affiliate[sd]?|affiliation|commissions?|paid|partnerships?|promotions?|promotional)\y')
  or plain ~* '\y(ad|affiliate|sponsor|commission)-free\y|\y(unsponsored|unpaid)\y'
 then return 'The text contradicts the affiliate disclosure. Remove any wording that says it is not an ad or not paid'; end if;
 if (p_type='ai' and (plain ~* ('\y'||no_||'\y[^.!?\n]{0,25}(\y(ai|artificial|cgi|fake|illustrations?|illustrated)\y|\ya\.i\y|generated\y)') or plain ~* '\y(ai|filter)-free\y'
   or plain ~* ('\y(real|actual|genuine|authentic|true|candid|unedited|unretouched|unfiltered|original|professional)\y[^.!?\n]{0,15}\y'||pic||'\y') or plain ~* ('\y'||pic||'\y[^.!?\n]{0,15}\y(real|genuine|authentic|unedited|unretouched|unfiltered)\y')
   or plain ~* ('\y'||pic||' (of|by|from|with) (me|us|her|amanda)\y') or plain ~* '\y(photographed|selfie)\y|\yshot (on|by|in)\y'))
  or (p_type='layout' and plain ~* '\y(unedited|unretouched|unfiltered|untouched)\y|\y(not|no|never|without|[a-z]+n''t)\y[^.!?\n]{0,15}\y(edit(s|ed|ing)?|retouch(ed|ing)?)\y')
  or (p_type in ('photo','layout') and plain ~* '\y(ai|computer)[ -](generated|made|created|image|picture|art|illustration)\y' and plain !~* ('\y'||no_||'\y'||near||'\y(ai|computer)[ -]'))
 then return 'The text contradicts the image label. Do not describe the image as something else than the label says'; end if;
 return null;
end $$;

-- Local wall-clock time in a named zone. Never guesses: a skipped time is refused, a repeated one needs a choice.
create or replace function public.rose_social_moment(p_local text,p_zone text,p_occurrence text default null) returns timestamptz
language plpgsql stable set search_path=pg_catalog,pg_temp as $$
declare t timestamp; a timestamptz; found timestamptz[];
begin
 if p_zone is null or p_zone !~ '^[A-Z][A-Za-z_]+/[A-Za-z_/+-]+$' or p_zone ~* '^(etc|posix|right)/' or not exists(select 1 from pg_timezone_names where name=p_zone) then raise exception 'Choose a time zone such as America/New_York'; end if;
 begin
  if p_local !~ '^2[0-9]{3}-[0-9]{2}-[0-9]{2}T[0-2][0-9]:[0-5][0-9]$' then raise exception 'x'; end if;
  t:=replace(p_local,'T',' ')::timestamp;
  if to_char(t,'YYYY-MM-DD"T"HH24:MI')<>p_local then raise exception 'x'; end if;
 exception when others then raise exception 'Enter a valid date and time'; end;
 a:=t at time zone p_zone;
 select array_agg(distinct a+d order by a+d) into found from unnest(array[interval '-1 hour','-30 minutes','0','30 minutes','1 hour']) d where (a+d) at time zone p_zone=t;
 if found is null then raise exception 'That time does not exist: the clocks go forward then. Choose another time'; end if;
 if cardinality(found)=1 then return found[1]; end if;
 if p_occurrence='first' then return found[1]; elsif p_occurrence='second' then return found[2]; end if;
 raise exception 'That time happens twice because the clocks go back. Choose the first or the second';
end $$;

-- The live website publication of a campaign exactly as visitors get it now, or null.
create or replace function public.rose_social_live(p_campaign uuid) returns public.rose_exec_releases
language plpgsql stable security invoker set search_path=pg_catalog,pg_temp as $$
declare r public.rose_exec_releases; j jsonb;
begin
 select * into r from public.rose_exec_releases where campaign_id=p_campaign and state='live';
 if not found then return null; end if;
 j:=public.rose_public_campaign(r.product_id);
 if (j->>'artwork'=r.public_path and j->>'shop_url'=r.shop_url) is not true then return null; end if;
 return r;
end $$;
create or replace function public.rose_social_image_type(p_release public.rose_exec_releases) returns text
language sql stable security invoker set search_path=pg_catalog,pg_temp as $$ select public.rose_public_campaign(p_release.product_id)->>'image_type' $$;
create or replace function public.rose_social_image_problem(p_platform text,p_release public.rose_exec_releases) returns text
language sql immutable security invoker set search_path=pg_catalog,pg_temp as $$
 select case when btrim(p_release.etag,'"') !~ '^[0-9a-f]{32}$' then 'The stored image has no usable checksum'
  when p_platform='instagram' and p_release.mimetype<>'image/jpeg' then 'Instagram accepts only JPEG images. Import the finished artwork as a JPEG, review it and publish it again'
  when p_platform='facebook' and p_release.mimetype not in ('image/jpeg','image/png') then 'Facebook posts here need a JPEG or PNG image'
  when p_platform='instagram' and p_release.size>8000000 then 'Instagram accepts images up to 8 MB' end;
$$;
-- Why an approved post may no longer be sent, or null.
create or replace function public.rose_social_problem(p public.rose_social_posts) returns text
language plpgsql stable security invoker set search_path=pg_catalog,pg_temp as $$
declare r public.rose_exec_releases:=public.rose_social_live(p.campaign_id); s public.rose_social_settings;
begin
 select * into s from public.rose_social_settings;
 if r.id is null then return 'campaign_not_live'; end if;
 if (r.id,r.fingerprint,r.public_path,r.size,btrim(r.etag,'"'),r.mimetype,r.shop_url,public.rose_social_image_type(r))
  is distinct from (p.release_id,p.fingerprint,p.image_path,p.image_size,p.image_md5,p.image_mimetype,p.shop_url,p.image_type) then return 'campaign_changed'; end if;
 if (case p.platform when 'instagram' then s.instagram_account else s.facebook_account end) is distinct from p.account then return 'account_changed'; end if;
 if not exists(select 1 from public.shop_admins a where a.user_id=p.approved_by) then return 'approver_not_administrator'; end if;
 return null;
end $$;
-- Pause in the Executive Command Center also holds back new posts. Removals and read-backs go on.
create or replace function public.rose_social_paused() returns boolean language sql stable security invoker set search_path=pg_catalog,pg_temp as $$
 select coalesce((select paused from public.rose_exec_settings where id),true);
$$;
create or replace function public.rose_social_on(p_platform text) returns boolean language sql stable security invoker set search_path=pg_catalog,pg_temp as $$
 select enabled and case p_platform when 'instagram' then instagram_enabled when 'facebook' then facebook_enabled else false end and not public.rose_social_paused() from public.rose_social_settings;
$$;

-- ---------- Administrators, signed in on the website ----------
create or replace function public.rose_social_draft(p_campaign uuid,p_platform text) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare me uuid:=public.rose_exec_release_actor(); r public.rose_exec_releases:=public.rose_social_live(p_campaign); s public.rose_social_settings; t text; caption text; name text; body text;
begin
 if p_platform is null or p_platform not in ('instagram','facebook') then raise exception 'Choose Instagram or Facebook'; end if;
 if r.id is null then raise exception 'This campaign is not live on the website, so it cannot be posted'; end if;
 select * into s from public.rose_social_settings; t:=public.rose_social_image_type(r);
 select c.product->>'name',k.output->>'caption' into name,caption from public.rose_exec_campaigns c join public.rose_exec_tasks k on k.campaign_id=c.id and k.kind='copy' where c.id=p_campaign;
 -- The approved text, without the disclosure sentence that the opening already gives.
 caption:=public.rose_social_clean(replace(caption,'Affiliate disclosure: Amanda may earn a commission if you purchase through an affiliate link.',''));
 body:=public.rose_social_opening(t)||E'\n\n'||caption||E'\n\n'||case p_platform when 'instagram' then 'To shop, copy this address into your browser: ' else 'Shop here: ' end||r.shop_url;
 return jsonb_build_object('platform',p_platform,'account',case p_platform when 'instagram' then s.instagram_account else s.facebook_account end,
  'account_name',case p_platform when 'instagram' then s.instagram_name else s.facebook_name end,'release_id',r.id,'fingerprint',r.fingerprint,'image_path',r.public_path,'image_type',t,
  'alt_text',left(case t when 'ai' then 'AI-generated illustration for ' when 'photo' then 'Campaign photo for ' else 'Campaign image for ' end||name,1000),
  'product_name',name,'shop_url',r.shop_url,'opening',public.rose_social_opening(t),'body',body,'limit',public.rose_social_limit(p_platform),'time_zone',s.time_zone,
  'problem',coalesce(public.rose_social_image_problem(p_platform,r),public.rose_social_text_problem(p_platform,t,r.shop_url,body)));
end $$;
-- p_shown is what the administrator saw: account, release_id, fingerprint, image_path and time_zone from the draft.
create or replace function public.rose_social_approve(p_campaign uuid,p_platform text,p_shown jsonb,p_body text,p_local text,p_occurrence text default null,p_window_minutes integer default 120) returns jsonb
language plpgsql volatile security definer set search_path=pg_catalog,pg_temp set lock_timeout='3s' as $$
declare me uuid:=public.rose_exec_release_actor(); d jsonb; r public.rose_exec_releases; body text:=public.rose_social_clean(p_body); at timestamptz; x text; o public.rose_social_posts; n uuid;
begin
 perform 1 from public.rose_exec_campaigns where id=p_campaign for update;
 if not found then raise exception 'Unknown campaign'; end if;
 d:=public.rose_social_draft(p_campaign,p_platform); r:=public.rose_social_live(p_campaign);
 if d->>'account' is null then raise exception 'Enter the % account first',initcap(p_platform); end if;
 foreach x in array array['account','release_id','fingerprint','image_path','time_zone'] loop
  if (p_shown->>x) is distinct from (d->>x) then raise exception 'The campaign, account or time zone changed since it was displayed; refresh and check it again'; end if;
 end loop;
 x:=coalesce(public.rose_social_image_problem(p_platform,r),public.rose_social_text_problem(p_platform,d->>'image_type',r.shop_url,body));
 if x is not null then raise exception '%',x; end if;
 at:=public.rose_social_moment(p_local,d->>'time_zone',p_occurrence);
 if at<=clock_timestamp() then raise exception 'Choose a time in the future'; end if;
 if at>clock_timestamp()+interval '180 days' then raise exception 'Choose a time within the next 180 days'; end if;
 if p_window_minutes is null or p_window_minutes not between 15 and 1440 then raise exception 'The latest sending time must be 15 minutes to 24 hours after the scheduled time'; end if;
 select * into o from public.rose_social_posts where campaign_id=p_campaign and platform=p_platform and state not in ('failed','void','missed','cancelled','removed') for update;
 if found and o.state<>'scheduled' then raise exception 'This campaign already has a % post (%). It cannot be posted again',initcap(p_platform),replace(o.state,'_',' '); end if;
 if found then update public.rose_social_posts set state='cancelled',reason='replaced_by_new_approval' where id=o.id; perform public.rose_social_log(o.id,'cancelled','replaced_by_new_approval',me); end if;
 insert into public.rose_social_posts(campaign_id,release_id,platform,account,account_name,product_name,fingerprint,image_path,image_size,image_md5,image_mimetype,image_type,alt_text,shop_url,body,scheduled_at,expires_at,time_zone,approved_by)
  values(p_campaign,r.id,p_platform,d->>'account',d->>'account_name',d->>'product_name',r.fingerprint,r.public_path,r.size,btrim(r.etag,'"'),r.mimetype,d->>'image_type',d->>'alt_text',r.shop_url,body,at,at+make_interval(mins=>p_window_minutes),d->>'time_zone',me) returning id into n;
 perform public.rose_social_log(n,'approved',null,me);
 return jsonb_build_object('id',n,'scheduled_at',at,'body',body);
end $$;
create or replace function public.rose_social_cancel(p_post uuid) returns text
language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $$
declare me uuid:=public.rose_exec_release_actor();
begin
 update public.rose_social_posts set state='cancelled',reason='cancelled_by_administrator' where id=p_post and state in ('scheduled','preparing');
 if not found then raise exception 'This post is no longer waiting, so it cannot be cancelled. Refresh to see what happened'; end if;
 perform public.rose_social_log(p_post,'cancelled','cancelled_by_administrator',me); return 'cancelled';
end $$;
-- What a person found on the platform after an unclear answer. Neither finding allows another post.
create or replace function public.rose_social_resolve(p_post uuid,p_found boolean) returns text
language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $$
declare me uuid:=public.rose_exec_release_actor(); s text:=case p_found when true then 'closed_found' when false then 'closed_not_found' end;
begin
 if s is null then raise exception 'Say whether the post is on the platform'; end if;
 update public.rose_social_posts set state=s where id=p_post and state='needs_review';
 if not found then raise exception 'This post does not need a check. Refresh to see what happened'; end if;
 perform public.rose_social_log(p_post,s,null,me); return s;
end $$;
-- Asks the sender to delete a post. p_by_hand records that a person deleted it on the platform.
create or replace function public.rose_social_remove(p_post uuid,p_by_hand boolean default false) returns text
language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $$
declare me uuid:=public.rose_exec_release_actor(); s text;
begin
 if p_by_hand then update public.rose_social_posts set state='removed',reason='removed_by_hand' where id=p_post and state in ('remove_by_hand','closed_found') returning state into s;
 else update public.rose_social_posts set state='removal_requested',reason=null where id=p_post and state in ('sent','remove_by_hand') and remote_id is not null returning state into s; end if;
 if s is null then raise exception 'This post cannot be removed that way. Refresh to see what happened'; end if;
 perform public.rose_social_log(p_post,s,case when p_by_hand then 'removed_by_hand' end,me); return s;
end $$;
create or replace function public.rose_social_configure(p_platform text,p_account text,p_name text) returns void
language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $$
declare me uuid:=public.rose_exec_release_actor(); a text:=btrim(coalesce(p_account,'')); n text:=public.rose_exec_plain_text(p_name);
begin
 if p_platform is null or p_platform not in ('instagram','facebook') then raise exception 'Choose Instagram or Facebook'; end if;
 if a !~ '^[0-9]{5,25}$' then raise exception 'The account ID is a number from Meta, not a name, link or token'; end if;
 if length(n) not between 1 and 100 then raise exception 'Enter the account name as people see it'; end if;
 if p_platform='instagram' then update public.rose_social_settings set instagram_account=a,instagram_name=n,instagram_enabled=instagram_enabled and instagram_account is not distinct from a;
 else update public.rose_social_settings set facebook_account=a,facebook_name=n,facebook_enabled=facebook_enabled and facebook_account is not distinct from a; end if;
 perform public.rose_social_log(null,p_platform||'_account_set',null,me);
end $$;
create or replace function public.rose_social_set_zone(p_zone text) returns void
language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $$
declare me uuid:=public.rose_exec_release_actor();
begin perform public.rose_social_moment('2030-01-15T12:00',p_zone); update public.rose_social_settings set time_zone=p_zone; perform public.rose_social_log(null,'time_zone_set',p_zone,me); end $$;
create or replace function public.rose_social_switch(p_which text,p_on boolean) returns void
language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $$
declare me uuid:=public.rose_exec_release_actor(); s public.rose_social_settings;
begin
 if p_on is null or p_which is null or p_which not in ('all','instagram','facebook') then raise exception 'Choose a switch and on or off'; end if;
 select * into s from public.rose_social_settings for update;
 if p_on and ((p_which='instagram' and s.instagram_account is null) or (p_which='facebook' and s.facebook_account is null)) then raise exception 'Enter the % account first',initcap(p_which); end if;
 update public.rose_social_settings set enabled=case p_which when 'all' then p_on else enabled end,instagram_enabled=case p_which when 'instagram' then p_on else instagram_enabled end,facebook_enabled=case p_which when 'facebook' then p_on else facebook_enabled end,
  alive_at=case when p_which='all' and p_on then clock_timestamp() else alive_at end,off_reason=case when p_which='all' then null else off_reason end;
 perform public.rose_social_log(null,p_which||case when p_on then '_on' else '_off' end,null,me);
end $$;
create or replace function public.rose_social_overview() returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
declare me uuid:=public.rose_exec_release_actor();
begin
 return jsonb_build_object('settings',(select to_jsonb(s)-'id' from public.rose_social_settings s),'now',clock_timestamp(),'paused',public.rose_social_paused(),
  'campaigns',(select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.product->>'name') order by r.published_at desc),'[]') from public.rose_exec_releases r join public.rose_exec_campaigns c on c.id=r.campaign_id where r.state='live' and (public.rose_social_live(c.id)).id is not null),
  'posts',(select coalesce(jsonb_agg(to_jsonb(p)-array['claim','approved_by','container_id','fingerprint','image_md5']||jsonb_build_object('campaign_live',(public.rose_social_live(p.campaign_id)).id is not distinct from p.release_id,
    'events',(select coalesce(jsonb_agg(jsonb_build_object('at',e.at,'event',e.event,'reason',e.reason) order by e.id),'[]') from public.rose_social_events e where e.post_id=p.id)) order by p.approved_at desc),'[]')
   from (select * from public.rose_social_posts order by approved_at desc limit 60) p));
end $$;
-- Taking a campaign down ends its waiting posts at once. Posts already made need a person to press Remove.
-- This runs inside Take down, Publish and the emergency stop, so it must never stop them: it waits at most 0.2 seconds
-- for a lock (the setting ends with the function) and swallows every error. A skipped post stays "scheduled" and is
-- not sent, because the sender compares it with the live campaign. The skip is recorded in the Executive activity.
create or replace function public.rose_social_release_down() returns trigger
language plpgsql volatile security definer set search_path=pg_catalog,pg_temp set lock_timeout='200ms' as $$
begin
 begin
  with v as (update public.rose_social_posts set state='void',reason='campaign_not_live' where release_id=new.id and state in ('scheduled','preparing') returning id)
   insert into public.rose_social_events(post_id,event,reason) select id,'void','campaign_not_live' from v;
 exception when others then
  begin
   raise warning 'Social posts of campaign % were not cancelled (%); the sender will refuse them',new.campaign_id,sqlstate;
   insert into public.rose_exec_events(campaign_id,event,detail) values(new.campaign_id,'social_cancellation_skipped','The website change went through, but waiting Instagram and Facebook posts could not be cancelled at once (code '||sqlstate||'). They are not sent, because the sender checks the live campaign first.');
  exception when others then null; end;
 end;
 return null;
end $$;
drop trigger if exists rose_social_release_down on public.rose_exec_releases;
create trigger rose_social_release_down after update of state on public.rose_exec_releases for each row when (new.state='down' and old.state='live') execute function public.rose_social_release_down();

-- ---------- The sender (service_role only) ----------
-- Housekeeping in its own transaction, run before asking for work, whether or not sending is on.
create or replace function public.rose_social_sweep() returns void
language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $$
declare p public.rose_social_posts; x text; n timestamptz:=clock_timestamp();
begin
 -- After a gap this may be a restored copy whose posts have already gone out, so a person must look first.
 update public.rose_social_settings set enabled=false,off_reason='sender_gap' where enabled and (alive_at is null or alive_at<n-interval '30 minutes');
 if found then perform public.rose_social_log(null,'all_off','sender_gap'); end if;
 update public.rose_social_settings set sender_seen_at=n,alive_at=n;
 for p in select * from public.rose_social_posts where (state in ('preparing','sending','removing') and claimed_at<n-interval '10 minutes') or (state='scheduled' and expires_at<=n) order by id for update skip locked loop
  x:=case p.state when 'scheduled' then 'missed' when 'sending' then 'needs_review' when 'removing' then 'remove_by_hand' else case when p.attempts>=3 then 'failed' else 'scheduled' end end;
  update public.rose_social_posts set state=x,reason=case p.state when 'scheduled' then 'not_sent_in_time' else 'sender_stopped' end,claim=case when x='needs_review' then claim end where id=p.id;
  perform public.rose_social_log(p.id,x,case p.state when 'scheduled' then 'not_sent_in_time' else 'sender_stopped' end);
 end loop;
 for p in select * from public.rose_social_posts where state='scheduled' order by id loop
  x:=public.rose_social_problem(p); if x is null then continue; end if;
  update public.rose_social_posts set state='void',reason=x where id=p.id and state='scheduled'; if found then perform public.rose_social_log(p.id,'void',x); end if;
 end loop;
end $$;
-- One piece of work, or null. "again" means a due post was not sendable; ask again.
create or replace function public.rose_social_next() returns jsonb
language plpgsql volatile security definer set search_path=pg_catalog,pg_temp set lock_timeout='3s' as $$
declare p public.rose_social_posts; n timestamptz:=clock_timestamp(); x text; c uuid; k text; token uuid:=gen_random_uuid();
begin
 if (select enabled from public.rose_social_settings) is not true then return null; end if;
 select * into p from public.rose_social_posts where state='removal_requested' order by updated_at limit 1 for update skip locked;
 if found then
  update public.rose_social_posts set state='removing',claim=token,claimed_at=n where id=p.id;
  return jsonb_build_object('kind','remove','post',p.id,'claim',token,'platform',p.platform,'remote_id',p.remote_id);
 end if;
 select * into p from public.rose_social_posts where state='sent' and readback='pending' and next_at<=n order by next_at limit 1 for update skip locked;
 if found then
  update public.rose_social_posts set readback_attempts=p.readback_attempts+1,next_at=n+interval '5 minutes'*(p.readback_attempts+1) where id=p.id;
  return jsonb_build_object('kind','readback','post',p.id,'platform',p.platform,'remote_id',p.remote_id,'account',p.account,'body',p.body);
 end if;
 select q.id,q.campaign_id into p.id,c from public.rose_social_posts q where q.state='scheduled' and q.scheduled_at<=n and q.expires_at>n and coalesce(q.next_at,n)<=n and public.rose_social_on(q.platform) order by q.scheduled_at,q.id limit 1;
 if not found then return null; end if;
 perform 1 from public.rose_exec_campaigns where id=c for update;
 select * into p from public.rose_social_posts where id=p.id and state='scheduled' for update;
 if not found then return '{"kind":"again"}'; end if;
 x:=public.rose_social_problem(p);
 if x is not null then update public.rose_social_posts set state='void',reason=x where id=p.id; perform public.rose_social_log(p.id,'void',x); return '{"kind":"again"}'; end if;
 update public.rose_social_posts set state='preparing',claim=token,claimed_at=n,attempts=p.attempts+1 where id=p.id;
 perform public.rose_social_log(p.id,'preparing');
 return jsonb_build_object('kind','post','post',p.id,'claim',token,'platform',p.platform,'account',p.account,'body',p.body,'image_path',p.image_path,'image_size',p.image_size,'image_md5',p.image_md5,
  'image_mimetype',p.image_mimetype,'image_type',p.image_type,'alt_text',p.alt_text);
end $$;
-- The last check, immediately before the one request that can make a post public. True at most once per approval.
create or replace function public.rose_social_begin(p_post uuid,p_claim uuid,p_container text default null) returns boolean
language plpgsql volatile security definer set search_path=pg_catalog,pg_temp set lock_timeout='3s' as $$
declare p public.rose_social_posts; c uuid; x text; s text:='void'; n timestamptz;
begin
 select campaign_id into c from public.rose_social_posts where id=p_post;
 -- Product before campaign, as when a product is edited, so the two cannot block each other.
 perform 1 from public.shopping_offers where id=(select product_id from public.rose_exec_campaigns where id=c) for share;
 perform 1 from public.rose_exec_campaigns where id=c for update;
 perform 1 from public.rose_social_settings for share;
 select * into p from public.rose_social_posts where id=p_post for update; n:=clock_timestamp();
 if not found or p.state<>'preparing' or p.claim is distinct from p_claim or p_claim is null then return false; end if;
 if n>=p.expires_at then x:='not_sent_in_time'; s:='missed'; else x:=public.rose_social_problem(p); end if;
 if x is null and public.rose_social_on(p.platform) is not true then x:=case when public.rose_social_paused() then 'paused' else 'switched_off' end; s:='scheduled'; end if;
 if x is not null then update public.rose_social_posts set state=s,reason=x,claim=null where id=p.id; perform public.rose_social_log(p.id,s,x); return false; end if;
 update public.rose_social_posts set state='sending',reason=null,claimed_at=n,container_id=left(p_container,100) where id=p.id;
 perform public.rose_social_log(p.id,'sending'); return true;
end $$;
-- What happened. p_code is a fixed word or Meta's numeric code; other text is dropped.
create or replace function public.rose_social_report(p_post uuid,p_claim uuid,p_result text,p_code text default null,p_remote text default null) returns text
language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $$
declare p public.rose_social_posts; s text; code text:=case when p_code ~ '^[a-z0-9_]{1,60}$' then p_code when p_code is not null then 'unrecognised' end;
begin
 select * into p from public.rose_social_posts where id=p_post for update;
 if not found or p_claim is null or p.claim is distinct from p_claim then return 'ignored'; end if;
 if p.state='preparing' and p_result in ('retry','stop') then
  s:=case when p_result='retry' and p.attempts<3 then 'scheduled' else 'failed' end;
  update public.rose_social_posts set state=s,reason=code,claim=null,next_at=case s when 'scheduled' then clock_timestamp()+interval '5 minutes'*p.attempts end where id=p.id;
 elsif p.state in ('sending','needs_review') and p_result='sent' and p_remote ~ '^[0-9]+(_[0-9]+)?$' then
  s:='sent'; update public.rose_social_posts set state=s,reason=null,remote_id=p_remote,sent_at=clock_timestamp(),readback='pending',next_at=clock_timestamp(),claim=null where id=p.id;
 elsif p.state='sending' and p_result='refused' then s:='failed'; update public.rose_social_posts set state=s,reason=code,claim=null where id=p.id;
 elsif p.state='sending' then s:='needs_review'; update public.rose_social_posts set state=s,reason=coalesce(code,'no_answer') where id=p.id;
 elsif p.state='removing' then s:=case p_result when 'removed' then 'removed' else 'remove_by_hand' end; update public.rose_social_posts set state=s,reason=code,claim=null where id=p.id;
 else return 'ignored'; end if;
 perform public.rose_social_log(p.id,s,code); return s;
end $$;
create or replace function public.rose_social_readback(p_post uuid,p_result text,p_permalink text default null) returns void
language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $$
declare r text;
begin
 update public.rose_social_posts set readback=case when p_result in ('matched','different') then p_result when readback_attempts>=5 then 'unreadable' else 'pending' end,
  permalink=coalesce(case when length(p_permalink)<=500 and p_permalink ~ '^https://(www\.)?(instagram|facebook)\.com/[^[:space:]]+$' then p_permalink end,permalink)
  where id=p_post and state='sent' and readback='pending' returning readback into r;
 if r in ('matched','different','unreadable') then perform public.rose_social_log(p_post,'readback_'||r); end if;
end $$;

do $$ declare f regprocedure; begin
 for f in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace and proname like 'rose\_social\_%' loop
  execute format('revoke all on function %s from public,anon,authenticated,service_role',f);
  if f::text ~ '^(public\.)?rose_social_(draft|approve|cancel|resolve|remove|configure|set_zone|switch|overview)\(' then execute format('grant execute on function %s to authenticated',f);
  elsif f::text ~ '^(public\.)?rose_social_(sweep|next|begin|report|readback)\(' then execute format('grant execute on function %s to service_role',f); end if;
 end loop;
end $$;
notify pgrst,'reload schema';
commit;
