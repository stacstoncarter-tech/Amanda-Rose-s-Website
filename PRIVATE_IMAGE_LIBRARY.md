# Private image upload and library

`bulk-upload.html` records private photos. `image-library.html` sorts them and turns one chosen photo into a private likeness or pose reference. Status: tested locally with made-up pictures only. NOT APPLIED and NOT DEPLOYED. No public or existing admin page links to them yet; add links to `executive.html` when the SQL is applied.

## Where originals are kept

One setting, `rose_private_image_settings.store`, read by one small file, `rose-image-storage.js`.

- `external` (default, recommended): the original stays with the owner, in Google Drive, iCloud or on a computer. The website keeps the checksum, size, type, file name, tags and a private JPEG preview of up to 1024 pixels without location or camera details. To make a reference, the administrator picks the same file again and its checksum must match. Google Drive is not connected, and no link to a file or album is stored.
- `website`: the unchanged original goes to the private bucket. Change with `update public.rose_private_image_settings set store='website';`. It affects new uploads only.

For one import, a person can tick "Do not save previews for this batch". Then no picture is kept at all, only details, in either setting. The library cannot show such a photo.

Rough size per 1,000 photos: originals 2 to 4 GB, previews 0.1 to 0.25 GB. The Supabase free plan has 1 GB for all files, and the database stops this bucket at 500 MB. In `website` mode the library downloads whole originals to show them, which also uses the monthly transfer allowance.

HEIC: a preview needs a browser that can open the photo, which is Safari. Elsewhere the page says so and records nothing for that photo. A HEIC photo, or one over 10 MB, becomes a JPEG copy when it is made a reference, and the record says so.

## What makes a reference

A person marks who is in the photo: Amanda alone, other people, a child, or unsure. Nothing is guessed. Only "Amanda alone" with written permission can become a reference, for a likeness or a pose, and the database checks this again when saving. Marking "Amanda alone" a photo that was ever marked a child or other people needs an extra confirmation. Every change of this mark is recorded with the account and time.

Image services: a photo that shows, or may show, a child must never be sent to one. `rose_private_image_lookup` answers this for a checksum as `people_ok`, which is true only for "Amanda alone". Unmarked, unsure and deleted photos count as "may show a child". Callers must refuse unless it is true. They must also refuse any picture whose note, evidence or activity log contains `[Shows a child:` or `[Shows another adult.]`, and any artwork recorded in `rose_exec_assets.people` as `children`, `adults` or `amanda_adults`.

Campaign artwork: the same rule, with one exception for real photos and a confirmed permission. See "Children in a campaign".

One shared check, `mayUse` in `rose-executive-reference.js`, stands in every way a picture becomes a reference or artwork:

1. The library is asked by the checksum of the exact file. A photo it knows passes only when `people_ok` is true, whatever a person answers. Artwork whose photo is marked "A child" and not set aside goes on to the question; "No" is then refused.
2. For any other picture a person sees that picture and answers "Does this picture show a child?" with "No", "Yes, only our own", "Yes, other children too" or "Not sure". "Not sure" and no answer refuse it. The others are recorded as `[No child is shown.]`, `[Shows a child: our own.]` or `[Shows a child: others too.]` in the note or evidence of that record. Every answer that a child is shown, and every answer given at approving or publishing, also goes into the activity log (`artwork_child_answer`) with the checksum of the file; the approval stays valid. An answer that a child is shown counts for that file in every campaign and outweighs every "No", whichever came first. A "No" counts only for its own campaign. If the log cannot be read, nothing is saved, approved or published.
3. Artwork marked "No person is shown" is not asked about. The library is still asked.

### Children in a campaign

Allowed only as campaign artwork, only as a real photo or one that was only cropped or had text added (a second question asks whether a layout is a collage; a collage is refused), and only with Amanda or with no adult at all. Never as a likeness or pose reference, never made or changed with AI, and never sent to an image service.

- When the picture is approved for a campaign, the permission is asked for, with the picture and the text that visitors will read. Without it there is no approval. Publishing asks if it is missing.
- **Only our own children:** a parent agrees that the photo becomes public on the website and may be used in posts with a shopping link.
- **Other children too:** a parent or guardian of every other child gave written permission for exactly this use, and one line says where that permission is kept. Never write the name of a child there. The page points at words that look like a name and refuses links, but cannot recognise every name. A second question asks whether our own child is in it too; then a parent has to agree as well.
- Both also state that the photo shows no school name, address or other detail that tells where a child is, and that the text names no child.
- It is asked once for each campaign and exact file, so a second campaign with the same photo asks again. Within a campaign, publishing after approving does not ask again, unless the file, the public text or the image type changed, or the confirmation ended.
- Recorded in the evidence of the review and in the activity log (`artwork_child_answer`): `[Permission to publish confirmed.]` with the answer, the account, the time, a code for the public text, the image type, the wording, the place and the checksum. Only administrators can read these. The page cannot know whether someone is a parent or whether the paper exists; it records who said so.
- **A permission is withdrawn:** press "Take down" on every campaign with this photo. That ends the confirmation for this file in every campaign, so it cannot be published again without a new one. "Reject" ends it in the same way. Rejecting or taking down also records which file the campaign used, if no line says so yet; if that fails, the page says so and the campaign is still rejected or taken down. A second campaign that is still live stays live until it is taken down too. Posts on other sites have to be deleted there, and copies that others made cannot be taken back.
- The public file is named by a random-looking code, never by the name of the chosen file.
- Once a picture is saved, a "Yes" stays with the file and cannot be undone. The question says so. A new picture that is refused, such as an AI picture or a collage, leaves nothing behind. For a picture that is already saved, and for a reference photo, a "Yes" is kept even if the page then refuses, so that nobody can answer "No" later without noticing; the page then says "Your “Yes” was kept". If a "Yes" was wrong, choose another picture.
- Known limit: someone refused because of a collage can still save the same picture as "Real photo". The page cannot see the difference.
- **Only children, without Amanda:** a third answer to "Who is shown?", offered once `database/executive_artwork_children.sql` is installed (step 3 of the runbook). No likeness reference is asked for; the questions and permissions are the same as above. "No" and "Not sure" are refused, because they contradict the answer. The database itself accepts it only for a real photo or a layout, and only without a likeness reference. Visitors get the same three fields as for any picture, and never this answer.
- **Another adult** is in the picture as well: see "Other adults in a campaign".

### Other adults in a campaign

A real photo, or one that was only cropped or had text added, may show other adults, such as relatives, grandparents, friends or the owner. Two answers to "Who is shown?", offered once `database/executive_artwork_children.sql` is installed (step 3 of the runbook):

- "Amanda and another adult are shown, with or without children." The likeness reference of Amanda stays required.
- "Another adult is shown, with or without children. No Amanda." No likeness reference is asked for.

"Amanda is shown" now says "No other adult", so nothing more is asked there. A person in the background counts too.

- When the picture is saved, one question: does it show a child?
- When it is approved, one question with one line for where the permission is kept: every adult other than Amanda gave written permission for public use on the website and in posts, next to shopping links that can earn money. If our own children are in it, the same question also asks for the agreement of a parent. If other children are in it, it also covers the written permission for each of them, and a second question asks whether our own child is there too.
- Asked once for each campaign and exact file, and recorded like the permission for children, with `[Shows another adult.]` in the line. "Take down" or "Reject" of any campaign with the file ends every permission for it, for adults and children together.
- Never write a person's name in that line. Visitors get the same three fields as for any picture.
- Refused: "Not sure", collages, pictures made or changed with AI, and such a photo as a reference.
- Once a picture is saved or corrected as showing another adult, no other answer is accepted for that file and it cannot be a reference. The question names the chosen answer and says so before; "Not now" goes back. A refused save leaves nothing behind. If it was saved wrongly, choose another picture.
- The answer is written to the activity log after every check and right before the picture or correction is saved. If it cannot be written, nothing is saved; press save again. If only the last step fails, for example because the tab is closed at that moment, the answer stays in the log without a picture. That is harmless when it is true: the same picture can be saved again with it.
- Changing who is shown, the picture, the public text or the image type ends the confirmation: the permission is asked for again.
- If the same file is live in another campaign without that answer, the page names that campaign when the picture is saved.
- The library: a photo marked "Other people" can be used only with these two answers. "Amanda alone" contradicts them and is refused. "A child" is accepted when the question about a child is answered with "Yes". "Unsure" and unmarked photos are refused. A likeness reference must still be "Amanda alone".
- Pictures that are live, approved or saved already stay as they are, also those with a person made with AI.
- Limits: nobody but the person who saves the picture and the reviewer can see who is in it, or whether the paper exists. A direct administrator call can skip the questions, but not the rules about AI and the reference.

### Where it is checked

| Way in | Library | Question |
| --- | --- | --- |
| New reference in Creative Production | yes; a photo it knows is refused and made a reference in the library | yes |
| Reference made in the library | the database accepts only "Amanda alone" with permission | answered there |
| A disabled reference is allowed again | yes | if not answered before |
| New artwork | yes: chosen file, clean copy and the chosen likeness reference | if a person is shown |
| Clean copy of saved artwork | yes | if not answered before |
| Record corrected to an answer with a person | yes, and the likeness reference if there is one | if not answered before |
| Artwork linked to another likeness reference | the reference | no |
| Saved artwork is attached to a campaign | yes | if not answered before |
| Combined review, approval | yes | if not answered before |
| Publishing to the website | yes | if not answered before |

Not checked: a campaign that is live now, which stays as it is; the reference of artwork that is approved or attached already (the library page lists references marked as a child, other people or unsure for removal); any other correction, for example of a note or the image type, because the picture is checked again before it is attached, approved or published. Product pictures of shops are not campaign artwork. The phone page saves product details and an image address, never a file.

Only the answer that the function `rose_private_image_lookup` does not exist counts as "no library", which is the state of the live website. Any other failure, and no answer within 20 seconds, means "could not be checked": nothing is saved or published.

**The likeness reference is also checked in the database**, once `private_image_library.sql` is installed. Saving artwork with a reference, correcting artwork to another reference, and attaching artwork are refused unless the library says "Amanda alone" for the reference's photo and that photo is not set aside, being deleted or unfinished. This holds for direct calls too, and when the mark changes at the same moment: the later of the two waits for the earlier. The page shows the message of the database as it is.

- Only new or changed links and new attachments are checked. Existing artwork, approvals, live campaigns, taking down and publishing again stay as they are, also when a mark changes later.
- A reference that the library does not know is allowed.
- The database knows a reference that was made or listed in the library by its record. Any other it compares by file size and type, because it never sees the bytes. So it can, rarely, refuse a reference because a different photo has exactly the same size and type; choose another reference then. It does not know a photo that was deleted for good, or a re-saved copy. The page compares checksums and does recognise a deleted photo.
- It does not check the artwork picture itself, and not the answer about a child.

Limits: the check of the picture itself is in the pages, so a direct call by an administrator can pass it. A cropped, edited or re-saved copy has another checksum, so the library does not know it and only the person's answer counts. The recorded answer is text that an administrator can edit. A campaign that was taken down is checked again before it is published again.

PROPOSAL for a later campaign release, not built: `rose_exec_import_artwork` receives the answer and the checksum of the chosen file, refuses unless the answer is "no" and, when the library knows the checksum, unless `people_ok` is true, and stores both with the artwork; the other ways to register or correct artwork follow the same rule. This needs new campaign check files. It closes direct calls that leave the answer out, not false answers: the database never sees the picture.

A reference is the unchanged original and may hold location data, except a HEIC photo or one over 10 MB, which becomes a clean JPEG copy. Its path is written down before it is sent, so a copy that is never saved is listed at the top of the page. An older reference made in Creative Production is listed for removal when the same file is marked here as a child, other people or unsure. Creative Production refuses a direct reference upload of a photo that is in the library, but that check is only in the page. The database cannot compare checksums; it refuses such a reference only when artwork is made with it, as described above. Closing it properly belongs in a later campaign release, together with new check files.

Removing a reference names the live campaigns that use it. After the administrator confirms, they are taken down in the same step. If another campaign has gone live since, nothing changes and the page shows it.

## Deleting

- "Delete permanently" removes the stored picture or original and the tags, for one photo or many. A photo in use as a reference is refused until that reference is removed. The owner's own original is never touched.
- "Delete only the picture" keeps the record and tags. The page offers it when a photo is marked "a child" or "other people". It is never automatic.
- Files are deleted through the Storage API. If that stops half way, the page shows "Deletion not finished" with a button to continue, for any administrator.
- What stays: the checksum, who deleted it and when. Batch lists keep their counts and show "Deleted photo" instead of the name. A later import shows the photo as "Deleted earlier" and brings it back only if a person chooses "Import again".
- When the last photo of an import is deleted, the names of its duplicates and skipped files go too. "Remove file names" does it at any time.
- If the photo was a reference, the campaign's review history keeps its reference number, file path and technical file details for good, never the permission text written in the library. For a reference made directly in Creative Production, the note typed there stays in that history. Artwork made with it is not deleted.
- Database backups made before the deletion still hold the old record until they expire. Restoring one brings the record back, without the file.

## Release runbook

Status: rehearsed on a local database only. NOT APPLIED to production. Three separate steps, each only with the owner's approval.

**Order: the website first, then the SQL.** The new pages work without the SQL and at once ask about children, so nothing waits for the database. The SQL alone changes nothing that anyone sees while the library is empty. The other order also works; there is just no reason for it.

### Step 1: website

Merge and deploy as usual. No database step. Until step 2:

- Creative Production and Executive Command Center work as before and ask the question about a child. They need nothing else.
- `image-library.html` and `bulk-upload.html` open after sign-in, but show "Could not find the function public.rose_private_image_browse…" or "…rose_private_image_usage()… in the schema cache", with empty lists. Nothing can be uploaded. No other page links to them.

**Check that leaves nothing behind.** Sign in to Creative Production, open a campaign, fill in "Import campaign artwork" with a made-up picture and "Amanda is shown", press "Save artwork", and answer "Not sure". The question must appear once, and the page must say "a picture cannot be used while you are not sure whether it shows a child". Nothing is uploaded or recorded. It needs a saved likeness reference; if there is none, skip the check and say so in the report.

**Saving a test picture is optional** and needs the owner's separate approval, because it leaves a private record and a private file that no page can delete. See "A saved test picture" below.

### Step 2: database

| Order | File | SHA-256 |
| --- | --- | --- |
| 1 | `database/private_image_intake.sql` | `bbd11a25c9a77f9e519460895364c5797d7fe2dee1cd7206446d3e81b70c39b7` |
| 2 | `database/private_image_library.sql` | `cfab3250063ba28c3c083bfbe9bc56f2f329183ed1203758871644cd29d5abfc` |
| undo 1 | `database/private_image_library_rollback.sql` | `d0b715d1841a7693552988e0795814c4e34f263304635cfd0fe90456baa052a6` |
| undo 2 | `database/private_image_intake_rollback.sql` | `5d4150ef1b92c0e351e6a8acc02aa5ff34aa54490d35ef775041666a93f71797` |

Two read-only checks are used below. **V** is the repository's verification file, in the version that belongs to these SQL files: it knows the two triggers `rose_private_image_guard`. An older copy reports them as `STOP`, **Q** is the short query under "Query Q".

#### Connect from the Mac

A person does this in the Terminal app. A Claude Code session can prepare the commands and read the saved files, but it cannot answer the password prompt, and must never be given the password.

1. Needed: `psql` version 16 or later (`psql --version`), and this repository on the released `main`, with no local changes (`git status`). That `main` must contain the four files with the values above; `shasum` below shows it.
2. In the Supabase dashboard press "Connect" and choose the session pooler. Copy only the host and the user, which looks like `postgres.` and the project reference. Do not copy the ready-made address: it has a place for the password.
3. In the repository folder:

```sh
shasum -a 256 database/private_image_*.sql
mkdir -p ~/rose-release && chmod 700 ~/rose-release
sed -n '/^select format(/,/;$/p' PRIVATE_IMAGE_LIBRARY.md > ~/rose-release/q.sql
psql -X -W "host=HOST port=5432 dbname=postgres user=USER sslmode=require"
```

Replace HOST and USER. Type the password only when `Password:` appears; nothing is shown while typing. Never put it in a command, a file, an environment variable or a chat.

4. At the `postgres=>` prompt, once per connection:

```
\set ON_ERROR_STOP on
\pset pager off
\pset format unaligned
\pset tuples_only on
set time zone 'UTC';
select current_user;
select to_regprocedure('public.rose_exec_correct_artwork(uuid,jsonb,jsonb,boolean)');
```

The user must be `postgres`. The last answer decides which file V is. If it is a name, the artwork update is installed:

```
\! cp database/executive_artwork_people_verify.sql ~/rose-release/v.sql
```

If it is an empty line, it is not:

```
\! cp database/executive_publication_verify.sql ~/rose-release/v.sql
```

Keep this window open for all steps. `\q` ends it. The folder `~/rose-release` holds private operational details: never commit it or post it.

#### Query Q

It only reads. The `sed` command above saved it as `q.sql`.

```sql
select format('%s functions, %s tables, %s rules, bucket %s, text %s',
 (select count(*) from pg_proc where pronamespace='public'::regnamespace and proname like 'rose\_private\_image\_%'),
 (select count(*) from pg_class where relnamespace='public'::regnamespace and relkind='r' and relname like 'rose\_private\_image%' and relrowsecurity),
 (select count(*) from pg_policies where policyname like 'rose\_private\_%'),
 coalesce((select case when public then 'PUBLIC' else 'private' end from storage.buckets where id='rose-private-originals'),'no'),
 (select left(md5(string_agg(proname||md5(replace(prosrc,chr(13),'')),',' order by proname collate "C")),12) from pg_proc where pronamespace='public'::regnamespace and proname like 'rose\_private\_image\_%'));
```

#### Before

Stop if one of these is not so.

1. `shasum` gave the four values above.
2. A fresh backup exists and was restored once into a separate, empty database, as in "Backup and restore checklist" of `EXECUTIVE_PUBLICATION_RUNBOOK.md`. For the comparison there, "the pre-flight" is `database/executive_artwork_people_preflight.sql`, on both databases, whether or not the artwork update is installed. The older `executive_publication_preflight.sql` can count artwork differently, so never mix the two. Only the `RECORD` rows matter here; ignore every other row and the first one. On the live database, straight after the backup:

```
\o ~/rose-release/backup-live.txt
\i database/executive_artwork_people_preflight.sql
\o
```

   Do the same, with `backup-restored.txt`, in a `psql` connected to the restored database, after the same settings (`\set`, `\pset`, `set time zone`). Then in a second Terminal window:

```sh
diff <(grep '^RECORD' ~/rose-release/backup-live.txt) <(grep '^RECORD' ~/rose-release/backup-restored.txt) && echo SAME
```

   It must print `SAME`. If only the last worker run, campaigns, tasks or activity log differ, the worker or a person changed something in between: make the backup and the comparison again.
3. The owner approved this step after that backup.
4. V shows no `STOP`, and Q gives `0 functions, 0 tables, 0 rules, bucket no, text`:

```
\o ~/rose-release/v-before.txt
\i ~/rose-release/v.sql
\o ~/rose-release/q-before.txt
\i ~/rose-release/q.sql
\o
\! grep '^STOP' ~/rose-release/v-before.txt
\! head -1 ~/rose-release/v-before.txt
\! cat ~/rose-release/q-before.txt
```

   The `grep` must print nothing. `REVIEW` rows here are from the earlier releases; they may stay.

#### Apply

```
\i database/private_image_intake.sql
```

The last line must be `COMMIT`. Then:

```
\i database/private_image_library.sql
```

Again the last line must be `COMMIT`. Each file once, never in pieces, and not with a migration tool, because each has its own `begin` and `commit`. The worker does not have to be paused. File 2 also adds one trigger each to `rose_exec_assets` and `rose_exec_tasks`; it changes no row there.

After any `ERROR` the prompt shows `!`. Type `rollback;` first. That file then changed nothing.

- "lock timeout": run the same file again.
- "already exists": that file is installed already. Run Q and compare.
- Connection lost: connect again, run Q and see in the table below which files are in.
- Anything else: stop and report it. File 1 without file 2 is harmless, but the library page does not work yet.

#### After

```
\o ~/rose-release/v-after.txt
\i ~/rose-release/v.sql
\o ~/rose-release/q-after.txt
\i ~/rose-release/q.sql
\o
\! cat ~/rose-release/q-after.txt
\! head -1 ~/rose-release/v-before.txt ; head -1 ~/rose-release/v-after.txt
```

Expected, measured on the local database with and without the artwork update:

| | Q | V, first row |
| --- | --- | --- |
| Before | `0 functions, 0 tables, 0 rules, bucket no, text` | as saved |
| After file 1 | `18 functions, 4 tables, 5 rules, bucket private, text a5b9177fe1e2` | 18 more to review |
| After file 2 | `30 functions, 7 tables, 6 rules, bucket private, text 324547c228d0` | 30 more to review |

1. Q shows exactly the last line.
2. In the second Terminal window:

```sh
cd ~/rose-release
grep -c '^STOP' v-after.txt
grep '^REVIEW|Function rose_private_image_' v-after.txt > new.txt
grep -c . new.txt
grep -c 'Callable by signed-in users' new.txt
grep -c 'Callable by neither visitors nor signed-in users directly' new.txt
grep -c 'Callable by visitors' new.txt
diff <(grep '^RECORD' v-before.txt) <(grep '^RECORD' v-after.txt)
```

   The numbers must be 0, 30, 19, 11 and 0. The `diff` may show only the last worker run and what people or the worker did meanwhile.

   The 19 rows begin with "WARNING: visitors or signed-in users can call it". That sentence is the same for every such function and is expected here. What counts is the later "Callable by …": "signed-in users" is right, because each of these functions first checks that the caller is an administrator.

   **Wrong, so stop, report it, and undo if the owner agrees:** any new row with "Callable by visitors" or "Callable by visitors and signed-in users"; "It may let someone become an administrator"; a new `REVIEW` row for anything else than `rose_private_image_…`; other numbers than these.
3. The number of `WAIT` and `PASS` is as before. One more `WAIT` can come from the worker, which runs every five minutes: run V again ten minutes later. The `NOTE` about other buckets now names three rules `rose_private_originals_…`.
4. Confirm the 30 rows once, as in "Confirming a REVIEW row" in `EXECUTIVE_PUBLICATION_RUNBOOK.md`. Put the codes into `~/rose-release/v.sql`, not into the repository, and run V again: those rows are gone, and the number to review is the one from before. This can be done later; the pages do not wait for it.
5. `select store,max_total_bytes from public.rose_private_image_settings;` gives `external|524288000`: originals stay with the owner, only small previews are kept.
6. `image-library.html` says "No photos imported yet." and `bulk-upload.html` shows the storage line. If they still show "Could not find the function", run `notify pgrst, 'reload schema';` and wait a minute.
7. Repeat the check of step 1 that leaves nothing behind. The question appears only after the library has answered, so this also shows that the two work together. Saving a picture is again optional and needs the owner's separate approval.

Do not judge this step by the first row of a campaign pre-flight: the row "Bulk image intake is not installed" in `executive_publication_preflight.sql` does not recognise these names.

### Step 3: only children, and other adults

Optional and separate: `database/executive_artwork_children.sql` lets the database record "only children", "another adult" and "Amanda and another adult". It is one update for all of them. It needs the artwork update (`executive_artwork_people.sql`). It works with and without step 2; if both are planned, do step 2 first. The website goes first: until this file is installed the pages do not offer these answers. The owner approves this step after a fresh backup, made after step 2 (if step 2 was done) and restored once as described there; the backup from before step 2 is not enough. The worker does not have to be paused.

| Use | File | SHA-256 |
| --- | --- | --- |
| check before | `database/executive_artwork_children_preflight.sql` | `cee4cbbadf74bd0c874888a628d224edd42bb03832d3cca3c95253495477cba0` |
| apply | `database/executive_artwork_children.sql` | `7d4ec73f532a707fe89a188225a0301ecdfc9c9ed9f33b8bc05a20fd94c7b71b` |
| check after | `database/executive_artwork_children_verify.sql` | `11cc4de43488562ae9bd0c1010f3e2956e9112bb332c9f58c3f4de7068409b60` |
| V | `database/executive_artwork_people_verify.sql` | `63c3ba060785db7d18e0af4b6d1a7d97aa2d768c10d89a38a5a372d267b5bdc6` |
| repair, only later if needed | `database/executive_artwork_children_repair.sql` | `e2e45ca9193dd894dead82b679a950b8d08e5bcb876253fb9980243bfa34f04c` |
| undo | `database/executive_artwork_children_rollback.sql` | `33e87679d579ae9aab268ee7bf30ddef06cc4862691e76a0e9b211561b6cdd0f` |

Connect as in step 2, points 1 to 4, with `shasum -a 256 database/executive_artwork_*.sql`. V must be the file of this table: it knows both states, with and without this step, and stops on a mixture. An older copy would report a false `STOP` afterwards.

1. **Before.** The first line of the first file must be `PASS|OVERALL|0 stop, 0 to review, 0 wait, 8 pass. Apply only on PASS`. The `grep` must print nothing. `WAIT` means that someone is using the records at this moment: run it again.

```
\i database/executive_artwork_children_preflight.sql
\o ~/rose-release/v-before.txt
\i database/executive_artwork_people_verify.sql
\o
\! grep '^STOP' ~/rose-release/v-before.txt
```

2. **Apply** once. The last line must be `COMMIT`. After any `ERROR` type `rollback;`: nothing was changed. After "lock timeout" run it again. "Apply executive_artwork_people.sql first" means that the artwork update is missing. After a lost connection connect again and run the check after: `STOP` on "All functions installed" means that it was not applied.

```
\i database/executive_artwork_children.sql
```

3. **After.** The first line must be `PASS|OVERALL|0 stop, 0 to review, 0 wait, 7 pass. Now run executive_artwork_people_verify.sql`. Then V: the `grep` prints nothing, both first rows are the same, and the `diff` in the second Terminal window shows at most the last worker run and what people or the worker did meanwhile. V also says "executive_artwork_children.sql is installed" in a `NOTE`.

```
\i database/executive_artwork_children_verify.sql
\o ~/rose-release/v-after.txt
\i database/executive_artwork_people_verify.sql
\o
\! grep '^STOP' ~/rose-release/v-after.txt
\! head -1 ~/rose-release/v-before.txt ; head -1 ~/rose-release/v-after.txt
```

```sh
diff <(grep '^RECORD' ~/rose-release/v-before.txt) <(grep '^RECORD' ~/rose-release/v-after.txt)
```

4. **Page.** Press Refresh in Creative Production: five answers to "Who is shown?" are offered, among them "Only children are shown", "Amanda and another adult are shown" and "Another adult is shown". Nothing has to be saved. If they are not offered after a minute, run `notify pgrst, 'reload schema';`.

**Undo:** `\i database/executive_artwork_children_rollback.sql`, before any rollback of the artwork update, the release or the gate. It refuses and changes nothing once a record says "only children" or names another adult: then leave the update installed, and take campaigns down if they should not be public. Unused, it restores exactly the state before.

**If the gate or release file is applied again later:** there is one way back. Do not use `executive_artwork_people.sql` or `executive_artwork_children.sql`: once a picture with one of the three new answers exists, both refuse and change nothing. If no such picture exists yet, the people file is accepted, but it does not finish the repair: go on with the points below all the same.

1. If the gate file was applied: `\i database/executive_publication_release.sql`.
2. `\i database/executive_artwork_children_repair.sql`. The last line must be `COMMIT`. "Apply executive_publication_release.sql first" means that point 1 is missing.
3. Both checks as under "After". V names the same files in its `STOP` row until this is done.

The gate file clears the approval of every campaign with a recorded answer to "Who is shown?": only children, no person, Amanda, and other adults. They leave the website at once. The repair publishes nothing, so each of them needs a new combined review and "Publish to website" again. The same is true for one that was approved between the older file and the repair. Campaigns with artwork from before that question keep their approval and stay on the website. Campaigns that were taken down, rejected or never approved stay hidden.

**If only the artwork update was rolled back by mistake:** no approval is cleared, so the repair shows again what was live and is still approved. If a permission was withdrawn in the meantime, press "Take down" on every campaign with that photo before the repair. "Reject" is not enough then, because the rolled-back database refuses to record it for such a picture.

**An earlier version of this file** was never released. If it is found anyway ("An earlier version of this update is installed"), the file and the repair refuse. Run `database/executive_artwork_children_rollback.sql`, then `database/executive_artwork_children.sql`.

### Release plan: children and other adults

Each point only after the one before. The owner approves points 1 and 4.

1. **Website.** Merge and deploy as usual, no database step. Until point 4 the pages work as before and do not offer the new answers. Then every administrator reloads or closes every open tab of Creative Production and Executive Command Center, on every device: a tab from before the release does not ask for the permission of other adults. Open Creative Production once and check that it loads.

   **iPhone check of the website step alone,** about three minutes, nothing is saved:
   - Creative Production: press Refresh and open a campaign. The new answers "Only children are shown" and "Another adult is shown" are not there yet.
   - Choose a made-up picture and "Amanda is shown" with a saved likeness photo, fill in the note, choose "Real photo" and press "Save artwork". The question "Does this picture show a child?" appears and says that a "Yes" stays with the file. Answer "Not sure". The page must say "a picture cannot be used while you are not sure whether it shows a child".
   - Executive Command Center: it loads, and every campaign that was live still says "Live on website".
   - Open one of these product pages: the campaign picture and the shop button are there.
2. **Fresh backup** of the live database, after any library step, as in "Before" of step 2.
3. **Rehearsal on the copy.** Restore that backup into the separate, empty database and compare the `RECORD` rows (step 2, "Before", point 2). Then do all of step 3 there: check before, apply, check after, V. Stop if one result differs from the expected one. If people changed campaigns since the backup, make a new one.
4. **SQL** on the live database: step 3, points 1 and 2.
5. **Verification:** step 3, point 3. V has no `STOP`, the first row is the same as before, and the live campaigns are still on the website.
6. **The owner's iPhone.** Close or reload every admin tab that is still open from before the release. In Creative Production press Refresh and open a campaign. "Who is shown?" offers five answers. Choose "Another adult is shown", a made-up picture and "Real photo", press "Save artwork" and answer "Not sure". The page must say "a picture cannot be used while you are not sure whether it shows a child". Nothing is saved. Then the first real photo, only with the written permission at hand: save, attach, approve (the question about the permission appears), publish, look at the product page.
7. **If something is wrong:** take the campaign down first. Before the pages go back to the previous version, take down every campaign with other adults, and approve or publish none of them on the older pages: those ask only about children, not about the permission of other adults. The SQL can be undone only while no picture with a new answer is recorded.

### A saved test picture

Only if the owner approved it. Use a made-up picture, never a photo of a person, and begin the note with `TEST RECORD`. Saving creates one record in `rose_exec_assets`, one file in the private bucket `rose-executive-assets`, and lines in the activity log. Nothing becomes public.

- **Simplest: leave it.** It does no harm as long as nobody attaches it to the campaign. Tell the owner that it exists.
- **To remove it,** the owner approves that as well. No page can do it. First find it, and check that exactly one row is the test picture:

```
select id,object_path,created_at from public.rose_exec_assets where kind='campaign_image' and source_note like 'TEST RECORD%';
```

   Then, with that ID in place of ID, in one go:

```
begin;
delete from public.rose_exec_assets a where id='ID' and kind='campaign_image' and source_note like 'TEST RECORD%' and not exists(select 1 from public.rose_exec_tasks t where t.output->>'asset_id'=a.id::text) returning object_path;
```

   One path: type `commit;`, then delete exactly that file in the Storage dashboard, bucket `rose-executive-assets`. No path, or an error: type `rollback;` and leave the record. Delete the file only after the record, never the other way round.

### Reverse

- **Database,** with the owner's approval, connected as above: `\i database/private_image_library_rollback.sql`, then `\i database/private_image_intake_rollback.sql`. Each must end with `COMMIT`; after an `ERROR` type `rollback;` and stop. Q then gives `0 functions, 0 tables, 0 rules, bucket private, text`: the empty private bucket stays and does no harm. V gives the first result again. Undo 1 also removes the two triggers, so the check of the reference in the database ends. It refuses while a reference made in the library is in use, or a deletion or copy is unfinished; undo 2 refuses while image records or stored originals exist. After first use, all tags and the marks of deleted photos are lost, so take a backup before. The pages keep working, as in step 1.
- **Website:** deploy the previous version. No database step is needed, whether or not the SQL is installed. The earlier pages do not ask about children.

## What an administrator can still do with direct calls

The pages guide a careful person; they do not stop a signed-in administrator who calls the API directly. Such a person can:

- upload any file to the reference store and register it as a reference or artwork, without the library knowing (artwork made with a reference that the library knows as anything but "Amanda alone" is refused);
- state a wrong checksum, size or name when importing, and store another file of the same size;
- mark any photo "Amanda alone" and confirm it, which is recorded;
- make a reference from a different file with the same size and type;
- delete or remove without the page's questions, up to 500 photos in one call.

Visitors and signed-in people who are not administrators can do none of this. An administrator cannot change the history of marks or the deletion marks, make a reference in the library from a photo not marked "Amanda alone", or delete the stored file of a kept photo without the record saying so.

## Tests

`tests/private-image-intake.sh` and `tests/private-image-library.sh` need a disposable PostgreSQL. `tests/image-library-browser.cjs` drives both pages against that SQL. `tests/db/library-guard.sh` covers the check of the likeness reference in the database, with existing campaigns, without and with the artwork update. `tests/db/artwork-children.sh`, `tests/db/artwork-children.cjs` and `tests/db/artwork-adults.cjs` cover pictures of only children and of other adults. `tests/bulk-intake.test.cjs` and `tests/bulk-upload-browser.cjs` cover the uploader alone.
