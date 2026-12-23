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
| Picture of the exact product, with rights and permission to send it to the provider | `rose_image_authorize_reference('product', …)` after uploading to `generation-references/` | No image of that product |
| Brand or retailer rule: AI images yes or no, people yes or no | `rose_image_set_brand_rule` | AI images allowed, never with a person |
| Likeness photo, with consent for AI use and for sending it to the provider | `rose_image_authorize_reference('likeness', …)` | No person in any image |

The strictest matching rule wins. A person appears only when every matching rule and the likeness consent allow it. `rose_image_outlook(campaign)` says what would be made, or why not. A renamed product or new product link needs its picture confirmed again. Photos stored sideways are refused; save them upright first. There is no page for these permissions yet.

The no-person rule is an instruction to the model, not a guarantee. The reviewer must check for people, and compare every detail of the product.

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
- No AI Gateway: its logging would keep prompts and pictures. Without it, Cloudflare states that it does not keep or train on them.
- Anything else using the same account or token is not counted here.

**Commercial use:** the model's weights are Apache-2.0. Cloudflare's data page says the customer owns the output, and also that a model may have its own terms; it links to `bfl.ai/legal/terms-of-service`. The owner must read those terms and record it (`terms_confirmation`) before the engine can be enabled.

Settings: `CLOUDFLARE_ACCOUNT_ID`, and `CLOUDFLARE_API_TOKEN` with permission for Workers AI only. Keep both in the worker's environment, never in the database or this repository. Behind a proxy, also set `NODE_USE_ENV_PROXY=1`.

`tests/db/image-live.sh` makes one real image of a made-up mug in a disposable local database. It refuses to start without explicit settings and stops at 1,000 neurons over all its runs. `--rehearse` runs the same steps with a stand-in.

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
