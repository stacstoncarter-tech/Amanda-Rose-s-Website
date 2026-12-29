# Private image worker

An optional program that makes AI campaign drafts by itself, for a person to review. The website, the release and publishing do not depend on it. **Status: ready for a decision, not applied and not deployed.** How to start, watch, stop and undo it: `RUNBOOK.md`. Whether a real image has been made is recorded in `IMPLEMENTATION_STATUS.md`; everything in CI uses stand-ins.

## What happens, without any manual step

1. The Executive worker prepares a campaign and assigns its image task.
2. The image worker asks for work over HTTPS. The database turns each open image task into one request, if the standing permissions allow it, using the campaign's product details and the authorized reference images.
3. The worker reduces the references below 512 pixels, has the cost counted, and makes one call. The picture is decoded in full and stored as a private PNG. Damaged, flat, oversized or wrong-sized files, and files with content credentials, are refused.
4. The picture is added to its campaign as a **draft** of image type **AI**. That type cannot be changed. Who is shown stays empty, because no code here can see that, and the image task stays open.
5. A person looks at it in Creative Production, says who is shown (a likeness reference does not replace that answer), attaches it and gives the combined review. Only then can it be published. If the request was made without a person, the picture cannot be recorded as showing Amanda; if somebody is shown, it cannot be used.

A changed product, withdrawn permission or changed brand rule cancels the request. A failed or cancelled request is not repeated by itself; an administrator can ask again with `rose_image_request`. Artwork that a person attached is never touched, and a new draft never attaches itself.

## Standing permissions: an administrator gives each one once

| What | Function | Without it |
|---|---|---|
| Picture of the exact product, with rights, no person in it, and permission to send it to the provider | `rose_image_authorize_reference('product', …)` after uploading to `generation-references/` | No image of that product |
| Brand rule: AI images yes or no, people yes or no | `rose_image_set_brand_rule('brand', …)` | No image for that brand |
| Retailer rule, by web address: the same two answers | `rose_image_set_brand_rule('retailer', …)` | No image for that shop |
| Likeness photo, with consent for AI use and for sending it to the provider | `rose_image_authorize_reference('likeness', …)` | No person in any image |

- **Any matching rule that forbids wins.** People need a yes from the brand rule and from every matching retailer rule. A shop rule alone is never enough.
- Spelling does not matter: accents, case, spaces, punctuation, trade mark signs, "Inc.", `www.` and full links are all reduced to one form. A name or address that cannot be reduced safely is refused.
- Saving a rule returns the products it covers. **Check that list**: an empty one usually means a wrong name.
- If the rule replaces an earlier one, the earlier answer is returned too. Turning a no into a yes, for AI images or for people, is refused unless the last argument, `p_lift_ban`, is true. The history keeps both answers and that confirmation.
- **Link services hide the shop.** A ShopMy or other short or affiliate link gets no rule, and a product linked through one gets no image (`real_retailer_unknown`): save the shop's own link on the product. The list is `rose_image_link_service` in `image_generation_queue.sql`. An unlisted service is still recognised when the link carries the real address inside it. **An unlisted short link cannot be recognised** and is treated as a shop, so never allow an address that only forwards to others.
- Endings shared by many shops, such as `co.uk` or `myshopify.com`, get no rule; `one-shop.myshopify.com` can. That list, `rose_image_shared_suffix`, is short and not complete. A yes that an earlier version saved for such an ending no longer counts; a no still does. The returned products show what a rule really covers.
- `rose_image_outlook(campaign)` says what would be made, or why not. A renamed product or new product link needs its picture confirmed again. Photos stored sideways are refused.
- There is no page for these permissions yet.

## What only a person can catch

- **A private photo stored elsewhere.** An exact copy of an original photo, a preview or a reference copy of the Private Image Library is recognised, also after its deletion, within the limits under "Who is in a photo". For all others the check covers the private bucket `rose-executive-assets` only: every file in its `references/` folder, and every file recorded as a likeness in `rose_exec_assets`, in whatever folder of that bucket. It does not look at unrecorded files in `campaigns/`, `generation-references/`, `generation-tests/` or other folders, at other buckets, or at photos that were never uploaded.
- **A changed copy.** The database refuses an exact copy of a private photo as a product picture, and an exact copy of a worker image as a photo, layout or likeness. A copy that was cropped, resized, edited or saved again is a different file, and the database does not recognise it. The administrator pages compare what pictures look like: they still find a smaller, turned or resaved copy of a worker image and record it as AI, but not a cropped or recoloured one. If the person answers there that the two pictures are different, that answer is recorded and believed. That covers both a private photo offered as a product picture and an AI image relabelled as a photo.
- **A person in the result.** The no-person rule is an instruction to the model, not a guarantee. A shop text that mentions people is left out of the request, and one that names Amanda stops it; the lists of words are short and English only.
- **A wrong brand on the product.** Rules use the brand saved with the product. If that is wrong, the wrong brand's rule applies. Check it before authorizing the product's picture.
- **The product itself.** Compare every detail with the real one.

## Who is in a photo: the Private Image Library decides

- **A likeness** can be permitted and sent only while the library lists it as an active reference, at the same path, of a photo marked "Amanda alone" that is not set aside or being deleted. Marked otherwise, not marked, removed, moved, or a library that is missing, locked or damaged: not sent. A converted copy (HEIC, or over 10 MB) has no recorded checksum and is not sent either. This comes on top of `likeness_transfer`, which stays off.
- **A product picture** is not permitted or sent when it is an exact copy of something private, whatever the mark: an original the library knows or has deleted (SHA-256), or any file in its bucket `rose-private-originals`, previews included (size and checksum).
- **Private files stay known after they are replaced or deleted.** The queue remembers size, checksum and time, never a name, of each file the library keeps and of each reference copy, converted ones included. It does so through a trigger on two of the library's tables, which never stops the library: if the queue is broken or locked at that moment, the file is not remembered, and is known only while it exists. The status file reports that, and running `image_generation_queue.sql` again records what is still there.
- **When a comparison is impossible, nothing is permitted or sent, but nothing is ended either.** A private file without a usable checksum stops only pictures of the same size. One without a usable size as well, or a missing bucket, stops every product picture until it is repaired or deleted; the status file says so in "Product pictures can be compared", with the number of files. The request waits and is tried again, up to its usual number of attempts; the permission stays.
- **A file once remembered without a checksum** stops its exact size even after it is gone, because nobody can tell any more what it was. If that same upload was repaired, running `image_generation_queue.sql` again clears it. Otherwise save the product picture again, so that its size changes, and use the new file.
- It is asked again when a request is made, claimed and continued, and once more just before the call. There the worker states the SHA-256 of the exact files it downloaded. On a no, nothing is sent or counted, the request ends, and the permission for that picture is withdrawn. If the library cannot be read, the request is tried again later.
- **Not covered:** a wrong answer by the person who marked the photo; a cropped, resized or resaved copy; a photo the library never held; private files deleted before the queue was installed (originals are still known by the library's own record); a reference copy that was never finished and is deleted again; a mark changed in the moment after the call has started. The `comfyui` engine sends nothing off the computer and states no checksums; the other checks apply to it. Campaigns that are already live are not touched by any of this.

`bash tests/db/image-library.sh` tries each case and proves that no call was made and no unit counted.

## Pausing, and files left behind

- Pausing the Executive worker stops new requests and any request whose call has not been made. A call already made is still counted, and its picture is still saved as a draft.
- If a request ends after its picture was stored, the file stays in the private bucket. It is recorded in the history (`file_left`), and `rose_image_leftovers()` lists every stored file that nothing uses. Nothing is deleted automatically; an administrator removes files in Storage.

## Engines

| `ROSE_IMAGE_ENGINE` | What it is | State |
|---|---|---|
| `cloudflare` | Cloudflare Workers AI, model `@cf/black-forest-labs/flux-2-klein-4b` only | Off until the owner's two confirmations are recorded |
| `comfyui` | ComfyUI on the same computer, with one workflow file the owner approved | Tested against a stand-in only |
| `test` | A striped pattern. **Not image generation**; the database never accepts it as artwork | Off |

Each engine is one function in `adapters.cjs` with the same shape. Runware, OpenAI and Google are not included.

## Cloudflare: keeping it at $0

Facts read in Cloudflare's documentation on 2026-12-23: 10,000 free neurons a day for the account, reset at 00:00 UTC. On **Workers Free** further calls fail; on **Workers Paid** they are billed. A 1024 by 1024 image with one reference is about 110 neurons.

- **This code cannot see which plan the account is on.** The owner confirms Workers Free in writing (`free_plan_confirmation`). Never upgrade the account while the engine is enabled.
- Every call is counted at full price before it is made and never given back, retries and unknown outcomes included. Default budget 2,000 neurons a day (about 18 images); it cannot be set above 4,500. Two such days are 9,000, so even a database clock that is a full day wrong stays below Cloudflare's 10,000.
- At the budget, or when Cloudflare says the allowance is used, calls stop until the next UTC day. Waiting requests keep their attempts.
- A wrong token or account (400 with 6003 or 6111, 401, 403) stops calls for an hour with the code `provider_configuration`. "Paid plan required" switches the engine off.
- No AI Gateway: its logging can keep prompts and pictures.
- Anything else using the same account or token is not counted here.

### Privacy and rights: what the published terms say

Read on 2026-12-23. This is a summary, not legal advice.

- **Cloudflare's data page:** it does not train on inputs or outputs, and for ordinary requests does not keep them after answering. Exceptions: features that store data, and what it must analyse or keep for legal obligations and its commitments.
- **Cloudflare's developer platform terms:** the customer keeps the rights in inputs and outputs. Cloudflare **and model providers** may scan both with automated tools for fraud, abuse, security threats and breaches of terms. Third-party models also come under their provider's terms.
- **Black Forest Labs' terms** (`bfl.ai/legal/terms-of-service`, revised 2026-08-01), which Cloudflare names for this model:
  - They claim no ownership, but take a perpetual, worldwide, sub-licensable licence over inputs and outputs, **including for training**.
  - Training can be opted out of by email to the address in the terms. That covers future training only, not what was already used, or kept for safety, security or legal reasons.
  - Real, identifiable people shown must have consented to the use of the input and output.
  - Commercial use of the service is restricted, except use of your own output as the terms permit. Output may not be used to train other AI models.
- **Unclear:** whether the Black Forest Labs terms apply when Cloudflare runs the model, since its weights are published under Apache-2.0. Until that is settled, assume they do for anything private.

**So a likeness photo is not sent.** The database refuses it, whatever consent and rules exist, until the owner has resolved this and sets it themselves in SQL. It is off by default, needs a written note, and no page or function can switch it on:

`update rose_image_limits set likeness_transfer=true, likeness_transfer_note='who decided, on what basis, and when' where provider='cloudflare';`

Product pictures are sent under the same terms. Authorize only pictures whose rights allow that. The engine itself also stays off until the owner records having read these terms (`terms_confirmation`).

Settings: `CLOUDFLARE_ACCOUNT_ID`, and `CLOUDFLARE_API_TOKEN` with permission for Workers AI only. Keep both in the worker's environment, never in the database or this repository. Behind a proxy, also set `NODE_USE_ENV_PROXY=1`.

`tests/db/image-live.sh` makes one real image of a made-up mug in a disposable local database. It refuses to start without explicit settings and stops at 1,000 neurons over all runs for the account: one run at a time, with its cost written down before the call. `--rehearse` runs the same steps with a stand-in.

## The $0 limit on production: what holds it

| Protection | Where | Holds even if the account became paid? |
|---|---|---|
| Every call counted at full price before it is made; daily budget; never above 4,500, so two days together stay below 10,000 | Database | **Yes, for this worker.** Beyond the free 10,000 is impossible through it |
| At most one call per attempt and three attempts per request | Database | Yes |
| Only one model, whose price is fixed as a minimum | Database and worker | Yes |
| All calls stop when Cloudflare says the allowance is used, or refuses the token | Database | Yes |
| Calls above 10,000 neurons fail instead of being billed | Cloudflare's **Workers Free** plan | **No.** On Workers Paid they are billed |
| Other uses of the same account or token | Nothing here | **No.** Not counted or limited here |

So the worker alone stays within the free allowance on either plan, but only the free plan protects against everything else on the account. The free allowance also applies on the paid plan, which itself has a monthly fee.

**How anyone can check it:** row 2 to 4 of `database/image_generation_status.sql` (limit, highest day, today), and in Cloudflare's dashboard the plan (must say Workers Free), Workers AI usage (must not be above row 4) and Billing (must be empty). If they disagree, delete the token first and ask later. A price increase by Cloudflare would not be noticed here: compare the neurons of one image in the dashboard with 110 every month.

Supabase's part: waking happens only when an image is due, far below the free 500,000 function calls a month. On a free Supabase plan going over a limit brings a warning, not a charge.

## Where the worker runs

Looked up on 2026-12-23 through a search tool that quotes the providers' pages; the pages themselves could not be opened from here. Check the linked page before relying on a limit.

| Place | Fits? | Why |
|---|---|---|
| **Supabase Edge Function, woken by `pg_cron`** | **Chosen** | Already part of the project, so private pictures go to no new company. [Limits](https://supabase.com/docs/guides/functions/limits): 150 seconds on the free plan, 2 seconds of computing, 256 MB. One image needs about 5 seconds, most of it waiting. No commercial-use ban was found in the search, but the terms were not read in full |
| Vercel Hobby function | No | [Hobby is for personal, non-commercial use](https://vercel.com/legal/terms); this site earns commission |
| GitHub Actions | No | [GitHub's terms](https://docs.github.com/en/site-policy/github-terms/github-terms-for-additional-products-and-features) limit its hosted runners to work on the software project itself. Secrets and private pictures would pass through a public repository's jobs, and [schedules can be late or dropped](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows) |
| Cloudflare Workers, free plan | No | [10 milliseconds of computing](https://developers.cloudflare.com/workers/platform/limits/) per run; checking one picture takes far more |
| The owner's Mac | Reserve | No limits, and `node worker.cjs` runs there today. But it must be on, awake and online, and holds the secrets |

Computing measured here, on a different machine: about 0.6 seconds for a 4-megapixel product picture and 0.3 seconds for the result. Product pictures above 5 megapixels are refused, to stay inside the limits. Only a deployed test can confirm this.

`edge.cjs` is the function; `build.cjs` packs it and its parts into one file without downloading anything. In a test it ran in Deno with nothing allowed but its seven settings, the database's address and Cloudflare's.

## The release check file

`executive_artwork_people_verify.sql` knows this queue: it finds nothing wrong with the queue applied, without it, and after its rollback (`PASS`, or with the library its 30 functions to review), and `STOP` or `REVIEW` when a part is missing, changed or left behind. It is generated: after any change to `image_generation_queue.sql` run `bash tests/db/rehearsal-checks.sh --rebuild`. Proven by `tests/db/image-release-checks.sh`. The version on `main` does not know the queue yet and shows `STOP` rows for its trigger and file rules. `executive_publication_verify.sql` and `executive_artwork_people_preflight.sql` say `STOP` while the queue is applied; see `RUNBOOK.md`.

## When the queue itself is broken

The queue adds two file rules and one trigger to tables the release uses. If the queue's tables are missing, locked, unreadable or damaged, only image generation stops:

- Its file rules answer "no" after at most 0.2 seconds a file, so the worker loses access and nobody gains any. Administrators are recognised first and never wait for the queue.
- Its trigger lets a person's own photos and artwork through. A worker's image is recognised by its path alone, stays typed AI and cannot be added by hand.
- A worker's draft still needs the answer who is shown before a likeness reference can be linked, because its path alone identifies it.
- **What is missed meanwhile:** an exact copy of a worker's image, saved by hand under a new name and typed as a photo, saved as a reference, or without the answer who is shown. Such a copy can go through every step while the fault lasts. Once the queue can be read again:
  - Attaching, approving, preparing and publishing refuse it until its type is corrected to AI and someone has said who is shown. If both are wrong, correct both in one save. Taking down always works. Repeating a step that already finished during the fault returns its old result and changes nothing; an unfinished publication still cannot go live.
  - The status check reports it in "No copy of a worker picture has another type" and "Who is shown was answered before use", with the number attached and live. Something already live stays live until a person takes it down.
  - A copy recorded as showing Amanda, although the picture was made without her likeness, is refused at the same steps and reported in "Nothing made without her likeness is recorded as Amanda". The way out is to correct who is shown.
- **Not covered:** someone taking away the right to *call* `rose_image_object_allowed`. PostgreSQL then refuses every read of private files. The release check file reports it; `image_generation_queue_rollback.sql` or applying the queue again repairs it.

`bash tests/db/image-faults.sh` tries each fault in the database and on the real administrator pages.

## Installing over an earlier version

If tables of an earlier version are present, `image_generation_queue.sql` stops with a message and changes nothing. Run `image_generation_queue_rollback.sql` first: it removes tables that were never used. Tables with history stay, and a developer must decide what happens to them. The rollback also switches `likeness_transfer` off, and it stays off if the queue is applied again.

## The worker's account and secrets

One Supabase Auth user used for nothing else, **not** in `shop_admins`, registered in `rose_image_workers`. It can run five functions, add one file for the request it holds, and read that request's references. Asked table by table, it reads no private row and changes none; it sees what every signed-in visitor sees, the published products (`tests/db/image-production.cjs`). It signs out after each run.

- **No service_role key, database password or administrator account is needed or used.** Supabase does place a service_role key in the surroundings of every Edge Function, and that cannot be switched off. This function never reads it, and has no outside packages that could. Whoever may deploy functions to the project could read all its secrets, so keep that right to the owner.
- A narrower role than "signed-in user" would need the project's signing key inside the worker, which is a far stronger secret. So this is the smallest one that works.
- Secrets are kept in Supabase only: the function's secrets, and Vault for the wake-up key and address. That key only lets someone ask the worker to look for work; what happens next is still decided by the database. Replacing each one: `RUNBOOK.md`.

To run it on a computer instead: `ROSE_API_URL`, `ROSE_API_KEY` (the publishable key), `ROSE_WORKER_EMAIL`, `ROSE_WORKER_PASSWORD`, `ROSE_IMAGE_ENGINE`, and Cloudflare's two settings. `node worker.cjs --once` makes one request, without `--once` it keeps asking. Needs Node 22.2 or later.

## Setting up ComfyUI

- `tests/fixtures/comfyui-workflow.json` shows the file format: a ComfyUI "API format" workflow plus the inputs a request may fill in. It is a fixture, not a tested recipe. A workflow must list exactly as many reference inputs as a request sends: one for the product, two when a person is shown.
- Enable an engine row whose `model`, `licence` and `workflow_sha256` (SHA-256 of that file) match exactly. The licence must allow commercial use; check the model, every add-on and any face tool separately.
- ComfyUI keeps its own copies: finished images in `output`, and the reference pictures as `rose-reference-0.img` and so on in `input`. The worker cannot delete them. Remove them by hand and keep that computer's disk encrypted.
- A prompt alone will not reproduce an exact product. The reviewer must compare every detail.

## Will the owner's Mac work? Read-only check

Paste into Terminal. It changes nothing and shows no name, serial number or files:

```
uname -m; sysctl -n machdep.cpu.brand_string hw.memsize; sw_vers -productVersion; system_profiler SPDisplaysDataType | grep -E 'Chipset|VRAM|Metal'; df -h / | tail -1
```

| Result | Meaning |
|---|---|
| `arm64`, macOS 13 or later | Worth trying. [Comfy Desktop](https://docs.comfy.org/installation/desktop/macos) supports Apple Silicon |
| `x86_64` with an Apple chip named | Terminal is running in Intel mode; treat it as Apple Silicon |
| `x86_64` with an Intel chip | Not a supported route. Comfy Desktop needs Apple Silicon, and PyTorch [announced the end of its Intel Mac builds after 2.2](https://dev-discuss.pytorch.org/t/pytorch-macos-x86-builds-deprecation-starting-january-2024/1690). An old or unofficial setup may run on the processor alone, slowly |
| Under 16 GB memory, or under about 30 GB free | Probably too small for a good model. These two limits are estimates, not published requirements |

## Connecting it later (not done)

- Pages for the permissions, the requests and their state.
- `.github/workflows/image-generation.yml` runs these tests separately from the release checks.
