# Private image worker

An optional program that makes AI campaign drafts by itself, for a person to review. The website, the release and publishing do not depend on it. **Status: not connected to the live website or database.** Whether a real image has been made is recorded in `IMPLEMENTATION_STATUS.md`; everything in CI uses stand-ins.

## What happens, without any manual step

1. The Executive worker prepares a campaign and assigns its image task.
2. The image worker asks for work over HTTPS. The database turns each open image task into one request, if the standing permissions allow it, using the campaign's product details and the authorized reference images.
3. The worker reduces the references below 512 pixels, has the cost counted, and makes one call. The picture is decoded in full and stored as a private PNG. Damaged, flat, oversized or wrong-sized files, and files with content credentials, are refused.
4. The picture is attached to its campaign as image type **AI**, marked as not reviewed by anyone. That type cannot be changed.
5. A person reviews it. Only the existing combined review and publishing steps can approve or publish.

A changed product, withdrawn permission or changed brand rule cancels the request. A failed or cancelled request is not repeated by itself; an administrator can ask again with `rose_image_request`. Artwork that is already attached is never replaced.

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
- **Link services hide the shop.** A ShopMy or other short or affiliate link gets no rule, and a product linked through one gets no image (`real_retailer_unknown`): save the shop's own link on the product. The list is `rose_image_link_service` in `image_generation_queue.sql`. **A service that is not on it cannot be recognised** and is treated as a shop, so never allow an address that only forwards to others.
- Endings shared by many shops, such as `co.uk` or `myshopify.com`, get no rule; `one-shop.myshopify.com` can. That list, `rose_image_shared_suffix`, is short and not complete. The returned products show what a rule really covers.
- `rose_image_outlook(campaign)` says what would be made, or why not. A renamed product or new product link needs its picture confirmed again. Photos stored sideways are refused.
- There is no page for these permissions yet.

## What only a person can catch

- **A private photo stored elsewhere.** The check covers the private bucket `rose-executive-assets` only: every file in its `references/` folder, and every file recorded as a likeness in `rose_exec_assets`, in whatever folder of that bucket. It does not look at unrecorded files in `campaigns/`, `generation-references/`, `generation-tests/` or other folders, at other buckets, or at photos that were never uploaded.
- **A changed copy.** The database refuses an exact copy of a private photo as a product picture, and an exact copy of a worker image as a photo, layout or likeness. A copy that was cropped, resized, edited or saved again is a different file, and nothing here recognises it. That covers both a private photo offered as a product picture and an AI image relabelled as a photo.
- **A person in the result.** The no-person rule is an instruction to the model, not a guarantee.
- **A wrong brand on the product.** Rules use the brand saved with the product. If that is wrong, the wrong brand's rule applies. Check it before authorizing the product's picture.
- **The product itself.** Compare every detail with the real one.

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
- Every call is counted at full price before it is made and never given back, retries and unknown outcomes included. Default budget 2,000 neurons a day (about 18 images); it cannot be set above 5,000.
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

## The release check files will say STOP

`executive_publication_verify.sql` compares the database with the release alone. Once this queue is applied it shows **exactly two STOP rows**, and marks the queue's functions for review:

- *Exactly as released: triggers*: `rose_image_asset_source` on `rose_exec_assets`
- *No unsafe rule on products, administrators or stored files*: `rose_image_worker_insert` and `rose_image_worker_read` on `storage.objects`

Any other STOP row, or anything in those two that does not start with `rose_image_`, is a real problem. Both go away after this queue's rollback. So finish and verify the release first, and roll the queue back before checking or changing the release. `tests/db/image-release-checks.sh` proves this.

## Installing over an earlier version

If tables of an earlier version are present, `image_generation_queue.sql` stops with a message and changes nothing. Run `image_generation_queue_rollback.sql` first: it removes tables that were never used. Tables with history stay, and a developer must decide what happens to them. The rollback also switches `likeness_transfer` off, and it stays off if the queue is applied again.

## Database credential: propose, do not create without the owner

One Supabase Auth user used for nothing else, **not** in `shop_admins`, added by the owner to `rose_image_workers`. It can run five functions, add one file for the request it holds, and read that request's references. Never use the service_role key, a database password or an administrator's account. It is still an ordinary signed-in account, so it also has whatever the site gives every signed-in visitor.

Settings: `ROSE_API_URL`, `ROSE_API_KEY` (the publishable key), `ROSE_WORKER_EMAIL`, `ROSE_WORKER_PASSWORD`, `ROSE_IMAGE_ENGINE`. Run `node worker.cjs --once` for one request, or without `--once` to keep polling. Needs Node 22.2 or later. To switch it off, set the worker's `active` to false or pause the Executive worker.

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
- An always-on computer or service for the worker. A free one has not been chosen.
- `.github/workflows/image-generation.yml` runs these tests separately from the release checks.
