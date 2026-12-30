# Campaign publication: database release runbook

For the person with production access. It covers `database/executive_publication_gate.sql` and `database/executive_publication_release.sql`. Status: rehearsed locally only, NOT APPLIED to production. A deployment or an owner decision is never implied by a PASS here.

Do not apply `database/private_image_intake.sql`. It is not part of this release. For adding it later, see `PRIVATE_IMAGE_LIBRARY.md`.

## Running a file in the Supabase SQL editor

- Sign in as usual, so the query runs as `postgres`. Any other owner is refused when there are approvals to clear.
- Paste the whole file into an empty tab. Select nothing, because the editor runs only the selected text. Press Run once and wait.
- Never run it statement by statement or remove `begin;` or `commit;`. Run whole, a failure at any point changes nothing. Run in pieces, more than half of the points where it can stop leave internal functions or tables open to visitors.
- If the editor offers to change the text, for example to add row security, decline. The files already do it.
- After an error, read the table under "If something goes wrong" and try again. Do not edit the file.

## Release

1. **Backup.** Complete the checklist below. Without a restored copy, stop here.
2. **First check.** Run `database/executive_publication_preflight.sql`. It only reads. Any `STOP` row ends the release until someone has dealt with it. Expect `REVIEW` rows the first time: see "Confirming a REVIEW row". `WAIT` for the worker is expected now. Read the `NOTE` rows: they say how many approvals will be cleared and how many campaigns will lose evidence because their product was edited.
3. **Pause.** Press Pause in Executive Command Center, or run `update public.rose_exec_settings set paused=true where id=true;`. This waits for a run in progress.
   - The schedule keeps firing. Paused runs do nothing, but the schedule still records them as succeeded.
   - Pausing also stops new claims in the coordination ledger.
   - It does not stop administrators. Ask them not to capture products or edit campaigns until step 6.
4. **Second check.** Run the pre-flight again. Continue only if the first row says `PASS`. Save the `RECORD` rows.
5. **Apply.** Run the gate file, then the release file straight after it. Then run `database/executive_publication_verify.sql`.
   - Put the same confirmed codes in it. Expect `WAIT`, with no `STOP` or `REVIEW`, because the worker is still paused.
   - Compare the `RECORD` rows. Products, administrators, agents, private artwork records (compared without the new image type), stored files, campaigns and tasks must be identical. The activity log grows by one row for each approval cleared.
   - If it says `STOP`, do not resume. Go to "Reverse".
6. **Resume.** Press Resume, or set `paused=false`. After ten minutes run the verification again. The first row must say `PASS`, and the last worker run must be later than the one recorded in step 4.
7. **Frontend.** Release it only with the owner's explicit approval, then do the live checks in IMPLEMENTATION_STATUS.md (sign-in, one test publication and take down, Safari on an iPhone).
   - Check the comparison with private photos (PR #36, needed only if it is part of the release). With synthetic pictures, as an administrator: register one picture as a private likeness, then import a different one as campaign artwork. That must work. Then import the likeness picture itself as campaign artwork. It must be refused as the same picture as a private photo. Then try a copy of the likeness that carries other hidden data or was exported again: it must be refused too. If either result differs, do not publish: take the frontend back.
8. **Image types.** Artwork imported before this release has no image type, so its campaign says "Evidence incomplete" and cannot be reviewed. Open each image in Creative Production, choose how it was made, and save. This lists them:
   `select a.id,c.product->>'name' as product from public.rose_exec_assets a join public.rose_exec_campaigns c on c.id=a.campaign_id where a.kind='campaign_image' and a.image_type is null;`

If the gate file is ever applied again, apply the release file straight after it. If the artwork update below was applied, apply that one again too, last. If `database/executive_artwork_children.sql` was applied as well, use `database/executive_artwork_children_repair.sql` in place of both (`PRIVATE_IMAGE_LIBRARY.md`, step 3).

## Artwork update: who is shown, and corrections

`database/executive_artwork_people.sql` goes on top of the released gate and release files. It adds the product-only choice and the correction controls. Existing approvals and live campaigns stay as they are; the file stops itself without changing anything if one would change.

The website and this file may go live in either order. Until the file is applied, Creative Production says that product-only artwork is not available yet, and everything else works as before.

1. **Backup.** Complete the checklist below.
2. **First check.** Run `database/executive_artwork_people_preflight.sql`. Continue only on `PASS`, and keep the `RECORD` rows.
3. **Apply** the file as `postgres`. The worker does not have to be paused. If it reports a lock timeout, nothing was changed: run it again.
4. **Verify** with `database/executive_artwork_people_verify.sql`. Expect `PASS`, and the same `RECORD` rows. From now on use this file in place of `executive_publication_verify.sql`. It also fits after the optional `database/executive_artwork_children.sql` (`PRIVATE_IMAGE_LIBRARY.md`, step 3).
5. **Undo**, only if needed: `database/executive_artwork_people_rollback.sql`, before any other rollback file except `database/executive_artwork_children_rollback.sql`, which comes first if that update is installed. It deletes nothing. Product-only campaigns leave the website and are blocked again, approvals of artwork with a recorded answer about people no longer count, and disabled references can be used again.

### Confirming a REVIEW row

The original rules on `shopping_offers` and `shop_admins`, and Supabase's own settings on stored files, are not recorded in this repository. The check files therefore print them and never pass them by themselves.

1. Read everything after "Found:". In each row the rules come first and the settings last. Rights such as `rawdDxt` for `anon` are the Supabase default and are safe only because row security is on and the rules limit them (r read, a insert, w update, d delete, D truncate, x references, t trigger).
2. Read the rows with `WARNING` first. They are listed at the top and are not routine. If you cannot say why such a rule or function is safe, do not confirm it.
3. Confirm only when each statement is true:
   - **Products:** every rule that changes products is only the administrator test, with no OR: a row in `shop_admins` whose `user_id` equals `auth.uid()`. Visitors can read published products only. A rule such as "published and (no date or date has passed)" also gets a `WARNING` row because it contains OR: check that "published" applies to every way through it. No trigger changes a product by itself.
   - **Unusual rule:** the rule is something else, for example a function. It is safe only if every way through it needs an administrator. Look for OR, NOT, `IS NOT NULL`, and tests that do not mention the caller. Then read the row of every function it names. If it reads another table, check in the Table Editor that website users cannot change that table.
   - **Administrator list:** a person can read their own entry and nothing more. A rule that lets the website add, change or delete administrators is always `STOP`.
   - **Stored files:** the triggers and rights are Supabase's own. Any rule printed here cannot reach `rose-executive-assets` or `rose-campaign-public`.
   - **Unexpected columns:** none changes by itself, such as a view counter. Each one becomes part of every approval, so a change ends the approval.
   - **Function rows:** every function that runs with its owner's rights is listed, whatever it does, and every function that a rule, trigger, default, constraint or view on these tables, or a custom aggregate, uses. A `WARNING` marks the ones that visitors or signed-in users can call and that reach these tables. Read the whole body (` ⏎ ` marks a line break). A function that visitors or signed-in users can call, or that runs at sign-up, must not add administrators, change products or return private data. A function used in a rule must be true for administrators only.
   - **View rows:** a view "that ignores the rules of the tables it reads" shows everything in its definition to everyone listed under rights.
   - **`auth.uid()`:** it only reads the ID (`sub`) from the signed-in person's token. Supabase's own version is written a little differently from the test copy, so expect this row once.
4. Put the 12-character code in the first line of the query: `(values (''),('0123456789ab'),('ba9876543210'))`. Run it again. The row then says `PASS`, "Confirmed by a person".
5. Record who confirmed which code, and when, with the release notes. Do not commit codes to this repository.

A code covers the full text, also what is too long to print, and the owner and rights. If any of it changes, or the body of a function or view it depends on, a row says `REVIEW` again. If you are not sure, do not add the code.

"File rules for other buckets only" is a `NOTE`. Those rules are provably limited to other buckets, but read them too.

### STOP rows that may be harmless

`STOP` rows cannot be confirmed. Some mean "this cannot be proved from the text", not "this is dangerous". Each change below is a change to the live project: get the owner's approval first, make it on its own, then run the pre-flight again.

| What it says | Why | How to resolve it |
| --- | --- | --- |
| A file rule for another bucket, with `NOT`, `CASE`, `LIKE`, `<>`, a function around the bucket name, or a bucket name that contains `#` or brackets | Only `bucket_id = 'name'` or a list of names, joined with AND anywhere, or with OR when every side names a bucket, proves the limit | Rewrite the rule so that it starts with `bucket_id = 'name' and (...)` |
| A file rule that names one of the two campaign buckets | Only the rules in this repository may | Remove it, or move its other buckets to a rule of their own |
| A product rule for one email address, or for a claim in the token | It does not use the administrator list | Replace it with the administrator test |
| A rule that lets administrators change the administrator list | The website never needs it, and one mistake there gives everything away | Remove it. Manage administrators in the SQL editor |
| `may create objects in the public schema` | Older projects allowed this for everyone. Someone could add a function that other code finds by name | `revoke create on schema public from public;` and from `anon` or `authenticated` if named |
| `OWNED BY ... which the website can act as` | An owner can ignore row security | `alter table ... owner to postgres;` |
| Any "Exactly as released" row | The live project differs from the files in this repository | Find out why. Apply the repository's version, or change the repository and rebuild with `bash tests/db/rehearsal-checks.sh --rebuild` |

### What changes in existing data

| Step | Rows that change |
| --- | --- |
| Pause, resume | `paused` in the one settings row |
| Gate file | Campaigns marked `ready` go to `queued`. Completed quality results without a valid review, which is all of them the first time, go to `queued` and are emptied. Each old value and note is copied to `rose_exec_events` as `review_gate_reset`. A new empty column, `gate_checked_at`, appears on campaigns, and `image_type` on artwork records. One sentence, "Digitally generated product illustration where applicable.", is removed from drafted captions |
| Release file | None. It adds one empty public bucket |
| First worker run | Normal processing. Campaigns whose product was edited without the old worker noticing lose their artwork, link and review evidence |

Products, administrators and stored files are never changed. Artwork records only gain the empty `image_type`.

## Reverse

1. Take live campaigns down in Executive Command Center and delete their public files there. After step 4 only the Storage dashboard can delete them.
2. Roll back the frontend.
3. Pause the worker and leave it paused. The old worker discards evidence that was attached after a refresh, and the old rules let free text alone mark a campaign ready.
4. Run `database/executive_publication_release_rollback.sql` first, then `database/executive_publication_gate_rollback.sql`.
5. Run the pre-flight. `PASS`, with a note about kept history, means the previous functions are back.

- **Kept:** products, campaigns, evidence, reviews, publication history, activity log, recorded image types.
- **Not put back:** approvals cleared by the gate file, whose old values are in the activity log, and the sentence removed from captions.
- **Lost:** the worker failure list.
- **Applying again later:** needs an empty public bucket. Unchanged approvals are valid again, but nothing is republished until an administrator presses Publish.

**The order matters, and nothing enforces it.** If the gate was rolled back first, campaigns disappear from the website but stay marked live, and applying the gate again shows them without a new Publish. Before anything else, run `update public.rose_exec_releases set state='down' where state='live';`. Then apply the gate and release files again and reverse in the right order.

## If something goes wrong

| What you see | Meaning | Do |
| --- | --- | --- |
| `canceling statement due to lock timeout` | Something was using the tables for more than 3 seconds. Nothing changed | Check that the worker is paused, close other editor tabs, run the file again |
| `duplicate key value violates unique constraint "pg_type_..."` or `"pg_class_..."` | Two people applied it at the same moment. One succeeded | Run the verification |
| `Apply executive_publication_gate.sql first` | Wrong order. Nothing changed | Apply the gate file, then this one |
| `Executive administrator access required` | Not running as `postgres`. Nothing changed | Use the project's normal SQL editor session |
| `must be owner of table objects` | This account may not create storage policies. Nothing from this file changed | Stop. Run the gate rollback if you are not continuing today |
| `Bucket rose-campaign-public still holds files` | Files from an earlier rollback | Delete them in the Storage dashboard, then run it again |
| Connection lost, or no answer | It either finished completely or changed nothing | Run the verification. If functions are missing, run the pre-flight and apply again |
| Verification lists missing or different functions after a piecewise run | Partly applied | Run both whole files again, then the verification |

## Backup and restore checklist

The database backup must contain:

- [ ] `public`: tables, data, functions, views, triggers, policies and grants. At least `shopping_offers`, `shop_admins`, every `rose_exec_*` table, and the content and banner tables.
- [ ] `auth`: the user accounts. `shop_admins` holds only their IDs, so without them no administrator can sign in.
- [ ] `storage.buckets` and `storage.objects`, and the policies on them. These are records about files, not the files.
- [ ] `rose_ops`, if installed.
- [ ] A copy of the schedule: `select jobname,schedule,command,username,active from cron.job;`

Separately, because a database backup does NOT contain them:

- [ ] Every stored file, downloaded from each bucket. Compare the number of files with `select bucket_id,count(*),sum((metadata->>'size')::bigint) from storage.objects group by 1;`
- [ ] Project settings: sign-in providers, redirect addresses, email templates, API settings and secrets. Record where they are kept, never their values.

Proof that it restores:

1. Note the start and end time of the backup. Nothing may be edited between the backup and step 4 of the release, or repeat it.
2. Check that the file is complete. `pg_restore --list` for a custom-format file, or the end of a text file, must show the last tables and policies.
3. Restore it into a separate, empty database that is not the live project. Do not ignore errors about missing tables, functions or data. Errors about managed Supabase roles or extensions are expected on a plain PostgreSQL server.
4. Run the pre-flight there with the session time zone set to `UTC`, and compare its `RECORD` rows with those from the live project. Counts and checksums must match. Its other rows can say `STOP` on a plain server.
5. Open a few downloaded files and compare their size with `storage.objects`.

**The warning about circular foreign keys.** A data-only export prints that `rose_exec_assets` has circular foreign-key constraints, because artwork points at its likeness photo in the same table. The export is complete. Tested here with synthetic rows:

- A full backup (tables and data together) restores without a problem. Prefer it.
- Data only, into empty tables from before this release: loads as it is, with every link intact.
- Data only, into tables that already have this release: the approval guards refuse it. In the restore session only, run `set session_replication_role=replica;` first, load in one transaction, then close the session. This also skips foreign key checks, so compare every count and checksum afterwards. The account needs the right to change that setting.

The counts and checksums do not depend on the language settings of either database.

A backup file holds personal data and unpublished work. Keep it private, never in this repository or an issue.

## What a PASS and the rehearsal cannot show

Tested only on local PostgreSQL 16 with a stand-in for Supabase; CI runs the same scripts on its own version. A PASS cannot show:

- that a backup exists or restores, or that stored files were copied;
- that a rule someone confirmed is really safe, or that every listed administrator should be one;
- that sign-in, hosted Storage, API settings, Edge Functions or the website work;
- anything about tables outside this release, including the coordination ledger and the content and banner tables;
- what is not followed: a name that a function puts together while running or writes as Unicode escapes; the rules of other tables that a rule or function reads; what Supabase's own functions and extensions do; triggers on other tables, unless they run with their owner's rights; rewrite rules on other tables; scheduled jobs other than the worker. Every function with its owner's rights is listed, but only a person can judge it;
- that a recorded image type is true. The database checks that there is one, not that it is right;
- which tables are sent out live through Realtime. Row security still applies there;
- that nothing changes after the check. Run it again immediately before applying.

Rehearse again after any change to these files, against a disposable local database:

```
export PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres
for t in release checks worker failures; do bash tests/db/rehearsal-$t.sh || break; done
bash tests/db/artwork-people.sh
```
