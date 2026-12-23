# Private image upload and library

`bulk-upload.html` records private photos. `image-library.html` sorts them and turns one chosen photo into a private likeness or pose reference. Status: tested locally with made-up pictures only. NOT APPLIED and NOT DEPLOYED. No public or existing admin page links to them yet; add links to `executive.html` when the SQL is applied.

## Where originals are kept

One setting, `rose_private_image_settings.store`, read by one small file, `rose-image-storage.js`.

- `external` (default, recommended): the original stays with the owner, in Google Drive, iCloud or on a computer. The website keeps the checksum, size, type, file name, tags and a private JPEG preview of up to 1024 pixels without location or camera details. To make a reference, the administrator picks the same file again and its checksum must match. Google Drive is not connected, and no link to a file or album is stored.
- `website`: the unchanged original goes to the private bucket. Change with `update public.rose_private_image_settings set store='website';`. It affects new uploads only.

Rough size per 1,000 photos: originals 2 to 4 GB, previews 0.1 to 0.25 GB. The Supabase free plan has 1 GB for all files, and the database stops this bucket at 500 MB. In `website` mode the library downloads whole originals to show them, which also uses the monthly transfer allowance.

HEIC: a preview needs a browser that can open the photo, which is Safari. Elsewhere the page says so and records nothing for that photo. A HEIC photo, or one over 10 MB, becomes a JPEG copy when it is made a reference, and the record says so.

## What makes a reference

A person marks who is in the photo: Amanda alone, other people, a child, or unsure. Nothing is guessed. Only "Amanda alone" with written permission can become a reference, for a likeness or a pose, and the database checks this again when saving. Creative Production refuses a direct reference upload of a photo that is in the library, but that check is only in the page.

Removing a reference names the live campaigns that use it. After the administrator confirms, they are taken down in the same step. If another campaign has gone live since, nothing changes and the page shows it.

A preview or stored original cannot be deleted from these pages. The project owner deletes the file in Supabase Storage.

## Applying the SQL

After the campaign gate and release files, each whole and once: `database/private_image_intake.sql`, then `database/private_image_library.sql`. Neither changes a released table, function or rule. Take a backup first.

Then run `database/executive_publication_verify.sql`. Expect no STOP, and REVIEW for each new `rose_private_image_*` function; confirm those once. Do not use the campaign pre-flight for this: its row "Bulk image intake is not installed" does not recognise these names.

Undo in reverse: `private_image_library_rollback.sql`, then `private_image_intake_rollback.sql`. The first refuses while a reference is in use, and all tags are lost.

## Tests

`tests/private-image-intake.sh` and `tests/private-image-library.sh` need a disposable PostgreSQL. `tests/image-library-browser.cjs` drives both pages against that SQL. `tests/bulk-intake.test.cjs` and `tests/bulk-upload-browser.cjs` cover the uploader alone.
