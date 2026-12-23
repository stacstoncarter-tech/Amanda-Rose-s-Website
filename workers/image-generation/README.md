# Private image worker

An optional program that draws requested campaign images on a computer the owner controls. The website, the release and publishing do not depend on it. **Status: not connected to anything. No real image has been generated with it.** Tests use a stand-in for ComfyUI.

## How it works

1. A signed-in administrator requests an image (`rose_image_request`), confirming rights, exact product, AI disclosure and retailer rules, plus consent when a likeness is used.
2. The worker asks for work over HTTPS. It opens no port. One worker holds a request for up to two minutes at a time, renewed while drawing, 30 minutes at most. Three attempts, with longer waits between them.
3. The engine draws it. The worker decodes the whole PNG, removes embedded text such as the prompt, and refuses damaged, flat, oversized or wrong-sized files and files with content credentials.
4. The file is stored in the private bucket and listed as an **AI-generated, unreviewed draft** with its engine, model, licence, workflow, seed and checksum. Product changes cancel the request.
5. A person views it, attaches it, and the existing combined review and publishing checks decide the rest. The worker cannot attach, review or publish.

## Engines

| Setting | What it is | State |
|---|---|---|
| `test` | A striped pattern. **Not image generation**; the database never accepts it as artwork | Off until enabled |
| `comfyui` | ComfyUI on the same computer (`127.0.0.1`), with one workflow file the owner approved | Adapter tested against a stand-in only |
| `cloud` | No provider and no network code | Disabled |

## Credential: propose, do not create without the owner

One Supabase Auth user used for nothing else, **not** in `shop_admins`, added by the owner to `rose_image_workers`. It can run four functions, add one file for the request it holds, and read that request's one likeness photo when a likeness was requested. Never use the service_role key, a database password or an administrator's account. It is still an ordinary signed-in account, so it also has whatever the site gives every signed-in visitor.

Settings come from the environment: `ROSE_API_URL`, `ROSE_API_KEY` (the publishable key), `ROSE_WORKER_EMAIL`, `ROSE_WORKER_PASSWORD`, `ROSE_IMAGE_ENGINE`, and for ComfyUI `COMFYUI_WORKFLOW` and optionally `COMFYUI_URL`. Keep them and the real workflow file out of this public repository. Run `node worker.cjs --once` for one request, or without `--once` to keep polling. Needs Node 22.2 or later.

To switch it off, set the worker's `active` to false or pause the Executive worker.

## Setting up ComfyUI

- `tests/fixtures/comfyui-workflow.json` shows the file format: a ComfyUI "API format" workflow plus the inputs a request may fill in. It is a fixture, not a tested recipe.
- Enable an engine row whose `model`, `licence` and `workflow_sha256` (SHA-256 of that file) match exactly. The licence must allow commercial use; check the model, every add-on and any face tool separately.
- ComfyUI keeps its own copies: finished images in `output`, and the likeness photo as `rose-reference.img` in `input`. The worker cannot delete them. Remove them by hand and keep that computer's disk encrypted.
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

- Creative Production: a request form, and a list of requests with their state.
- If artwork gains an image-type column, `rose_image_complete` must set it to AI-generated.
- `.github/workflows/image-generation.yml` runs these tests separately from the release checks.
