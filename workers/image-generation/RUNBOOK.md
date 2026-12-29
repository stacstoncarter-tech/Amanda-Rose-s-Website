# Image worker: production runbook

**NOT APPLIED and NOT DEPLOYED. Nothing here is approved by being written down.** Every step marked **Owner** needs Stacston's own approval first. Use the files of one named commit throughout.

The SQL blocks below are run word for word by `tests/db/image-production.sh` on a disposable database that already has the released gate, release and artwork files, with live data. That does not prove a hosted Supabase project behaves the same.

## What the hosted project must have

Looked up in the providers' documentation on 2026-12-23. None of it was checked on the real project.

| Needed | Where | Cost |
|---|---|---|
| `pg_cron` | Already used by the Executive worker | none |
| `pg_net` | Supabase, Database, Extensions. The check below says whether it is on | none |
| Vault | Part of Supabase. Holds the function's address and the wake-up key | none |
| Edge Functions | Part of Supabase; one function, `rose-image-worker` | within the free 500,000 calls a month |
| One Auth user for the worker | Step B | none |
| Cloudflare account on **Workers Free**, one token | Step C. | none |

### What keeps it always on

| Choice | At $0? | Use it? |
|---|---|---|
| Supabase schedule and Edge Function | Yes, within the free limits | **Yes.** No computer has to be on |
| `node worker.cjs` on the owner's Mac | Yes | Only as a reserve: the Mac must be on, awake and online, and holds the secrets |
| `rose_image_request` by hand, then `rose_image_wake()` | Yes | Yes, if nothing should start by itself. `automatic` stays false and the schedule file is not run |
| Vercel Hobby, GitHub Actions, Cloudflare Workers Free | Free, but not suitable | No. Reasons in `README.md` |

From general knowledge, not looked up again: Supabase may pause a free project after about a week without use. Then nothing runs, this worker included.

### Not proven

- Anything on a hosted project: deploying the function, its limits, sign-in, Storage, `pg_cron`, `pg_net`, Vault.
- Days of running without anyone watching, and the real free allowance being used up.
- That a picture of a real product is accurate, or that a model follows "no person" every time. A person must look.

## Who does what

| Who | Does |
|---|---|
| Owner | Approves steps A, D, F and H, one at a time. Confirms the Cloudflare plan and terms. Looks at the first image |
| Mac session | Everything on the live project: backup, SQL, worker account, secrets, function |
| Cloud session | Prepares the commit, reads the results, never holds production keys |

`<angle brackets>` mark what to fill in. Never put an ID, address, password, key or token into this repository, a pull request or a chat.

## How it runs

Every five minutes `pg_cron` asks the database whether an image is due. Only then does the database wake a Supabase Edge Function. The function signs in as the worker account, makes at most one picture through Cloudflare, stores it privately as an AI draft, signs out and ends. The draft then waits: a person must look at it, record who is shown, attach it and approve it. No computer has to be on. Why this way: see "Where the worker runs" in `README.md`.

## Before starting

- The website release is finished and stable, and `executive_artwork_people_verify.sql` says `PASS`.
- The files already applied, in this order: `executive_publication_gate.sql`, `executive_publication_release.sql`, `recurring_schedule_keep_drafts.sql` (it does not depend on the others), `executive_artwork_people.sql`. The queue comes last. Without the artwork file it stops and changes nothing.
- The Private Image Library comes before the queue, by its own runbook and its own approval (`PRIVATE_IMAGE_LIBRARY.md`). The queue also installs without it, but then nothing recognises a private photo offered as a product picture under another name: only the administrator's confirmation "no person in it" stands. If the library comes later, run `image_generation_queue.sql` once more after it: only then are the library's files remembered. The status file says `STOP` until that is done.
- No saved likeness is needed. `likeness_transfer` stays off, so no request may show a person.
- The files, compared with `shasum -a 256` before use:

| Order | File | SHA-256 |
|---|---|---|
| 1 | `database/private_image_intake.sql` | `bbd11a25c9a77f9e519460895364c5797d7fe2dee1cd7206446d3e81b70c39b7` |
| 2 | `database/private_image_library.sql` | `cfab3250063ba28c3c083bfbe9bc56f2f329183ed1203758871644cd29d5abfc` |
| 3 | `database/image_generation_queue.sql` | `2a1035a4bb16b455862ad31c13210c4c6e753994f86a97b813442c8a5fd26324` |
| 4, step F only | `database/image_generation_schedule.sql` | `70208f23143d463e858662f78ca3cebca6f457ea24225afbf20db667f7f79a4b` |
| undo 1 | `database/image_generation_queue_rollback.sql` | `7b73c221d881f1291f5df3576ec6d7e674ec08fde9264ee39cfa06fee6da880a` |
| undo 2 | `database/private_image_library_rollback.sql` | `d0b715d1841a7693552988e0795814c4e34f263304635cfd0fe90456baa052a6` |
| undo 3 | `database/private_image_intake_rollback.sql` | `5d4150ef1b92c0e351e6a8acc02aa5ff34aa54490d35ef775041666a93f71797` |
| check | `database/executive_artwork_people_verify.sql` | `04852beafeb8dd9c8af4dd4ea1a90638ce3b3f261eff69e9f9229ecb348c1e06` |
| check | `database/image_generation_status.sql` | `39d3ee9ecc873ac14b56de7b0c12e4b886759893bcef191665d2dba294d0ffb0` |

The packed function of the same commit: `53c41d9a31a39d3e47bc6715a55d17d474382547afec0b1035bd005ad06fd3f7`.

- Read-only check. All three must be true:

```sql step=extensions
select to_regclass('cron.job') is not null as pg_cron,exists(select 1 from pg_proc where pronamespace=to_regnamespace('net') and proname='http_post') as pg_net,
 to_regclass('vault.decrypted_secrets') is not null as vault;
```

If `pg_net` is false, turning it on is part of approval A.

## A. Database — Owner approves

1. Take a backup and restore it somewhere, as in `EXECUTIVE_PUBLICATION_RUNBOOK.md`.
2. Run `database/executive_artwork_people_verify.sql` with the confirmed codes. It must say `PASS`; with the library applied `REVIEW`, with 0 to stop, 0 to wait and exactly 30 to review, all named "Function rose_private_image_…". Save the `RECORD` rows.
3. Run `database/image_generation_queue.sql`, the whole file at once. It waits at most three seconds for a lock; if it says so, run it again.
4. Run the verify file **from the same commit** again. The result must be the same as in step 2: that version knows the queue, so the queue adds no row to review. The version that came with the library does not know the queue: it shows two `STOP` rows, "triggers" and "No unsafe rule …", and 48 more `REVIEW` rows, 78 in all. The `RECORD` rows must be identical, apart from what the Executive worker did meanwhile.
5. Run `database/image_generation_status.sql`. Expect `LOOK` for one reason only: no worker account yet. The engine is off.

Two files check different things. Neither replaces the other, and an error message instead of a table counts as `STOP`:

| File | Proves |
|---|---|
| `executive_artwork_people_verify.sql` | The release and the artwork update are as published; the queue's functions, who may call them, and the queue's trigger and file rules on the release's own tables |
| `image_generation_status.sql` | The queue's own eight tables: rights, row security, history protection, columns and limits, budget. Also likeness transfer, the worker account, the engine and recent results |

Do not use these while the queue is applied; they answer for an earlier state:

| File | Says |
|---|---|
| `executive_publication_verify.sql` | `STOP`. Since the artwork update: "Functions are the released versions", "No unknown functions", "No approval without a valid review" and "columns and constraints". With the queue also "triggers" and "No unsafe rule …" |
| `executive_artwork_people_preflight.sql` | `STOP`, in the same six rows |

Never roll back the artwork update with the queue on top. If it happened: no image is made (`artwork_update_missing`); run the queue's rollback, then `executive_artwork_people_preflight.sql` must say `PASS`.

Nothing can be made yet.

## B. Worker account

1. In Supabase, Authentication, add a user with an e-mail address the owner controls and a random password of 40 characters or more. Confirm it there. It is used for nothing else.
2. Register it. One row must come back:

```sql step=worker
insert into public.rose_image_workers(user_id,label) select u.id,'Image worker' from auth.users u
 where u.email='<worker e-mail>' and not exists(select 1 from public.shop_admins a where a.user_id=u.id) returning label;
```

**Never** add this account to `shop_admins`.

## C. Secrets and function

1. Make a wake-up key: `openssl rand -base64 48 | tr '+/' '-_'`.
2. In Supabase, Edge Functions, Secrets, save these six. `SUPABASE_URL` is already there.

| Name | Value |
|---|---|
| `ROSE_API_KEY` | the project's publishable key |
| `ROSE_WORKER_EMAIL`, `ROSE_WORKER_PASSWORD` | the account from B |
| `ROSE_WORKER_KEY` | the wake-up key |
| `CLOUDFLARE_ACCOUNT_ID` | 32 characters |
| `CLOUDFLARE_API_TOKEN` | a **new** token with Workers AI permission only. Any token that was ever pasted into a chat must be deleted in Cloudflare, not reused |

3. In Supabase, Vault, save `rose_image_worker_url` (`https://<project>.supabase.co/functions/v1/rose-image-worker`) and `rose_image_worker_key` (the same wake-up key). Use the Vault page, not SQL, so that they do not end up in a query history.
4. Build and deploy from the named commit. Compare the printed SHA-256 with the one the cloud session reports for that commit:

```
node workers/image-generation/build.cjs /tmp/rose-function && cd /tmp/rose-function
supabase functions deploy rose-image-worker --no-verify-jwt --use-api --project-ref <project>
```

`--no-verify-jwt` is needed because the database calls it with the wake-up key instead of a sign-in. Without that key it answers 401 and does nothing.

5. Check the secrets. The engine is still off, so this makes no picture and does not contact Cloudflare. The database sends the function its own copy of the wake-up key; no secret is shown:

```sql step=ping
select net.http_post(url:=(select decrypted_secret from vault.decrypted_secrets where name='rose_image_worker_url'),body:='{}'::jsonb,
 headers:=jsonb_build_object('content-type','application/json','x-rose-worker-key',(select decrypted_secret from vault.decrypted_secrets where name='rose_image_worker_key')),timeout_milliseconds:=10000) is not null as sent;
```

Wait one minute, then:

```sql step=secrets
select case when r.id is null then 'No answer yet. Wait and run this again'
 when r.status_code=401 then 'WRONG: the wake-up key is missing in the function, or differs from the one in Vault'
 when r.status_code=500 then 'WRONG: a setting is missing in the function, or CLOUDFLARE_ACCOUNT_ID is malformed'
 when r.status_code is distinct from 202 then 'WRONG: the function was not reached. Check the address in Vault and that it is deployed'
 when not exists(select 1 from public.rose_image_workers w where w.active and w.last_seen_at>=r.created-interval '5 seconds') then 'WRONG if it stays after a minute: the function could not sign in. Check the publishable key, the worker e-mail and password, and step B'
 else 'RIGHT: address, wake-up key, publishable key, worker e-mail and password' end as secrets
 from (select 1) one left join lateral (select id,status_code,created from net._http_response where created>clock_timestamp()-interval '10 minutes' order by id desc limit 1) r on true;
```

Go on only at `RIGHT`. A plain web request without the key is no check: it gets 401 even when the key was never saved. The two Cloudflare values are only proven by the first image in F. If Cloudflare refuses them, nothing is made, the status check says `STOP` with `provider_configuration`, and that day's 110 neurons stay counted, so the next try is the next day.

## D. Allow exactly one image — Owner approves

The owner confirms in writing that the Cloudflare account is on **Workers Free** and that the terms in `README.md` were read. Then, with their words and the date:

```sql step=engine
update public.rose_image_limits set daily_neurons=110 where provider='cloudflare';
update public.rose_image_engines set commercial_use=true,enabled=true,automatic=false,
 free_plan_confirmation='<who confirmed the Free plan, how and when>',terms_confirmation='<who read the terms, and when>' where id='cloudflare-klein-4b' returning id,enabled,automatic;
```

110 neurons is one image. The database refuses a second one that day.

## E. One made-up product

1. Create it as a draft, so that the shop never shows it:

```sql step=product
insert into public.shopping_offers(name,category,url,image,description,status,catalog) values('TEST made-up teal mug','home','https://shop.example.com/made-up-mug','https://example.com/i.png',
 'Made-up test product: a plain cylindrical teal mug with one wide white band around the middle and one handle.','draft','{"brand":"Made-up Brand"}') returning id;
```

2. Wait for the Executive worker's next run (five minutes). It prepares the campaign by itself.
3. Upload the drawn mug picture to `rose-executive-assets`, as `generation-references/<random UUID>.png`. It must be at most 5 megapixels and show no real product or person. Check it; `plain_md5` must be true. If it is false, the upload was made in parts: delete the file and upload it in one normal request.

```sql step=upload
select btrim(metadata->>'eTag','"') ~ '^[0-9a-f]{32}$' as plain_md5,metadata->>'mimetype' as type,metadata->>'size' as size from storage.objects
 where bucket_id='rose-executive-assets' and name='generation-references/<picture>.png';
```

4. Give the permissions. There is no page for this yet, so it runs in the owner's name: only after the owner approved these exact words, and the notes must say so. The last line must show `"allowed": true` and `"subject": "no_person"`.

```sql step=permissions
begin;
select set_config('request.jwt.claim.sub','<owner user ID>',true);
select public.rose_image_authorize_reference('product',(select id from public.shopping_offers where name='TEST made-up teal mug'),'generation-references/<picture>.png',null,
 '{"rights":true,"exact_product":true,"no_person":true,"provider_transfer":true}','Drawn picture of a made-up mug. Approved by the owner on <date>');
select public.rose_image_set_brand_rule('brand','Made-up Brand',true,false,'Made-up test brand. Approved by the owner on <date>');
select public.rose_image_set_brand_rule('retailer','shop.example.com',true,false,'Made-up test shop. Approved by the owner on <date>');
select public.rose_image_outlook(c.id) from public.rose_exec_campaigns c join public.shopping_offers o on o.id=c.product_id where o.name='TEST made-up teal mug';
commit;
```

## F. The first image — Owner approves

```sql step=request
begin;
select set_config('request.jwt.claim.sub','<owner user ID>',true);
select public.rose_image_request('first-image-<date>',c.id,1,'cloudflare-klein-4b') from public.rose_exec_campaigns c join public.shopping_offers o on o.id=c.product_id where o.name='TEST made-up teal mug';
commit;
select public.rose_image_wake();
```

The last answer must be `called`. After a minute:

```sql step=result
select j.status,j.error_code,j.attempts,j.neurons_reserved,a.image_type,a.people,(select coalesce(t.output->>'asset_id'=j.asset_id::text,false) from public.rose_exec_tasks t where t.campaign_id=j.campaign_id and t.kind='image') as attached,
 (select count(*) from public.rose_exec_reviews r where r.campaign_id=j.campaign_id) as reviews,
 (select t.reason from public.rose_exec_tasks t where t.campaign_id=j.campaign_id and t.kind='image') as image_task
 from public.rose_image_jobs j left join public.rose_exec_assets a on a.id=j.asset_id order by j.created_at desc limit 1;
```

Expect `succeeded`, no code, 1 attempt, 110 neurons, `ai`, `people` empty, not attached, 0 reviews, and an image task that says an AI draft is waiting. `people` is empty on purpose: nothing here can see who is in a picture.

## G. Checks after the first image

- [ ] The owner opens the picture in Creative Production. It is labelled AI, and people are "not recorded"
- [ ] It cannot be attached yet, and the page says "Look at the picture and say who is shown". Linking a likeness reference does not replace that answer. **If anyone is shown, stop here:** leave it unattached and do not use it
- [ ] If nobody is shown: under "People", choose "No person is shown" and save the correction. Then open it again, look closely and attach it. Compare every detail with the reference picture
- [ ] It still needs the combined review. Do not approve this made-up product
- [ ] The product is still a draft, and nothing was published
- [ ] `database/image_generation_status.sql`: `PASS` or `NOTE` in every row, 110 neurons
- [ ] Cloudflare's dashboard, Workers AI: about 110 neurons today, plan Workers Free, no charge
- [ ] `database/executive_artwork_people_verify.sql`: `PASS`, or with the library only its 30 rows to review
- [ ] Edge Function log: only events, numbers and codes. No address, prompt, key or name

Then retire the test. The worker archives the campaign on its next run. History stays.

```sql step=retire
update public.rose_image_engines set enabled=false where id='cloudflare-klein-4b';
update public.rose_image_references set withdrawn_at=clock_timestamp() where role='product' and withdrawn_at is null and product_name='TEST made-up teal mug';
update public.shopping_offers set category='codes' where name='TEST made-up teal mug' and status='draft';
```

## H. Automatic operation — Owner approves

1. For each real product: an exact picture with rights, a brand rule and a retailer rule, as in E. No rule means no image.
2. Start with five images a day:

```sql step=automatic
update public.rose_image_limits set daily_neurons=550 where provider='cloudflare';
update public.rose_image_engines set enabled=true,automatic=true where id='cloudflare-klein-4b' returning id;
```

3. Run `database/image_generation_schedule.sql`.

## Watching it

Run `database/image_generation_status.sql` daily for the first week, then weekly. `STOP` means: use the stop switch, then find out why. Also:

- Schedule: `select status,return_message,start_time from cron.job_run_details where command like '%rose_image_wake%' order by start_time desc limit 5;`
- Answers of the function: `select status_code,error_msg,created from net._http_response order by created desc limit 5;` 202 is right, 401 means that the two wake-up keys differ, 500 that a setting is missing.
- Cloudflare's dashboard: neurons and plan, weekly.
- Waiting requests with status `called` every five minutes but no progress: the function cannot sign in. Look at its log.

## Stop switches

| How fast | What | Effect |
|---|---|---|
| Next step of the worker | the block below | No new call. A call already made is counted, and its picture is not used |
| Same, from the website | Pause in Executive Command Center | Also stops the Executive worker. A picture already paid for is still saved as a draft |
| Without the database | Delete the Cloudflare token | Every call fails at once |

```sql step=stop
update public.rose_image_engines set enabled=false where kind='cloudflare';
update public.rose_image_workers set active=false;
```

To stop waking it as well: `select cron.unschedule('rose-image-worker');`

## Rollback

Order: this queue first, always. Only then, if needed at all, `private_image_library_rollback.sql`, `private_image_intake_rollback.sql`, `executive_artwork_people_rollback.sql`, and after that the release's own rollback files.

If the library was undone under the queue by mistake, nothing private is sent: every likeness is refused. A product picture is still compared with the photos the uploader knows, until the uploader is undone as well, and with every private file the queue remembered. After installing the library again, run the queue file again.

The queue remembers size and checksum of the library's private files, also after they are deleted. This rollback removes that memory with the tables, unless other history keeps them. A later installation remembers only the files that exist then.

1. Stop, as above.
2. Run `database/image_generation_queue_rollback.sql`. It also removes the schedule. Without history the tables go too; with history they stay, readable by administrators only.
3. Run `database/executive_artwork_people_verify.sql`: `PASS`, or with the library still applied the 30 rows to review and nothing to stop.
4. Delete the function and its six secrets, the two Vault secrets, the worker account and the Cloudflare token.

Drafts stay, attached or not, and typed AI. But the database then no longer enforces two rules for them: an administrator could change the type, or link a likeness reference instead of saying who is shown. The pages still ask for both. Answer or leave unattached every waiting draft before a rollback. Live campaigns are not touched. The queue can be applied again later; then run the status file, which reports copies saved in between with another type or without an answer.

## Replacing a secret

| Secret | How | Meanwhile |
|---|---|---|
| Cloudflare token | Make a new one, save it in the function's secrets, delete the old one | A refused token stops calls for an hour. To go on sooner: `update public.rose_image_limits set stopped_until=null,stop_reason=null;` |
| Worker password | Set a new one in Authentication, then in the function's secrets | Requests wait; no attempt is used |
| Wake-up key | Save the new one in the function's secrets, then in Vault | Answers 401 until both match |

Replace all three at once if anyone who should not have seen one has, and at least yearly.
