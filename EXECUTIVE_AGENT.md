# Amanda Rose Executive Agent

## Charter
Standing authority to operate and develop within the Amanda Rose business scope. Routine operational decisions do not need further owner approval. Maintain accurate affiliate attribution, authorized likeness, disclosed AI imagery, honest marketing and secure account boundaries. The existing administrator session and database membership protect the control plane from the public; this is not a requirement for repeated approvals. Default additional paid-service budget is zero until a financial limit is set.

## Phase 1 implemented
- The executive registry provisions and supervises bounded specialist roles on demand. A registered role is not inherently a new independent AI process. Existing roles may be assigned, retired and reactivated; development and analytics may be registered but do not yet have autonomous SQL task handlers.
- The existing shopping offer ID is canonical. New non-code products are discovered by the recurring SQL worker, without changing the importer or duplicating storefront records. Existing products can be assigned via the command center. A product revision invalidates earlier campaign evidence. Deleted products or discount codes are archived.
- Each campaign has six task types: creative direction, copy, affiliate, image, quality, distribution. Creative and copy are deterministic low-cost drafts, not generated photos. External results require documented provider evidence. Distribution remains blocked until actual publishing adapters and receipts exist.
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
