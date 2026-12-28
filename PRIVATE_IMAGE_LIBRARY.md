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

Campaign artwork and image services: a photo that shows, or may show, a child must never be used. `rose_private_image_lookup` answers this for a checksum as `people_ok`, which is true only for "Amanda alone". Unmarked, unsure and deleted photos count as "may show a child". Callers must refuse unless it is true.

One shared check, `mayUse` in `rose-executive-reference.js`, stands in every way a picture becomes a reference or artwork:

1. The library is asked by the checksum of the exact file. A photo it knows passes only when `people_ok` is true, whatever a person answers.
2. For any other picture a person sees that picture and answers "Does it show, or might it show, a child?". "Yes", "Not sure" and no answer refuse it. "No child" is recorded as `[No child is shown.]` in the note or evidence of that record. An answer given at approving or publishing goes into the activity log (`artwork_child_answer`) with the checksum of the file, and counts for exactly that file; the approval stays valid. So each picture is asked about once.
3. Artwork marked "No person is shown" is not asked about. The library is still asked.

| Way in | Library | Question |
| --- | --- | --- |
| New reference in Creative Production | yes; a photo it knows is refused and made a reference in the library | yes |
| Reference made in the library | the database accepts only "Amanda alone" with permission | answered there |
| A disabled reference is allowed again | yes | if not answered before |
| New artwork | yes: chosen file, clean copy and the chosen likeness reference | if Amanda is shown |
| Clean copy of saved artwork | yes | if not answered before |
| Record corrected to "Amanda is shown" | yes, and its likeness reference | if not answered before |
| Artwork linked to another likeness reference | the reference | no |
| Saved artwork is attached to a campaign | yes | if not answered before |
| Combined review, approval | yes | if not answered before |
| Publishing to the website | yes | if not answered before |

Not checked: a campaign that is live now, which stays as it is; the reference of artwork that is saved already (the library page lists references marked as a child, other people or unsure for removal); any other correction, for example of a note or the image type, because the picture is checked again before it is attached, approved or published. Product pictures of shops are not campaign artwork. The phone page saves product details and an image address, never a file.

Only the answer that the function `rose_private_image_lookup` does not exist counts as "no library", which is the state of the live website. Any other failure, and no answer within 20 seconds, means "could not be checked": nothing is saved or published.

Limits: the check is in the pages, so a direct call by an administrator can pass it. A cropped, edited or re-saved copy has another checksum, so the library does not know it and only the person's answer counts. The recorded answer is text that an administrator can edit. A campaign that was taken down is checked again before it is published again.

PROPOSAL for a later campaign release, not built: `rose_exec_import_artwork` receives the answer and the checksum of the chosen file, refuses unless the answer is "no" and, when the library knows the checksum, unless `people_ok` is true, and stores both with the artwork; the other ways to register or correct artwork follow the same rule. This needs new campaign check files. It closes direct calls that leave the answer out, not false answers: the database never sees the picture.

A reference is the unchanged original and may hold location data, except a HEIC photo or one over 10 MB, which becomes a clean JPEG copy. Its path is written down before it is sent, so a copy that is never saved is listed at the top of the page. An older reference made in Creative Production is listed for removal when the same file is marked here as a child, other people or unsure. Creative Production refuses a direct reference upload of a photo that is in the library, but that check is only in the page. The database cannot make it without a trigger on the released table `rose_exec_assets`, which the released health check (`executive_publication_verify.sql`) then reports as STOP. It also never sees the file: it could compare only size and type, which refuses an unrelated file by chance and misses a re-saved copy. Closing it properly belongs in a later campaign release, together with new check files.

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

Status: rehearsed on a local database only. NOT APPLIED to production. Two separate steps, each only with the owner's approval.

**Order: the website first, then the SQL.** The new pages work without the SQL and at once ask about children, so nothing waits for the database. The SQL alone changes nothing that anyone sees, because the pages now live never ask the library. The other order also works; there is just no reason for it.

### Step 1: website

Merge and deploy as usual. No database step. Until step 2:

- Creative Production and Executive Command Center work as before and ask the question about a child. They need nothing else.
- `image-library.html` and `bulk-upload.html` open after sign-in, but show "Could not find the function public.rose_private_image_browse…" or "…rose_private_image_usage()… in the schema cache", with empty lists. Nothing can be uploaded. No other page links to them.

Check: sign in to Creative Production, open a campaign, save one test picture with Amanda shown. The question must appear once, and "Yes" must refuse the picture.

### Step 2: database

| Order | File | SHA-256 |
| --- | --- | --- |
| 1 | `database/private_image_intake.sql` | `bbd11a25c9a77f9e519460895364c5797d7fe2dee1cd7206446d3e81b70c39b7` |
| 2 | `database/private_image_library.sql` | `f63529476f24b48d9fac021fadf596ceec138ea0e5b799ad6068c9327f1980bf` |
| undo 1 | `database/private_image_library_rollback.sql` | `1f1ca2866277d06ff36edf85f67780f214486f46589c22c48aaf8619df6aea6a` |
| undo 2 | `database/private_image_intake_rollback.sql` | `5d4150ef1b92c0e351e6a8acc02aa5ff34aa54490d35ef775041666a93f71797` |

The verification file V is `database/executive_artwork_people_verify.sql` if the artwork update is installed, otherwise `database/executive_publication_verify.sql`. It is installed if this gives a name, not an empty result: `select to_regprocedure('public.rose_exec_correct_artwork(uuid,jsonb,jsonb,boolean)');`

**Before.** Stop if one of these is not so.

1. A fresh backup exists and was restored once, as in the backup checklist of `EXECUTIVE_PUBLICATION_RUNBOOK.md`.
2. The owner approved this step after that backup.
3. `shasum -a 256 database/private_image_*.sql` gives the four values above.
4. V shows no `STOP`. Keep the whole result, above all the `RECORD` rows and the numbers in the first row.
5. The query below, call it Q, gives `0 functions, 0 tables, 0 rules, bucket no, text`. It only reads.

```sql
select format('%s functions, %s tables, %s rules, bucket %s, text %s',
 (select count(*) from pg_proc where pronamespace='public'::regnamespace and proname like 'rose\_private\_image\_%'),
 (select count(*) from pg_class where relnamespace='public'::regnamespace and relkind='r' and relname like 'rose\_private\_image%' and relrowsecurity),
 (select count(*) from pg_policies where policyname like 'rose\_private\_%'),
 coalesce((select case when public then 'PUBLIC' else 'private' end from storage.buckets where id='rose-private-originals'),'no'),
 (select left(md5(string_agg(proname||md5(replace(prosrc,chr(13),'')),',' order by proname collate "C")),12) from pg_proc where pronamespace='public'::regnamespace and proname like 'rose\_private\_image\_%'));
```

**Apply.** Run file 1, then file 2, as `postgres`: whole, once each, with `psql -X -v ON_ERROR_STOP=1 -f` or pasted into an empty tab of the Supabase SQL editor. Not with a migration tool, because each file has its own `begin` and `commit`. The worker does not have to be paused.

- "lock timeout": nothing was changed by that file. Run it again.
- "already exists": that file is installed already. Run Q and compare.
- Any other error: nothing was changed by that file. Stop and report it. File 1 without file 2 is harmless, but the library page does not work yet.

**After.** Expected numbers, measured on the local database with and without the artwork update:

| | Q | V, first row |
| --- | --- | --- |
| Before | `0 functions, 0 tables, 0 rules, bucket no, text` | as kept |
| After file 1 | `18 functions, 4 tables, 5 rules, bucket private, text a5b9177fe1e2` | 18 more to review |
| After file 2 | `28 functions, 7 tables, 6 rules, bucket private, text 5c71af4908e3` | 28 more to review |

1. Q shows exactly the last line.
2. V still shows no `STOP`, the same number of `WAIT` and `PASS`, and 28 new `REVIEW` rows. All 28 are named `Function rose_private_image_…`: 19 with `WARNING`, callable by signed-in users, each of which first checks that the caller is an administrator; 9 callable by nobody directly. None may say that visitors can call it. Confirm them once with their codes, as described there. The `NOTE` about other buckets now names three rules `rose_private_originals_…`.
3. The `RECORD` rows are the same as before, except the last worker run and what people did meanwhile. An answer about a child adds one row to the activity log.
4. `select store,max_total_bytes from public.rose_private_image_settings;` gives `external`, `524288000`: originals stay with the owner, only small previews are kept.
5. `image-library.html` says "No photos imported yet." and `bulk-upload.html` shows the storage line. If they still show "Could not find the function", run `notify pgrst, 'reload schema';` and wait a minute.
6. Creative Production still saves a test picture with Amanda shown.

Do not use the campaign pre-flight for this step: its row "Bulk image intake is not installed" does not recognise these names.

### Reverse

- **Database:** undo 1, then undo 2. Q then gives `0 functions, 0 tables, 0 rules, bucket private, text`: the empty private bucket stays and does no harm. V gives the first result again. Undo 1 refuses while a reference made in the library is in use, or a deletion or copy is unfinished; undo 2 refuses while image records or stored originals exist. After first use, all tags and the marks of deleted photos are lost, so take a backup before. The pages keep working, as in step 1.
- **Website:** deploy the previous version. No database step is needed, whether or not the SQL is installed. The earlier pages do not ask about children.

## What an administrator can still do with direct calls

The pages guide a careful person; they do not stop a signed-in administrator who calls the API directly. Such a person can:

- upload any file to the reference store and register it as a reference or artwork, without the library knowing;
- state a wrong checksum, size or name when importing, and store another file of the same size;
- mark any photo "Amanda alone" and confirm it, which is recorded;
- make a reference from a different file with the same size and type;
- delete or remove without the page's questions, up to 500 photos in one call.

Visitors and signed-in people who are not administrators can do none of this. An administrator cannot change the history of marks or the deletion marks, make a reference in the library from a photo not marked "Amanda alone", or delete the stored file of a kept photo without the record saying so.

## Tests

`tests/private-image-intake.sh` and `tests/private-image-library.sh` need a disposable PostgreSQL. `tests/image-library-browser.cjs` drives both pages against that SQL. `tests/bulk-intake.test.cjs` and `tests/bulk-upload-browser.cjs` cover the uploader alone.
