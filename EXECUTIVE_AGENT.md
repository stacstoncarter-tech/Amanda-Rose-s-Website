# Amanda Rose Executive Agent

## Charter
Standing authority to operate and develop within the Amanda Rose business scope. Routine operational decisions do not need further owner approval. Maintain accurate affiliate attribution, authorized likeness, disclosed AI imagery, honest marketing and secure account boundaries. The existing administrator session and database membership protect the control plane from the public; this is not a requirement for repeated approvals. Default additional paid-service budget is zero until a financial limit is set.

## Phase 1 implemented
- The executive registry provisions and supervises bounded specialist roles on demand. A registered role is not inherently a new independent AI process. Existing roles may be assigned, retired and reactivated; development and analytics may be registered but do not yet have autonomous SQL task handlers.
- The existing shopping offer ID is canonical. New non-code products are discovered by the recurring SQL worker, without changing the importer or duplicating storefront records. Existing products can be assigned via the command center. A product revision invalidates earlier campaign evidence. Deleted products or discount codes are archived.
- Each campaign has six task types: creative direction, copy, affiliate, image, quality, distribution. Creative and copy are deterministic low-cost drafts, not generated photos. External results require documented provider evidence. Distribution means the website only, and is completed only by the publication path described at the end of this file. Social posting is not built.
- All state lives in Supabase, with an admin-only dashboard, persistent event log and an advisory lock around the worker. The worker processes bounded batches and is safe to rerun. No additional paid image provider was activated. The hourly ChatGPT oversight task is separate from the five-minute Supabase worker.

## Integration contract
1. Existing importer saves to shopping_offers. Worker queues new records from its installation date; use rose_exec_enqueue on an existing product UUID to create or refresh a campaign.
2. A trusted connected executive verifies affiliate attribution through ShopMy, then records the real result with rose_exec_record_output(campaign_id,'affiliate',url,evidence). A ShopMy-looking URL is not proof in itself.
3. Obtain Amanda-approved reference images and rights, use a real image generation provider, store durable image assets securely and record verified results via rose_exec_record_output(campaign_id,'image',url,evidence). Multiple image asset records, storage and model adapters remain future work.
4. Verify the actual product fidelity, likeness, disclosures, affiliate attribution and provenance. Record the documented review as quality output. A ready campaign only means preparation is complete; never equate it with publication.
5. Implement and test website and authorized platform-publish adapters using canonical product IDs, original retailer URL preservation, receipts, idempotency and recovery. Do not mark posted, replace retailer links, or modify published records prematurely.

## Runtime
Supabase project ufymqixqdtoaoljfnrca; apply database/executive_agent.sql and schedule SQL via reviewed migration. Use authenticated existing shop_admins membership, service credentials only on trusted server-side tools, and no anonymous write grant. UI executive.html; Shop Manager links to it. Pause in command center, or set paused=true; cron continues to invoke a no-op until resumed.

## Acceptance tests
Run tests/executive-agent.sql only in a rolled-back transaction on a suitable test database; it inserts disposable products and tests role access. Run tests/executive-browser.cjs with pinned Playwright Chromium for mocked API desktop/mobile UI. The test cannot verify external access, real photos, ShopMy commission attribution or a social post. Verify these separately before activating external distribution.

## Recovery
Pause the worker and leave the added tables intact. Use branch/PR rollback for the frontend. To uninstall the schedule use cron.unschedule('rose-executive-worker'). Do not drop state or alter existing catalog data in a rollback.

## Phase 2: Creative Production and affiliate evidence

The Creative Production page uses the existing verified admin session. It accepts files up to 10 MiB, stores them in the private `rose-executive-assets` bucket, and records source and authorization notes. A campaign output must point to an existing authorized likeness reference and the current immutable product revision. Uploading is not generation, proof of product fidelity, or publication. A reviewer explicitly views and attaches the actual output; combined quality review remains separate. The ShopMy intake records account-derived attestation and rejects plain retailer URLs. It is not a ShopMy API integration and does not independently prove commission attribution. The downloadable JSON production brief carries the exact product snapshot and shot list. The current Photo Studio PNG export can be imported here, but its manual editor is not a generative provider.

Apply `database/executive_agent_assets.sql` after the foundation; run `tests/executive-assets.sql` only as the provided rolled-back test. Browser acceptance uses synthetic binary PNGs and API mocks. Do not use a real Amanda likeness without documented authorization, and do not publish from this private bucket. The next priority is a real provider adapter and creator-account ShopMy verification, followed by combined quality review and confirmed publication. No extra paid service is authorized by this release.

## Combined review gate (candidate; migration not yet applied to production)

Once `database/executive_publication_gate.sql` is applied, it supersedes integration contract steps 2–4 above. `rose_exec_record_output` no longer accepts image URLs or free-text quality evidence: attach registered private artwork, record ShopMy evidence, then a signed-in administrator completes the combined review in the Executive Command Center (`rose_exec_review_campaign`). Any publisher must check `releasable` from `rose_exec_publication_status` at the moment of publishing. `ready` means only that the evidence is approved; the product may still be a draft or scheduled. The stored campaign label is for display and can lag. Ready still does not mean published. Never wrap `rose_exec_review_campaign` in a SECURITY DEFINER function. Products the worker could not process are listed in `rose_exec_worker_failures`. Local acceptance: `PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres bash tests/db/run.sh` against a disposable database.

## Website publication (candidate; migration not applied to production)

`database/executive_publication_release.sql` goes on top of the review gate. It covers integration contract step 5 for the website only.

- **Publish:** a signed-in administrator presses Publish to website on a releasable campaign. The page downloads the private artwork, inspects it, reserves an unguessable name (`rose_exec_release_prepare`), uploads the same bytes to the public bucket `rose-campaign-public`, then calls `rose_exec_release_publish`. Under lock, the database rechecks the fingerprint, the review, `releasable`, and that both stored files have the same size, type and checksum (Storage eTag). Every step can be repeated safely, and no file is ever overwritten.
- **Who:** only an administrator signed in through the website. The worker, `service_role` and the management connection are refused, because their database login is not `authenticator`.
- **Visitors:** `rose_public_campaign(product)` returns only the public file name, the ShopMy link and the image type (`photo`, `layout` or `ai`), and only while every check passes at that moment. Rejecting a campaign and approving it again needs a new Publish. Hiding a product and showing it again under the same approval does not.
- **Metadata:** a file containing anything besides picture data and a colour profile is refused: GPS or camera details, prompts, comments, content credentials, thumbnails or appended data. This check runs in the administrator's browser. The database cannot read file contents, so it does not enforce it.
- **Take down:** the product page returns to the retailer link on its next load, and the public file is deleted. Files that still need deleting are listed under Public files to remove. When an approval lapses without a take down, the page stops showing the campaign at once, but the file's own address keeps working until someone takes it down.
- **Caches:** files are uploaded with a five-minute cache time, so copies in browsers or the delivery network can outlast deletion by about that long. Copies people saved cannot be recalled. A product page already open keeps the campaign until it is reloaded or returned to.
- **Emergency stop** from the management connection: `update public.rose_exec_releases set state='down' where state='live';` It can stop publications but not start them. Files then need deleting.
- **Order:** roll back with `executive_publication_release_rollback.sql` before the gate's rollback. If the gate file is applied again, apply the release file again straight after it.

## Image type: what visitors are told

Visitors read how a campaign image was made, so someone must record it. There is no default.

| Choose | When | Visitors read |
| --- | --- | --- |
| Real photo | Nothing in it was made or changed with AI | Campaign photo. |
| Layout | Made from a real photo or product image, such as a crop, collage or added text. No AI | Campaign image made from a photo. |
| AI | Any part was made or changed with AI, even a small edit or a new background | AI-generated image, for illustration only. It is not a real photo of Amanda and does not mean she has used this product. |

- **Import:** choose the type in Import campaign artwork. It is saved with `rose_exec_set_image_type(asset,type)`, which only a signed-in administrator can call. If it could not be saved, or the artwork is older, view the image and save the type there.
- **Review:** the reviewer sees the type and the label visitors will read, and must tick that it is correct. The type is part of the fingerprint.
- **Correct:** saving another type cancels the approval, takes the image off the campaign and hides a live campaign at once. Attach, review and publish again, even after changing it back.
- **Refused:** the database does not review or publish artwork without a type, and the product page shows the ordinary product when the type is missing or unknown.
- No label says that Amanda uses or recommends the product. The affiliate disclosure is the same for all three.
- The database cannot tell whether the type is true. If an AI image is ever posted anywhere else, say there that it is AI.

## Choosing and using the likeness photo

iCloud stays the photo library. The website keeps one chosen photo, the likeness, in private storage. Only administrators can open it.

1. **Pick one photo.** Choose it by hand in iCloud. Use only a photo Amanda has agreed to for creative use.
2. **Export a clean copy.** On iPhone, open the photo, tap Share, then Options at the top. Turn Location off, turn All Photos Data off, choose a JPEG or Most Compatible format, and save to Files. Names can differ between iOS versions. The website stores the file exactly as you give it, including any location inside it, and does not warn you. It accepts JPEG, PNG or WebP up to 10 MB, not HEIC.
3. **Save it once.** In Creative Production, under Private reference library, choose Amanda likeness and the file. If the page asks you to save again, do so without reloading. Once the photo is in the list, never add it again: every new save stores another copy.
4. **Write the authorization note.** Say who took or owns the photo, when Amanda agreed, and what it may be used for. Example: "Photo owned by Amanda. Amanda agreed on 5 January to AI campaign images for the website." Do not include links, phone numbers or addresses.
5. **Approve it.** Tick the box only after checking the source and permission yourself. Each campaign also asks the reviewer to confirm that the likeness is authorized.
6. **Reuse it.** For each campaign, pick the saved photo under Likeness reference used. Any administrator can use it, for any number of campaigns, and again after a product changes. Never import the likeness photo itself as the finished artwork: a real campaign photo must be a different file from the saved likeness. Creative Production and Publish to website both refuse the same picture as any saved reference photo, also without its hidden data, turned, resized or exported again, and refuse artwork they cannot compare. They do not recognize a cropped, edited or recolored copy, so the reviewer must compare them. Approving and publishing such a copy would make the private photo public.

**Finished artwork needs no export.** Choose the picture as it is. The page saves a clean, full-size copy without location, camera, editing or other hidden data, and turns it upright; your own file is not changed. If the file says it was made or changed with AI, it can only be recorded as AI. If it only mentions an AI tool, AI is selected and you can change it. If it looks like a picture that is already saved as AI, in any campaign, both are shown side by side. Answer "Same picture" if one is a copy of the other, and "Different pictures" if anything in them differs, for example when one was edited with AI. "Same" records it as AI. "Different" keeps your own answer, and the reviewer sees that you compared them. If AI was chosen by mistake and no file said so, correct any one of the records: the others of the same picture are corrected with it, after one question. The kinds of data removed are written after the artwork's note, never their values. Artwork saved earlier that Publish to website refuses for hidden details: press **Make a clean copy** next to the refusal, then look at the copy, attach it and review again. The earlier picture and its record stay. This applies to finished artwork only: reference photos are still stored exactly as chosen.

**If a private photo is reported as damaged,** no artwork can be compared with it, so saving and publishing stop. Disabling it does not help. Save a good copy of the same photo in the private reference library, then ask the person who runs the Supabase project to delete the damaged file: the message gives the first part of the record number in `rose_exec_assets`, and that record holds the file name. This also blocks new artwork from using the damaged record, so choose the good copy from then on.

**To stop using it:** administrators cannot delete or replace a saved photo from the website. In Executive Command Center, take down the live campaigns that used it and reject their reviews. Then ask the person who runs the Supabase project to delete the file from the private `rose-executive-assets` bucket. With the review gate and website publication installed, that blocks new artwork from using it and ends every campaign that did. Delete anything still listed under Public files to remove. The note and history stay, and the name stays in the list but no longer works.
