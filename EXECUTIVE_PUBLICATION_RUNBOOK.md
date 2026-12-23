# Campaign publication: database release runbook

For the person with production access. It covers `database/executive_publication_gate.sql` and `database/executive_publication_release.sql`. Status: rehearsed locally only, NOT APPLIED to production. A deployment or an owner decision is never implied by a PASS here.

Do not apply `database/private_image_intake.sql`. It is not part of this release.

## Running a file in the Supabase SQL editor

- Sign in as usual, so the query runs as `postgres`. Any other owner is refused when there are approvals to clear.
- Paste the whole file into an empty tab. Select nothing, because the editor runs only the selected text. Press Run once and wait.
- Never run it statement by statement or remove `begin;` or `commit;`. Run whole, a failure at any point changes nothing. Run in pieces, more than half of the points where it can stop leave internal functions or tables open to visitors.
- If the editor offers to change the text, for example to add row security, decline. The files already do it.
- After an error, read the table under "If something goes wrong" and try again. Do not edit the file.

## Release

1. **Backup.** Complete the checklist below. Without a restored copy, stop here.
2. **First check.** Run `database/executive_publication_preflight.sql`. It only reads. Any `STOP` row ends the release until someone has dealt with it. `WAIT` for the worker is expected now. Read the `NOTE` rows: they say how many approvals will be cleared and how many campaigns will lose evidence because their product was edited.
3. **Pause.** Press Pause in Executive Command Center, or run `update public.rose_exec_settings set paused=true where id=true;`. This waits for a run in progress.
   - The schedule keeps firing. Paused runs do nothing, but the schedule still records them as succeeded.
   - Pausing also stops new claims in the coordination ledger.
   - It does not stop administrators. Ask them not to capture products or edit campaigns until step 6.
4. **Second check.** Run the pre-flight again. Continue only if the first row says `PASS`. Save the `RECORD` rows.
5. **Apply.** Run the gate file, then the release file straight after it. Then run `database/executive_publication_verify.sql`.
   - Expect `WAIT`, with no `STOP`, because the worker is still paused.
   - Compare the `RECORD` rows. Products, administrators, agents, private artwork records, stored files, campaigns and tasks must be identical. The activity log grows by one row for each approval cleared.
   - If it says `STOP`, do not resume. Go to "Reverse".
6. **Resume.** Press Resume, or set `paused=false`. After ten minutes run the verification again. The first row must say `PASS`, and the last worker run must be later than the one recorded in step 4.
7. **Frontend.** Release it only with the owner's explicit approval, then do the live checks in IMPLEMENTATION_STATUS.md (sign-in, one test publication and take down, Safari on an iPhone).

If the gate file is ever applied again, apply the release file straight after it.

### What changes in existing data

| Step | Rows that change |
| --- | --- |
| Pause, resume | `paused` in the one settings row |
| Gate file | Campaigns marked `ready` go to `queued`. Completed quality results without a valid review, which is all of them the first time, go to `queued` and are emptied. Each old value and note is copied to `rose_exec_events` as `review_gate_reset`. A new empty column, `gate_checked_at`, appears on campaigns |
| Release file | None. It adds one empty public bucket |
| First worker run | Normal processing. Campaigns whose product was edited without the old worker noticing lose their artwork, link and review evidence |

Products, administrators, stored files and artwork records are never changed.

## Reverse

1. Take live campaigns down in Executive Command Center and delete their public files there. After step 4 only the Storage dashboard can delete them.
2. Roll back the frontend.
3. Pause the worker and leave it paused. The old worker discards evidence that was attached after a refresh, and the old rules let free text alone mark a campaign ready.
4. Run `database/executive_publication_release_rollback.sql` first, then `database/executive_publication_gate_rollback.sql`.
5. Run the pre-flight. `PASS`, with a note about kept history, means the previous functions are back.

- **Kept:** products, campaigns, evidence, reviews, publication history, activity log.
- **Not put back:** approvals cleared by the gate file. The old values are in the activity log.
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

The counts and checksums do not depend on the language settings of either database.

A backup file holds personal data and unpublished work. Keep it private, never in this repository or an issue.

## What the rehearsal cannot show

Tested only on local PostgreSQL 16 with a stand-in for Supabase. Not verified: the live database's actual columns, functions and permissions (the pre-flight reads them), hosted Storage and sign-in, the SQL editor itself, and any real backup.

Rehearse again after any change to these files, against a disposable local database:

```
export PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres
for t in release checks worker failures; do bash tests/db/rehearsal-$t.sh || break; done
```
