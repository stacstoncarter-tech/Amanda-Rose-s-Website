# Approved homepage release — 2026-11-08

The user approved public release of the shopping highlights and circular photographic category navigation.

## Scope

- White shopping box, thin black border, original supplied floral logo, original-resolution Halara/Aerie product imagery.
- Six category photographs in circles with a 2px black stroke, six across desktop / three across tablet / two across mobile. No pink background gradient. Existing category labels, descriptions, and destinations retained.
- Changes are based on production branch 679595de1a0c1c544808a51d0e1bec49512d5cf9. Existing header, banner renderer/editor, carousel styling, admin code, and database records are preserved. Earlier development banner work remains separate.
- Files: index.html, rose-shopping-highlights.css, rose-explore.css, three artwork assets, and this ledger.

## Validation

- IMPLEMENTED: approved design ported to a clean checkout of current main.
- TESTED PASS: header and banner HTML byte comparisons; banner scripts/editor/CSS and global header files byte-identical to main; all homepage inline and root JS syntax checks. No data writes.
- Previously reviewed design at 1363/800/390 widths passed image, geometry, white-background, overflow, and category navigation checks.
- Release-specific browser QA PASS: 1363px desktop shows six loaded circular photos and three live shopping products; 800px tablet has three columns; 390px mobile has two columns; circles remain square with 50% radius and no text/page overflow. Protected deployment verification PASS: dpl_E1ajDLqR3xmmX8YQYVqQzd17uJaV READY; homepage HTTP 200 and source matches.
- Existing banner persistence limitations are outside this design release; no banner implementation changes are included.

## Release

- GitHub PR #2 merged: https://github.com/stacstoncarter-tech/Amanda-Rose-s-Website/pull/2. Release commit d0e506fa23789b873484a7c0ebc453756ea05524. Merged tree exactly matches the validated source tree dec32081d8fc7e3a9474f31fdec7369ba19827e8.
- Production deployment dpl_9HFaD3M64pcaAdbRSwXz6NqhQA1R READY. Canonical site https://amanda-rose-website.vercel.app/ points to this deployment.
- Production homepage, category CSS and shopping CSS return HTTP 200 and match validated source. Browser opens the canonical public URL without sign-in; confirms six circular photos, all photos loaded, original 2414px Halara and 1400px Aerie product images loaded, no category gradient and no page overflow.
- Existing header and banner files remain unchanged from the previous production source. No issue found in the checked release flow; no full admin/persistence verification is claimed.
- IMPLEMENTED, TESTED, DEPLOYED and VISUALLY VERIFIED for the shopping/category design release. Earlier banner-development PR #1 is unchanged.
- Follow-up commit for this evidence changes documentation only.
- Rollback: prior production deployment dpl_E744dV8AG2HDcrvjvMMjc2aftboL.

# Approved site architecture implementation — 2026-11-08

- IMPLEMENTED: Shop & Save hub; departments, category/subcategory views, alphabetical brand directory and brand views; deals and existing discount-code page; curated collection directory/views; canonical product/offer details; Explore, community, and complete public sitemap.
- IMPLEMENTED: Dedicated Beauty Life, Fashion, Faith, Journal, Unbox, Mini-Series, and Delores routes using shared rose-content.js and existing media player. Existing homepage cards and categories now link to their dedicated pages. Existing content gets relevant department shopping links; explicit product/content IDs are supported through shopping-curation.json.
- Future-page rules persisted in AGENTS.md and SITE_ARCHITECTURE.md; taxonomy centralized in rose-site-map.js. Current products classified by existing IDs, including Halara clothing presentation corrected from Beauty to Fashion without database writes.
- TESTED PASS: scripts/check-site.py validates local HTML references, all 20 inline/external root JavaScript units, unchanged homepage header/banner HTML and protected banner/editor/header CSS assets. Public data reads returned 200: 8 product records, 4 code records, 3 content records. No schema, records, auth, or admin tools changed.
- TESTED PASS: browser at 1363px: hub, four departments, Fashion (8), Activewear (2), brands, Aerie (2), deals (4), favorites (5), collection directory, empty skincare, missing-product recovery, Explore, sitemap, community. Search + Halara brand filter = one matching product; retailer tracking URL preserved on product details. All checked desktop pages have no horizontal overflow.
- TESTED PASS: content hub displays 3 published videos; Fashion displays 2 with shopping links; Beauty, Faith, Journal, Unbox, Mini-Series, and Delores show honest empty states for current records.
- VISUALLY VERIFIED: desktop shopping hub and 390px embedded mobile viewport (single-column grid, no overflowing main content). Further responsive checks and release evidence recorded below.
- Limitations: collections/series without curated published content remain empty. Precise category, collection, deal, and featured-content relationships are versioned in shopping-curation.json; new admin classification controls are not included. No full authenticated admin or banner-persistence regression claimed; those modules are unchanged.
- DEPLOYED: pending preview verification and release. Rollback production remains dpl_9HFaD3M64pcaAdbRSwXz6NqhQA1R.
- Additional responsive QA PASS: 390px embedded mobile viewports for shopping, product, Fashion content, and Activewear category; 800px tablet shopping viewport. All main containers have scrollWidth equal to clientWidth; mobile grid is one column, tablet two columns. Shared content renderer retested after extraction (Fashion: 2 cards).

## Architecture release evidence
- GitHub PR #3 merged after Site map quality checks run 42522532727 passed. Implementation commit b4e6206e6120024fce1cf69e95b9fd56dbd3cf2f; merge commit 758aa5d5c97efce9e123b6e990f9a873f8bf5395; merged tree dda84c4f26866c71364700046fa2a294e325cbf1 exactly matches tested preview.
- Preview dpl_AuaYF1vytAo7DGhARC3vidhhzQMK READY, authenticated fetch HTTP 200. Browser verified 8 products, Aerie brand filter (2), sorting, and Beekeepers Naturals code copy confirmation.
- Production dpl_3Apwg6JqKR4jmTcK9VVYtGPwFnP6 READY, canonical https://amanda-rose-website.vercel.app/ assigned successfully. Public browser verified shopping (8), sitemap category links, and navigation to Activewear (2).
- Production HTTP verification PASS: 28 public routes/assets return 200; shared shopping/content scripts, taxonomy, and curation match released source bytes.
- IMPLEMENTED / TESTED / DEPLOYED / VISUALLY VERIFIED for the approved architecture scope. Full admin, external video-provider playback, and pre-existing banner save/read-back behavior were not retested. No background monitoring configured by this change.
- Files: shopping hub and shared shopping renderer/taxonomy/curation; content hubs and shared content renderer; Explore/community/sitemap; homepage and gateway destinations; code-offer detail links; AGENTS.md, SITE_ARCHITECTURE.md, status ledger, and CI/static checker.
- Remaining content work: populate empty editorial/series sections and curate explicit product/video and seasonal/gift-guide collections as material is published.
- Rollback target: dpl_9HFaD3M64pcaAdbRSwXz6NqhQA1R.

## Development to-do list — updated 2026-12-07

- [ ] Populate empty editorial and series sections.
- [ ] Curate product-to-video/tutorial/outfit connections and seasonal/gift-guide collections.
- [x] Add admin controls for departments, categories, subcategories, collections, and product/content relationships.
- [ ] Complete authenticated admin, banner save/read-back, and embedded-video workflow testing.
- [ ] Build an admin vendor-product import web/app plugin (browser extension or equivalent). Admin browses a vendor website, selects a product, and clicks Add to Amanda Rose. Automatically populate available product title, description, images, brand/logo, price, and source URL in the site’s product editor; retain affiliate/tracking links. Allow review/editing, category assignment, and explicit publishing confirmation. Detect existing products to avoid duplicates, show import/save success or errors, and handle missing fields without inventing information. Follow the approved sitemap and use the existing canonical product record. Status: planned, not implemented.

## Admin catalog controls — 2026-12-07

- IMPLEMENTED in development branch: catalog-admin.html, rose-catalog-admin.js, shared rose-catalog.js, Shop Manager entry, public shopping/content metadata consumption, proposed additive database SQL, and tests. Existing products/codes, homepage header/banner, admin authentication, and publishing status are preserved.
- Controls: brand, department, category, subcategory, collections, deal type, and explicit related content; searchable product list, clear dirty/saving/saved states, read-back verification, compare-and-set conflict detection, same-origin verified admin session.
- TESTED: 8 Node tests pass for taxonomy validation, rejecting removed content/unknown collections, duplicate selections, null legacy fallback, overriding metadata, clearing relationships, reverse-link synchronization, and immutable inputs. Existing static checker passes 22 JavaScript units and all local links; protected homepage/banner assets unchanged.
- BLOCKED: connected Supabase account Amanda's Website lists zero projects; SQL inspection for ufymqixqdtoaoljfnrca returns permission denied. No schema change, policy change, or data write was performed.
- DEPLOYED: no production release for this change. VISUALLY VERIFIED: NOT TESTED. Authenticated persistence, conflict handling against live PostgREST, RLS authorization, and full browser acceptance remain pending restored project access.
- Next: reconnect Amanda's Website Supabase account with access to ufymqixqdtoaoljfnrca; inspect/apply additive SQL, verify disposable draft save/read-back and anonymous update rejection, run desktop/mobile browser tests, then release. Vendor browsing plugin remains a separate planned phase.

### Restored project access and database verification — 2026-12-07
- Correct project confirmed: amandas website, ufymqixqdtoaoljfnrca, ACTIVE_HEALTHY, through the reconnected Supabase connection. The older Amanda's Website link remains empty; use the working connection for this project.
- Inspected existing schema, grants, and RLS: shopping_offers updates require shop_admins membership with both USING and WITH CHECK; RLS remains enabled. Applied additive migration add_shopping_catalog_metadata (nullable catalog JSONB with object constraint). Existing rows and policies were not rewritten.
- Database integration PASS in a rolled-back transaction containing one disposable draft: approved-admin save/readback; stale compare-and-set rejection; non-admin update denial; anonymous draft-read and update denial. Fixture rolled back.
- Local tests repeated: 8 catalog tests, 22 JavaScript checks/local references/protected homepage comparisons PASS.
- Preview deployment dpl_FUdZnA364H3Fa8NozdxbpAkgybsW READY, implementation e6c70750e8b6a553709325be4764ad1d1f039b43. Catalog login page loads. Authenticated browser test BLOCKED: website returned Invalid login credentials after secure sign-in. User sign-in needed; do not confuse website admin credentials with Supabase dashboard credentials.
- Security advisor: one existing warning, leaked-password protection disabled in Auth. No RLS advisories reported. Remediation: https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection .
- Production frontend remains unchanged; draft PR #4 awaits browser save/read-back, responsive checks, and release.

### Authenticated browser acceptance — 2026-12-07
- PASS: website admin sign-in confirmed by loaded product list and classification controls.
- PASS: created one clearly labeled disposable draft via database connector; browser selected it, saved QA brand/Fashion/Clothing/Activewear/Seasonal Finds, and displayed Organization saved and verified. A full browser reload retained every value.
- PASS: linked one existing published content item on the disposable draft and cleared Seasonal Finds; saved and fully reloaded; selected content persisted and collection remained cleared. Existing products were never edited.
- PASS: desktop main content width equals scroll width (1200px). Live authenticated mobile visual testing was not repeated for this release; the organizer has a one-column breakpoint at 650px.
- Cleanup: only draft 419c218e-1658-481c-8c9d-deb373b8b379 with exact QA label was removed after testing.
- GitHub quality checks pass at e0614e853b552784df3f96a7ad4aa267df1a1ca4. Final evidence update is documentation only; application source remains e6c70750e8b6a553709325be4764ad1d1f039b43. Production frontend release follows these passing acceptance checks.

### Catalog production release — 2026-12-07
- PR #4 merged at e030af6b000c4e23682c110f29e711e1650c93a8. Final evidence commit a865a857afb040a5c623ecbd7b01f7f655c2ecf9 changes only documentation from the CI-passing application source.
- Production deployment dpl_FdjV3EfmSqFWg9ZwGCfN3bf5FKRm READY. Seven canonical production pages/assets returned 200 and matched tested source bytes, including catalog organizer, scripts, public shop and existing product editor.
- Public browser opened https://amanda-rose-website.vercel.app/catalog-admin.html and confirmed the normal admin sign-in form; authenticated preview save/read-back/reload passed. Preview product list refreshed and confirmed disposable draft removal.
- IMPLEMENTED / TESTED / DEPLOYED. Desktop browser verification PASS; authenticated mobile visual verification NOT REPEATED. Existing product data preserved (14 offer records after cleanup, no catalog overrides on originals).
- Next phase: vendor product-import browser/web plugin. Rollback frontend target: dpl_3Apwg6JqKR4jmTcK9VVYtGPwFnP6; retain nullable catalog column/data during rollback.

## Vendor product import — 2026-12-07
- IMPLEMENTED: Manifest V3 Chrome extension with on-demand activeTab/scripting permissions; JSON-LD/Open Graph extraction, ProductGroup variant handling, missing-field warnings, review popup, and explicit transfer into authenticated Shop Manager. Packaged download and install page linked from editor.
- IMPLEMENTED: validated fragment receiver, draft defaults, same retailer/path duplicate detection, brand and recorded price/currency/date fields; save/read-back verification; organizer preserves import metadata; public product price snapshots are dated and qualified. No migration or existing-record write.
- TESTED: 20 Node tests PASS, including exact ProductGroup common/selected-variant pricing, ambiguous pricing rejection, safe URL validation, tracking retention, duplicate detection, missing fields and least-privilege manifest. Site static/protected-homepage checks PASS: 24 JavaScript units, all local destinations, unchanged protected homepage/banner assets.
- LIVE EXTRACTOR PASS: Aerie title/image/description/brand/USD19.97; Halara title/image/description/brand/USD34.95 (logo unavailable and flagged); Fashion Nova coat title/image/description/brand/logo/USD74.99 with original query retained. Read-only execution of the exact extractor; native Chrome popup/install NOT TESTED.
- DEPLOYED: pending preview. Authenticated import apply/save/reload and responsive visual checks pending. Existing banner acceptance tests NOT RETESTED; protected files unchanged.

### Continuation verification — 2026-12-08
- TESTED PASS: reran all 20 Node tests and the 24-unit JavaScript/local-destination/protected-homepage checker. Download ZIP contains exactly the six extension source files with matching bytes. Credential-pattern scan found no matches in the changed text files.
- Confirmed existing remote importer commit 43bc6d5ed118e17403976abdbd960070159d119b and local implementation 17b5629 have identical Git tree f9a60c18883ab6e95aab40e3f52918a56cdba8c0. Existing draft PR #5 and preview dpl_C4DmzGGLtBbMh38fyj7P3cgKdwtT are already present; no source upload is necessary to test that preview.
- DEPLOYED: existing preview READY; opened installation page and Shop Manager successfully in browser. Production remains unchanged.
- BLOCKED: preview Shop Manager requires administrator email/password sign-in before disposable draft import/save/read-back tests. Native extension install/popup and mobile visual checks remain NOT TESTED.
- Automatic approval review rejected attempted Git pushes over authorization for external disclosure. No push succeeded; no alternate write route was attempted. Any further GitHub write requires resolving that approval block.
- Next: secure admin sign-in, disposable draft import/save/reload and duplicate tests, responsive checks, then resolve GitHub write approval and release only after acceptance passes.

### Importer authenticated acceptance — 2026-12-14
- IMPLEMENTED: existing PR #5 source 43bc6d5ed118e17403976abdbd960070159d119b. No application changes in this continuation. GitHub site-map check completed SUCCESS at that commit.
- TESTED PASS: secure website administrator sign-in; captured payload receiver clears URL fragment; new capture defaults to draft and retains title, description, brand, exact price/currency and tracking URL; Fashion selection; Save offer returns saved-and-verified confirmation.
- TESTED PASS: full browser reload retained draft status, all imported fields, selected category and original tracking URL. Repeat capture with changed tracking opened existing canonical ID without creating/updating a duplicate.
- TESTED PASS: Organize Catalog shares the signed-in session. Saving Fashion/Clothing preserved imported price, currency, capture timestamp, and retailer tracking URL, independently confirmed via database read. Main width/scrollWidth both 1200px at 1363px viewport.
- Cleanup: removed only disposable draft 56faca99-5d99-470e-850f-0ae95ef41aaf using exact ID/name/status/URL predicates; independently confirmed zero remaining matches and original 14-row total. Existing products were not edited.
- DEPLOYED: existing preview dpl_C4DmzGGLtBbMh38fyj7P3cgKdwtT; production unchanged. VISUALLY VERIFIED: desktop catalog portion only; mobile NOT TESTED.
- BLOCKED: user approved unpacked extension test installation, but browser security policy prohibits chrome://extensions and disallows alternate installation workarounds. Native extension install/popup remains NOT TESTED.
- RELEASE AUTHORIZED: on 2026-12-14 the user explicitly approved repository updates, merging PR #5 and production deployment, after disclosure that native extension popup and mobile layout remain untested. Release verification follows below.

### Vendor importer production release — 2026-12-14
- User explicitly authorized repository update, merge and deployment with native popup and mobile testing limitations disclosed.
- PR #5 merged at 6cc0505ec76a69b90a0d49a2cca116fd64f03ae1 after Site map quality checks run 49362026022 completed SUCCESS on evidence head 1d12cfe4e4bc34b7237eb71813151e4e7b9c8c61. Evidence changes are documentation only from the tested importer source.
- Production deployment dpl_Ak588WXf5XFAaxHaYR9dPL4UWsv6 READY, target production, exact merge SHA; canonical amanda-rose-website.vercel.app assigned.
- Production browser PASS: product-import.html displays installation instructions and download. Browser download completes; ZIP bytes exactly equal inspected source package.
- HTTP/source PASS: product-import.html, offer-editor.html, rose-product-import.js, rose-product-import-ui.js, rose-catalog-admin.js, rose-shopping.js and index.html each return HTTP 200 and exactly match tested local source.
- IMPLEMENTED / TESTED / DEPLOYED for web importer flow. Authenticated preview acceptance and cleanup are recorded above. VISUALLY VERIFIED: desktop catalog portion and production installer page; mobile NOT TESTED. Native extension installation/popup NOT TESTED due cloud browser policy; user approved release with these limitations.
- This release ledger update is documentation only; deployed application remains exact merged source. No monitoring is claimed.
- Next: install extension in desktop Chrome and validate native capture/popup. Rollback production deployment: dpl_FdjV3EfmSqFWg9ZwGCfN3bf5FKRm.

### Responsive follow-up — 2026-12-14
- User reports the Chrome extension has been installed on their computer. Native capture → Review in Shop Manager result is still pending; installation was not independently observed.
- Created isolated QA branch qa/importer-responsive-checks from 45379ebbd07e8145c6ebdac9b30d20a551ecb418, with qa-responsive.html viewport harness. Preview dpl_Cd9LFXmVMXypJ3KKaCwn8Wztpmuc. No application source or production data changes.
- Browser PASS: installer at iframe CSS widths 390 and 800; document client/scroll widths 375/375 and 785/785 respectively (vertical scrollbar consumes 15px). Reviewed screenshot; main text/download/install instructions fit.
- Browser PASS: Shop Manager SIGN-IN screen at those iframe widths. Phone fields stack; tablet fields use two columns. Client/scroll widths 375/375 and 800/800. These are browser frame layout tests, not physical-device, touch, or signed-in-mobile tests.
- Harness-only issue: missing statement separator prevented its form route switch/measurement script from running. Source corrected in QA commit 2c06359599517f755cb65b50d88ff3829df9c498; corrected JavaScript passes node --check. Measured application frames directly using browser frame locators, navigating via existing application links. Corrected harness controls have not been redeployed or browser retested.
- Signed-in mobile editor, catalog mobile workflow, and native extension capture remain NOT TESTED. Observed shared header logo/navigation crowding is pre-existing and outside this importer follow-up; no header changes made.
- Production application remains dpl_Ak588WXf5XFAaxHaYR9dPL4UWsv6. Next: user-reported native capture result; authenticated mobile workflow testing.

## Catalog visibility and 10,000-product capacity — 2026-12-14
- Native extension capture succeeded and saved Akaira Blazer Dress as draft/unfeatured. User selected Publish in shop only; only ID 080dcb79-ab97-4f90-80ee-34b7dec0b613 was published with featured=false. Anonymous read confirms visibility.
- IMPLEMENTED: public database pagination (24/page); brand directory (50/page); server-side prefix search/filter/sort; admin products and organizer (50/page); database-wide duplicate lookup; off-page edit metadata preservation; clearer draft/shop/homepage save messages; homepage query limited to three featured items.
- Applied additive read models and SELECT-only view permissions. Views are security invoker; existing original rows and RLS policies preserved. Compatibility defaults in rose_catalog_meta mirror shopping-curation.json. Keep them synchronized if legacy fallbacks change.
- TESTED PASS: 30 Node tests and 24 JS/static units; protected homepage/header/banner unchanged.
- SQL scale test: 10,000 synthetic published products within a rolled-back transaction. Pages contain 24 distinct products after offset 1,000; search finds a late product; anonymous drafts zero; legacy Halara Fashion classification preserved. Zero surviving fixtures. Deep-page query offset 9,000 used ordering index, ~459ms in one EXPLAIN ANALYZE; no concurrent-traffic claim.
- Security PASS: views SELECT-only, anonymous admin duplicate RPC denied, dress visible. Advisor only reports pre-existing disabled leaked-password protection.
- Preview PASS (dpl_jVymiuvefT4iopUeT2eXGRTehULt). Public search isolated Akaira Blazer Dress, its detail page showed the captured price and complete retailer URL, and brand and Activewear filters returned expected results. A simulated 10,000-product browser fixture rendered 24 cards per page and found an item near the end by search.
- Signed-in preview showed 11 products and four promo codes. Admin search isolated a matching record, and the duplicate test left the original count unchanged. Database confirmed zero QA duplicate rows.
- Shop Manager backup fetches the full dataset on demand in ID order. A mocked API with a lower page cap returned all 10,004 rows, including four codes, without duplicate IDs. Exact PR commit passed GitHub site-map CI.
- DEPLOYED to production on 2026-12-17. Application commit 3a7138e83197c2cadd3f549db4d858ae813c2d56, Vercel deployment dpl_7BP27GzDWrq9i9bSt1CJgjxdpcPC, READY on amanda-rose-website.vercel.app.
- VERIFIED in the live desktop browser. Shop search returned Akaira Blazer Dress, the product page opened with its captured price and original retailer URL, and the homepage rendered three other featured offers. Concurrent load and physical-device testing were not performed.

### Catalog follow-up — 2026-12-17
- Mobile browser PASS in Chromium emulation at 320px, 412px, and 810px CSS widths, using the application routes with a 10,000-item stub API. Touch interaction paged 24 products at a time, returned to page one, searched for the final product, opened its detail, preserved the retailer variant, and navigated the brand directory. Shop, detail and brand pages fit all three widths without horizontal overflow. Physical devices, Safari, and signed-in mobile administration were outside this run.
- Concurrent database PASS on isolated PostgreSQL 17 with both catalog migrations, public-role RLS, 10,000 published test products and 100 drafts. Twelve connections completed 120 mixed queries, 24 per operation, with correct totals, page contents and brand counts. Anonymous draft reads returned zero. Client-side p95 was 76 ms for the first page, 990 ms at offset 9,000, 2,388 ms for a late search, 2,213 ms for a brand filter and 2,671 ms for the brand directory. These are local SQL timings. Supabase gateway latency, real shopper traffic and sustained production load were outside this run.

### Catalog query performance — 2026-12-18
- The anonymous-role query plans showed per-row brand and search calculations during catalog scans. The new migration stores the same computed values automatically on product changes, replaces the affected indexes, and keeps the existing view columns and RLS rules.
- On isolated PostgreSQL 17, 120 reads across 12 simultaneous connections passed with 10,000 published offers and 100 drafts. Comparing the same workload before and after the migration, p95 dropped from 2,708 ms to 85 ms for late-item search, from 2,575 ms to 8 ms for brand filtering, from 3,168 ms to 72 ms for the brand directory, and from 1,113 ms to 164 ms for a deep page. Repeat-run results varied. Timings exclude the Supabase gateway and are not production latency measurements.
- Verified editing recalculates search terms and brand metadata, retailer URLs remain the same, scheduled offers and drafts stay private, and anonymous writes and duplicate lookup remain disallowed. Backup uses the original editable offer schema and excludes the database's derived columns.
- RELEASED on 2026-12-18. GitHub checks passed for ac29d549f77c3f799f4fc211081728ff1e3afca4. Preview dpl_3LTvzQTTZvtknCq9SZb7djr5QbmT and production dpl_B9UGcVX17YryTdfc8okBeigcksf9 served the updated backup. Production application commit ce84e226debf714fdca2d4c508214c9d6d12b73a. Supabase migration `store_catalog_search_fields` succeeded. The rollback was exercised in the isolated database.
- Production verification confirmed all 15 saved offer/code records retained the same original field values. Anonymous reads found the dress in the shop with its original variant URL and homepage feature disabled, and returned zero drafts. Live browser search found the dress and the brands directory returned Aerie with two finds.

### Temporary no-sign-in Shop Manager — 2026-12-18
- User requested removing the sign-in screen from the actual Shop Manager during development, after disclosure that public access permits anyone with the page/API URL to edit or delete offers.
- IMPLEMENTED on branch feature/temporary-open-shop-manager: Shop Manager and organizer load using the anon API role; sign-in controls hidden; draft descriptions clarified; database/temporary_open_manager.sql and database/restore_shop_manager_auth.sql provide explicit apply and rollback paths.
- Preview dpl_FXeu27VNAeDqTL577AaKXuAVBaJr loaded the Shop Manager and organizer without signing in. Eight published product cards and four promo codes were visible; organizer listed the eight products and published stories. Source syntax checks passed. Live Save/Delete remain untested pending database access change. Public production remains protected until the migration and release are verified.
- WARNING: enabling the migration permits anonymous draft reads and offer creation, update, publishing and deletion through the Supabase API, even without visiting the admin page. Reapply the rollback as soon as development is finished.
- Database migration temporary_open_shop_manager applied after a successful rolled-back SQL syntax check. Preview browser saved/read-back a disposable fashion draft via anonymous API, and exact-ID/name/status/URL cleanup removed only that QA draft. GitHub Site map quality checks run 50241642618 completed SUCCESS at d9efd4b5c23e1a857717c45bdb2900ba33024d06. Live production frontend still has its login screen at this point; the database public-access window is open.

### Temporary open Shop Manager production release — 2026-12-18
- PR #8 merged at 91abf399fcd15e2f5ee0600b5450ea61a1e38673 after Site map quality checks run 50241888207 passed on application/evidence commit 2ed90b7688ef306a9b87ac6c324286419fb253d2. Production deployment dpl_HxsS9eE9dSNy9m722FUmm7zsfHnT reached READY.
- Canonical production browser verified Shop Manager opens without login, shows 11 saved products including drafts and four codes; Organize Catalog opens without login and loads 11 products and published content. Preview anonymous save/read-back succeeded for a disposable draft, followed by exact-ID cleanup. No existing product records were modified.
- Database migration temporary_open_shop_manager remains active. Any anonymous caller can read drafts, create/edit/publish/delete shopping offers through the public API. This access persists until database/restore_shop_manager_auth.sql is applied and the original admin frontend is redeployed. Do not call drafts private while this mode is active. Physical mobile viewport and sustained concurrent writes are not yet tested.
- Reversion: first redeploy the prior frontend dpl_7BP27GzDWrq9i9bSt1CJgjxdpcPC, then apply database/restore_shop_manager_auth.sql and verify anonymous writes are denied. If urgent, apply database rollback immediately to stop public writes, accepting temporary manager save errors until the frontend is restored.

### Mobile Shop Manager and Catalog Organizer — 2026-12-18
- Verified the previous signed-in preview session opened both admin routes against the connected catalog. During this test, production moved to the separately released temporary no-sign-in version. The organizer fixes were ported to that version and rerun against isolated stub data.
- Chromium touch emulation at 320px, 412px and 810px saved and searched an unfeatured draft, opened the organizer, classified it as Fashion → Clothing → Dresses, and verified persistence after reload. Draft status, captured price and retailer URL were retained. Both pages fit at all three widths.
- Reproduced and fixed an invalid pager state after saving and a dropped search when a previous load was pending. The draft indicator now describes storefront visibility. The mobile tests exercised pagination boundaries and delayed searches. Physical devices and production writes were outside the test.
- RELEASED on 2026-12-18. PR #9 passed GitHub site-map CI at dc0c95d8ecf1c03aca4c43b23eb7617964eb1842. Production application commit 4b5212802cdf746dfd117b5e58d4e56fb6c05e68 deployed as dpl_7p9zBMsSrw7muYSCJkMY7HfZeDbH. Live browser opened Shop Manager and Catalog Organizer and searched Akaira. The one-result view showed the published dress and disabled both paging buttons. Live verification was read-only.

### Open-manager mobile and product classification QA — 2026-12-18
- Isolated QA deployment dpl_8gF8AxRnJnEZKkv9pbxEqpQJUcJa rendered the current Shop Manager and catalog organizer at 390px phone and 800px tablet iframe CSS widths. Both loaded the full 11-product admin list and had document scrollWidth equal to clientWidth (375/375 and 785/785 after vertical scrollbar); no horizontal page overflow. Phone organizer search filtered to Akaira only. This is Chromium frame testing, not physical-device or touch certification. QA harness remains on qa/open-manager-mobile and was not released to production.
- Corrected only Akaira Blazer Dress ID 080dcb79-ab97-4f90-80ee-34b7dec0b613 from Beauty to Fashion / Clothing / Dresses. Kept published, homepage featured=false, retailer variant URL, brand and recorded price metadata. Live anonymous Fashion Dresses listing returned Akaira and Tahoe Fringe Dress. No other offer rows were changed.

### Shop Manager sign-in restoration — 2026-12-18
- Applied `restore_shop_manager_auth` to remove temporary anonymous draft access and write policies, and restored the administrator-only duplicate lookup. Anonymous-role verification returned zero drafts, eight public products and no anonymous write policy or duplicate execute grant.
- Restored the sign-in screens and shared verified administrator session. Retained the latest organizer pagination and queued-search behavior, the stored catalog indexes, and full backups.
- The shipped capture extraction code generated a disposable vendor payload. In isolated Chromium tests at 320px, 412px and 810px, the storefront editor rejected applying the capture before sign-in, then accepted it as a private draft after sign-in. It preserved price and original URL, and the organizer reused the same session and retained classification after reload. The 30 automated unit tests and 24 static checks passed. This test drove the capture handoff and used a mocked backend.

### Shared homepage banner renderer — 2026-12-18
- IMPLEMENTED: Banner Studio and the live carousel now mount one logical 1600 × 582 renderer with shared Bodoni Moda typography, artwork crop, placement, contrast and CTA settings. The existing homepage header and static fallback markup remain byte-identical. Saved legacy settings are decoded without a production data migration.
- Banner Studio verifies the exact saved row and editable fields before showing success. A failed live fetch displays a status message, and removing the last active banner clears the carousel on refresh. Carousel controls remain under the artwork.
- TESTED locally: Chromium compared exact pixels of both application pages for 16 fixtures at 1440px and 390px, including empty copy, long copy, nine sectors, custom shadows and colors, legacy backgrounds and overlay extremes. Mocked save/read-back, upload, stale and failed response cases passed. The pinned Chromium checks run in GitHub Actions.
- Real database acceptance: A rolled-back authenticated transaction created, edited, and read back a disposable banner; the anonymous role then saw the edited active record. No production fixture was committed. Three existing active banners and their artwork remain in Supabase.
- RELEASED on 2026-12-18. Both GitHub checks passed for e1750487230a6de511005f00e23baaeee7bd94ef after the browser workflow was moved to the Playwright-supported Ubuntu 24.04 runner. Preview dpl_4jkUJUnmszVcQFUWGtDjEgopMNtF and production dpl_DDJmHorKWRRr2CPfVFGdSdhtRaro verified. Production commit bf5c660b4947d895c3f9a5e1f7d8de2af04217ef. Live browser showed three saved canvases, selected slide two, verified artwork and below-artwork controls, and opened Banner Studio's admin sign-in. Authenticated studio interaction and upload were tested in isolation. Real database verification found 3 active banners, zero transient test banners, 8 public products and zero anonymously visible drafts.

### Editorial launch — 2026-12-19
- Added the supplied Unbox title clip as a silent website cut. It is an opener rather than a product review. No Meta product or sponsorship claims were added.
- Added a Beauty Life written feature, a spoiler-free Meet Delores introduction grounded in the screenplay, a Mini-Series preview, and a Rose Journal outfit edit linking two existing Aerie product pages. No screenplay or production data is published by the change. Faith awaits an Amanda-authored reflection.
- RELEASED on 2026-12-19 via PR #12 at 2a41bfd6b2adc9109c8afcab20c92d3fba8f50d7. Production deployment dpl_8ZGSWFTgppp8ic3WKjdEE3EHLyAJ serves all five editorial pages. Local Chromium verified layout at 390 and 1440 CSS pixels and the Unbox video metadata. Live Chromium loaded the 5.9-second video without a media error. GitHub site-map checks and all 30 existing automated tests passed.

### Content page banners — 2026-12-19
- Created responsive page banners for Unbox, Beauty Life, Meet Delores, Mini-Series, The Rose Journal and Faith. Kept page titles as accessible HTML and reused approved card artwork for four pages. Added custom microphone and open-Bible imagery for Mini-Series and Faith.
- Shared presentation is contained in `rose-page-banners.css`. Homepage and Banner Studio are outside this release.
- RELEASED on 2026-12-19 via PR #13 at f62bc7151d4d7a0a706b7c1d34a31a370721bca8, deployment dpl_7EAh8w7sXT9a1HP1tcZZJFkZZ5LL. Site-map CI and all 30 existing unit tests passed. Local Chromium checked all six banner layouts at 320, 390, 768 and 1440 CSS pixels; live Chrome verified the deployed headings and artwork. The new WebP returned HTTP 200 in preview.

### Executive Agent foundation — 2026-12-19
- IMPLEMENTED: separate administrator-only Executive Command Center and persistent database registry, campaign queue, six specialist task types, event log, pause/resume, idempotent product assignment, revision invalidation, and bounded scheduled worker. Registered specialists have bounded capabilities; creative/copy produce actual deterministic drafts. External image, affiliate, review and publishing tasks remain explicitly blocked where integrations/evidence are missing.
- DB TESTED PASS twice inside rolled-back SQL transactions: new disposable offer automatically enqueued, two draft tasks completed, six specialists created, duplicate enqueue returned same ID, bogus affiliate and prerequisite-free quality evidence rejected, no publication, product edits invalidated stale evidence, pause worked, anonymous and non-admin access denied. Second test includes source revision checks. All original 15 catalog offers retained; zero QA fixtures survived.
- DB DEPLOYED: applied amanda_rose_executive_agent_foundation to ufymqixqdtoaoljfnrca. Cron rose-executive-worker registered active every 5 minutes. A real Akaira Blazer Dress campaign (existing canonical product; not modified) was queued and manually ticked. Readback: one campaign, seven active agents including executive, two completed draft-production tasks, four blocked external tasks; all 15 offers remained unchanged in count. Security advisor returned only existing leaked-password protection warning.
- Local JavaScript syntax check PASS. Local browser launch blocked by missing Chromium executable; no local visual or UI interaction PASS claimed. Added pinned Playwright CI check for mock admin login, product assignment, task state, registry, pause/resume, logout and responsive overflow. Preview, CI and live browser evidence pending.
- Hourly ChatGPT executive oversight task created and active; no scheduled execution claimed yet. It is distinct from the database worker and should verify results before recording external outputs.
- Scope: no real AI photo generation, ShopMy link creation, public publishing, commission reporting, external credential connection or paid-service activation. These are the next executive assignments, not simulated successes.

#### Executive production release evidence — 2026-12-19
- GitHub PR #15 merged at f4d0e756c3ef89846e74c27a93d7fcc9559cd0e9; its tree 2ae2f0eda2aa40f1d9fa69f3d4a33145d3a0e107 exactly matches tested preview commit ebdedee1576a46b6c8b389cdda5fe855411387f8. Site map quality checks (50540854233) and Executive quality checks (50540854301) both completed SUCCESS. CI executed mock-API Chromium acceptance at 390px and 1440px.
- Separate live DB rolled-back test passed authenticated admin reads, idempotent enqueue, worker RPC using real membership. New tables remain protected; no offer edits were made. Cron job last run at 2026-12-19 16:20 Eastern succeeded and settings last_tick matched.
- Preview dpl_4S4oenxhnkpfxh2LAZP4FUJxm3DF READY, HTTP 200, desktop sign-in layout visually observed. Production dpl_5pfRxDv4M6M9pJMqgzH6TwpWsyyx READY and canonical alias verified. HTTP 200 verified for executive.html, rose-executive.js, rose-executive.css, offer-editor.html (contains command-center link) and index.html. Live browser observed production executive sign-in screen. Signed-in live browser interaction has NOT BEEN TESTED; role-level SQL and mock browser interaction passed.
- DEPLOYED: foundation, persistent worker, command center. VISUALLY VERIFIED: preview sign-in route only; signed-in mock CI verifies responsive overflow and interaction, not live authentication. Remaining external output and publishing work is expressly not complete. No additional paid generation or subscription enabled.

### Executive execution and private creative production — 2026-12-20
- Reconfigured the active hourly executive oversight task to execute and verify concrete priority work, not only monitor. Database worker remains active every 5 minutes.
- Implemented private authorized likeness/pose assets, revision-bound output import, private preview/download, production brief packet and administrator-attested ShopMy evidence; no public publishing or image generation is represented as complete.
- Applied amanda_rose_executive_private_assets to the existing website database. Rolled-back SQL acceptance PASS for genuine admin membership, private Storage metadata visibility, unregistered-file rejection, retry idempotency, explicit image review, ShopMy link validation, attribution evidence, stale revision rejection, anonymous and non-admin denial. This test uses synthetic Storage metadata, not actual Storage bytes. Post-test readback: 15 original offers, one campaign, zero asset rows or private objects, private bucket confirmed. No existing catalog rows modified.
- Local JS syntax checks PASS. Local Chromium launch failed because the executable was missing behind the wrapper. Added desktop/mobile binary-upload, image-preview and evidence-attachment tests to pinned GitHub Actions; CI must pass before release.
- Remaining: actual authorized reference intake, real AI generation, real ShopMy account linkage, combined quality validation, website and social publishing adapters. No fabricated provider evidence or new paid subscriptions.

### Native Chrome importer acceptance — 2026-12-20
- Released 1.0.0 and candidate 1.1.0 passed native Chromium toolbar action, on-demand activeTab capture, URL/variant and price preservation, protected Shop Manager handoff, and signed-in draft save against a disposable isolated API. Candidate 1.1.0 also restored the pending capture after reload. The isolated action uses a test-only keyboard shortcut for the real Chrome toolbar action.
- A second run used the released extension on the live Fashion Nova Akaira Blazer Dress and confirmed its capture reached the live Amanda Rose Shop Manager, which required sign-in before applying it. The live run was read-only. Authenticated save used the isolated fixture. No production offer records were written.
- GitHub Actions run 50643943544, QA commit 04cb14c6aafce5b5407138ebbe848b0a30d43729. Version 1.1.0 remains a candidate on draft PR #14.

#### Executive creative production release evidence — 2026-12-20
- RELEASED: PR #16 merged at 64ed1cd6cbd00bc908c2cb6c27f8984724061474, tree e4bd0bdb864a92897942324ef97b58995c61e37e exactly matches preview commit 103cefa383d62bad79ec79addf71dfd9d7998016. CI site-map run 50643920706 and executive run 50643920722 SUCCESS; logs confirm both previous executive and creative intake tests at 390 and 1440 pixels. Preview dpl_BhbcbcYkgJ69oWXRteUmpG8jiRUg and production dpl_AS8h4MiaLs5trNfUqPJnHsSXCEQo READY. Canonical site returned HTTP 200 for executive.html, executive-creative.html and rose-executive-creative.js with expected new content. Live authenticated binary upload is not tested; synthetic DB role and mocked browser tests are distinct. ShopMy live site required sign-in, and official API documentation describes partner developer access rather than creator API keys. Updated automation checkpoint; next scheduled execution 11:17 ET.

### iPhone Safari Share Sheet capture — 2026-12-20
- IMPLEMENTED: New administrator-only mobile capture form and setup instructions; existing desktop public-metadata extractor packaged into a Safari Shortcuts script that returns a fragment to the fixed Amanda Rose host. URL-only Share Sheet option and pasted URL fallback reuse the allowlisted preview service. Original URL and price/currency snapshot remain intact; same-origin session, explicit review, no credentials in the shortcut, no public posting.
- IMPLEMENTED: private draft creation and immediate campaign queue assignment in one admin-only transaction, canonical duplicate reuse without overwriting existing records, read-back verification of both records, retry recovery, pending capture preservation across reload/sign-in, and mobile-first layout. Existing desktop importer and public shopping/banners unaffected except admin setup links.
- DB DEPLOYED: amanda_rose_executive_mobile_capture on ufymqixqdtoaoljfnrca. Rolled-back actual admin role test PASS: exact variant/affiliate URL, single new draft, six delegated tasks, repeat capture reuse, existing values preserved, invalid URL/credential/price rejection, anonymous and non-admin denial. Post-test verification returned zero EXEC MOBILE QA fixture offers. No pre-existing catalog records were changed by the test.
- Local JS syntax and 16 Safari extractor/fragment and original desktop importer unit tests PASS. Native iOS Shortcut installation/run NOT TESTED; the user must create the Shortcut on their iPhone using the page's copyable setup script. Added pinned mock-API mobile/desktop browser tests; release gated on CI and preview.
- Remaining external generation, affiliate attribution and publishing dependencies are unchanged. Capture creates a private draft, not a live promotion.

#### iPhone capture production release evidence — 2026-12-20
- RELEASED: PR #17 merged at ce309fc72406e816d989849aceca84d3312c9482. Merged tree b6365ddbf5558809bbc636b3a0789dd4e4a60a2d exactly matches tested preview commit 8c9fda6196f5e5b003a9e5d685ef126fad560f47. CI site-map run 50646078639 and executive run 50646078662 both SUCCESS; logs show capture restore/login, URL/variant preservation, private save+queue, failed read-back and safe retry, URL fallback, discard, and no overflow PASS at 390px and 1440px. Existing executive and creative tests also passed. Preview dpl_76u7Q494M4cB5ZT6639DLDF3mshN and production dpl_6Vvd51tvtQGEs6Vq4ov74NjA3Rnw READY. Canonical URLs returned HTTP 200 for setup, capture code, script and Shop Manager link. Live Chrome observed production setup and successful script-copy status. Native iOS installation and authenticated device save remain NOT TESTED; user-side one-time Shortcut setup is required. Executive hourly automation updated with mobile implementation checkpoint and remaining priorities.


### Private executive operations ledger — 2026-12-20
- IMPLEMENTED and DB DEPLOYED: additive private operations schema for registered workstreams, idempotent command intake, ordered dependency-aware assignments, audit/report, explicit reprioritization, blocked/requeue and partial milestone checkpoint. Versioned SQL, rollback acceptance SQL and contributor runbook are in this branch. Existing campaign tables, product records, authentication and public frontend remain unchanged. Operational records are private and not committed here.
- TESTED: rollback bootstrap acceptance passed command retry/collision, invalid dependency, existing pause control, exclusive claim, stale token, evidence requirement, blocked/requeue, dependency release, audit/report and denial of public/client role grants. Checkpoint rollback test passed evidence and token gates, queue release, token rotation and grant denial. No synthetic QA rows persisted. A separate live read-only canary was submitted, two simultaneous claims returned exactly one assignment, independent readback confirmed private grants and unchanged campaign counts, and the persisted report returned done with verified evidence. No production product edits or external publications performed by these tests.
- Security advisor: private tables deliberately have RLS with no client-role policies; previously existing leaked-password-protection warning remains. No new privileged client credential or browser access introduced.
- The existing hourly Executive Agent was configured to claim, execute, checkpoint/finish and report via the ledger; schedule preserved. First autonomous post-update run not yet verified. Prior conversations cannot be directly messaged or activated through the available connectors. Locks govern protocol participants; they cannot prevent unrelated clients bypassing the ledger. Source and release status must be verified before changes.
- GitHub branch review/CI pending at entry time. Backend-only; no website visual or Vercel production deployment required for coordination routines. No image generation, ShopMy link creation, social publication or physical iPhone test claimed.

### Specialist-scoped executive routing — 2026-12-20
- IMPLEMENTED and DB DEPLOYED: department-specific claim reuses one atomic claim implementation and global exclusion lock; executive global priority, dependencies and pause behavior preserved. No changes to campaign, catalog, authentication or public frontend.
- TESTED: separate global and specialist claim requests denied during current assignment; rollback acceptance passed invalid scope, local priority against global priority, dependency release, global lock, pause, and no execute access for client roles. Independent read-back confirmed no fixture workstreams or commands remained and the existing assignment and pause state were preserved. An initial test construction failed due to a SQL quoting issue; corrected test passed.
- Scope is a trusted-management routing selector, not remote chat access or parallel write permission. No claim of actual cross-chat messaging. Existing hourly executive's first unattended run had no implementation claim; strengthen the execution protocol. GitHub review/CI pending at entry time.


### Product Importer v1.1 reliability — 2026-12-19
- DEVELOPMENT: reproduced incorrect first-offer pricing on ordinary Product arrays, wrong selected-variant pricing, dropped usable image arrays, and unrelated single-product recommendation overriding the current page. Capture now requires exact common prices or explicitly matching variant URLs, leaves uncertain prices blank, skips unsafe image candidates, and flags unmatched structured data. Original retailer URL, including affiliate/variant query, is preserved.
- DEVELOPMENT: Shop Manager retains a normalized pending capture in same-tab session storage for up to two hours before successful apply/discard, clears the URL fragment, shows extraction warnings, re-enables retry after failed apply, and requires the existing verified admin session. No auto-save/publish, data/policy changes, or extra extension permissions.
- TESTED locally: 45 Node tests pass, including the six added extractor cases, seven handoff/retry/expiry tests, ZIP/source byte parity, and mocked popup click/active-tab/transfer behavior. All 27 root/extension/inline JS syntax checks passed. Packaged extension version 1.1.0 and installer upgrade directions updated.
- Native Chrome toolbar popup/installation and actual retailer regression testing NOT TESTED in this session; local browser executable unavailable. Browser/production release not claimed. Existing catalog records, site banners, auth, and homepage preserved. Preview/CI verification pending.

- PREVIEW/CI PASS: GitHub Site map quality checks run 50530461044 completed SUCCESS for application commit 62423f5d6c459ec3e3a98e8855865fa2c8423bf9 (draft PR #14). Vercel preview dpl_5VuVpfzFJzHQkk5edM9gk3ncp14c READY on the exact application commit; installer HTTP 200 and v1.1.0 download instructions visible in live Chrome. In the same live preview tab, a disposable URL-fragment fixture showed the capture and warning, rejected unauthenticated apply, removed the fragment, survived browser reload under Resume captured product, and disappeared after Discard capture and another reload. No database record was created or modified. Authenticated live save/read-back, native toolbar popup installation and real vendor regression remain untested. Production unchanged; release held for remaining acceptance. This evidence commit is documentation only.

### Product Importer v1.2 capture queue and Executive Agent handoff — 2026-12-20
- IMPLEMENTED on existing importer development branch, integrating the current production Executive Agent foundation without modifying its code or data. Extension-only local queue holds up to 100 captures, keeps original variant/affiliate URLs, detects duplicate retailer paths, supports explicit selection and removal, and transfers up to 10 in a bounded fragment. No extra extension permissions or background browsing. Existing single capture remains available.
- Shop Manager batch review persists validated capture state in the same tab for two hours. Administrator sign-in, explicit department and Save selected as drafts are required. Sequential database duplicate lookup skips existing canonical records without edits; new unfeatured private drafts are verified against read-back. Partial errors are retained for retry; existing unsaved single-product form values are untouched. No auto-publication or affiliate-link creation. The existing Executive Agent scheduled worker automatically discovers new saved catalog products.
- TESTED locally: all 52 Node tests and 31 root/extension/inline JS syntax checks pass, including 100-item bound, 10-item transfer, malformed input rejection, queue persistence, original tracking URL, duplicate/no-update, draft-only payload, saved-row verification, retry-after-unknown-response, and ZIP/source parity. Pinned Chromium mock-API browser tests authored for 320/412/1440 widths; pending remote CI. Native Chrome toolbar and authenticated production writes NOT TESTED. No database migration or production data change performed. Same-tab sequential duplicate checking is not an atomic cross-client uniqueness constraint; concurrent writers to the same retailer path remain a pre-existing risk.

- CI PASS on application commit 0f44e1a9848a0021318803d6582c5823d9a6924f: GitHub Site map quality checks run 50643978801 and Product importer browser checks run 50643978872 both SUCCESS. Mock-API Chromium acceptance exercised authentication gate, selection, duplicate skip, partial failure/retry, verified draft save, unchanged single-product form and responsive overflow at 320/412/1440 pixels.
- PREVIEW READY: Vercel dpl_F4yLMF8TdzjnY1R5Z44CbbYfLE4h on the exact application commit. Installer, Shop Manager and batch script HTTP 200; v1.2.0 installer and existing Executive link verified. Live preview browser observed two synthetic capture rows, bulk Fashion assignment, unauthenticated save blocked, clean URL, same-tab reload recovery and close/removal. Preview installer: https://amanda-rose-website-210t9jx54-stacstoncarter-5554.vercel.app/product-import.html .
- LIVE DATABASE integration PASS in a rolled-back transaction using approved-admin role and two disposable QA drafts: exact variant/affiliate URL and price read-back, retailer path duplicate lookup, existing Executive worker automatically enqueued both, four creative/copy drafts completed, eight external-integration tasks blocked and anonymous draft visibility denied. Independent post-rollback query confirmed 15 original offers, one existing campaign, zero surviving QA offers or campaigns. This tests database authorization, not a signed-in browser or native Chrome extension.
- RELEASE HELD in draft PR #14: native desktop Chrome install/toolbar and real retailer capture have not been verified; signed-in live browser save/read-back has not been verified. Production remains unchanged. Preview package intentionally uses production Shop Manager URL and should not be installed for batch transfer until matching receiver is released. External AI image generation, ShopMy commissions and social publishing remain gated by the separate Executive Agent integrations. No production deployment or actual external publication claimed.


### Importer v1.2 native acceptance and mobile compatibility — 2026-12-20
- Integrated the current production Executive creative intake and iPhone capture work into the existing draft PR #14 without reverting their code, links, database migrations or evidence. Both installer routes are accessible from Shop Manager; desktop packages continue to target production Shop Manager.
- Regenerated the Safari Shortcuts extractor from the improved desktop extractor (shared source); four Safari tests and 52 desktop/catalog tests PASS locally. The new native test exercises the actual downloadable ZIP in a real headed Chromium browser using a test-only keyboard binding to the actual toolbar action, with no permission or production executable changes. It checks native single capture, two product captures, popup reopen, duplicate protection, batch transfer, sign-in boundary, isolated verified saves, repeat duplicate skip and local-only removal. A separate read-only real retailer capture is best effort; no live catalog writes.
- Local native Chromium runtime is unavailable; remote CI and preview retest pending. The earlier live database rolled-back test remains valid; real signed-in production browser and iPhone device installation still not tested. No production release claimed.

- Integrated current main coordination documentation and private management migration files while retaining all candidate importer changes; final native CI remains required before release.

### Executive importer integration QA — 2026-12-20
- Merged current main's coordination-only changes into the importer candidate without changing application/package files; main and candidate implementation histories preserved. Candidate commit f1c45ce4931073caa0664717d4a01e2f54795308 passed site-map, executive and mock browser checks. Native single capture and isolated save passed, but native batch test failed waiting for the batch review heading (run 50703469077).
- Failure logs showed the new-tab destination loaded the sign-in page with no candidate fixture resource trace; likely first-navigation interception race. Updated native test harness to independently verify the exact real extension-generated batch fragment (including both original URLs) and explicitly reload that same native URL through the checked-out fixture if interception was missed. Refuse authentication/save unless fixture interception is observed; do not mask missing payload or candidate rendering failures. Native test and release remain pending until rerun. No app, package, production record, or permission change in this QA fix.

- Rerun 50703811000 passed native single capture but failed batch at second vendor popup reopen: expected one persisted item, observed static initial count zero. Native popup harness now waits for actual capture and queue handlers to be registered after synchronous queue restoration, rather than the static HTML element alone. The exact persisted-count assertions remain unchanged. All release gates still required.


### Creative Admin access candidate
- Private workspace now has an email magic-link sign-in with a same-browser PKCE verifier and a password fallback. Requests prohibit automatic account creation; sessions are verified against `shop_admins` before saving and on reuse. Shared session refresh is serialized where browser locks are supported.
- Local synthetic test: `node tests/creative-admin-auth.test.cjs` passed. No real link was sent, and the existing Supabase email sender and redirect allowlist have not been exercised. Before rollout, verify the exact production `/executive-creative.html` callback in Supabase Auth configuration and complete an authorized email round trip; do not open private content to anonymous users. No production data or publication gate changes.

### Creative Agent integration — 2026-12-22
- IMPLEMENTED (branch claude/creative-agent-integration, stacked on PR #21). Sessions: a network failure, 429 or 5xx now locks the page but keeps the stored session; only a definitive rejection or missing `shop_admins` membership clears it. A rotated refresh token is stored before the admin check. A resent link reuses the live PKCE verifier, and a refused resend or stray callback no longer destroys a pending link. Link errors in the URL fragment are reported and removed. Shop Manager and Content Studio renew through the shared session instead of racing other tabs.
- IMPLEMENTED, intake: retries reuse one storage path; an unconfirmed save can be resumed with the same image without storing it twice while the page stays open; a rejected registration removes its unregistered object; errors name the file and entries are kept. Review: attached, awaiting-review and stale artwork are labelled, and a lost reply is checked against the saved task. Handoff: all six campaign steps, their blocker and the next action are listed. Nothing on this page publishes.
- TESTED, synthetic data and mocked API only: `tests/creative-admin-auth.test.cjs` (15 new checks; 10 fail against the PR #21 session code, all pass now); `tests/executive-creative-browser.cjs` at 390 and 1440 px, including the password section, email-link callback, non-admin rejection, outage, interrupted uploads and stale revisions, plus both editors. The earlier CI failure was the test filling a password form that is now collapsed; the test opens it as a user would.
- NOT TESTED: a real sign-in email, the Supabase redirect allowlist, live database or storage, physical devices and Safari. There is no database action to reject or delete a registered draft; unwanted artwork can only be left unattached.
- DEPLOYED: no. VISUALLY VERIFIED: local Chromium screenshots with synthetic data only. The private operations ledger was unreachable from this session, so no assignment was claimed.

#### Creative Agent integration, QA round 1 fixes — 2026-12-22
- Independent QA failed commit 47e0be1 on five defects (no path that revealed data without a verified administrator was found). This entry covers the fixes on the same branch.
- IMPLEMENTED, sessions: auth requests time out after 12 seconds; only the token refresh runs under the cross-tab lock and waiting for it stops after 8 seconds, both treated as temporary failures that keep the page locked. A failed refresh race no longer loses a valid session in browsers without locks.
- IMPLEMENTED, privacy: signing out, expiry or loss of access in any tab removes private data from Creative Production, Shop Manager and Content Studio. Creative Production rechecks on return from the background and before each download. Sign out works during a stalled request and late replies are ignored. Typed entries survive an outage or expiry in the open page, for the same administrator, and are cleared by a sign-out or a different administrator.
- IMPLEMENTED, intake: results appear beside the button used with one announcement; file contents must match the declared type; interrupted, refused and replaced uploads leave no duplicate or orphan while the page stays signed in; a lost registration reply is checked before reporting failure; notes typed for another campaign are kept.
- TESTED, synthetic data and mocked API only: new `tests/executive-session-browser.cjs`, 36 checks, all pass; 34 of them fail against 47e0be1. QA's intake script rerun by the developer: 36/36, previously 29/36. All 58 Node tests, `scripts/check-site.py` and the executive, creative, mobile-capture and importer batch browser suites pass. These browser suites now use a non-existent API host and fail on any unmocked request.
- KNOWN LIMITS: signing out during an upload can leave one unregistered private file in storage. If the connection is down when an administrator returns to a tab, content already on screen stays until the next action or a successful recheck. Pages that still mishandle outages are listed in the QA round 2 entry.
- NOT TESTED: independent QA of these fixes, real back/forward cache restores (simulated by event), real sign-in email, live Supabase, Safari and physical devices. DEPLOYED: no. VISUALLY VERIFIED: local Chromium screenshots with synthetic data only.

#### Creative Agent integration, QA round 2 fixes — 2026-12-22
- Independent QA of 0e4bf25 closed the round 1 defects and found one major and three smaller ones. This entry covers those fixes only, on the same branch.
- IMPLEMENTED, sessions: expiry is measured on the device's own clock from the token's lifetime, so a wrong clock no longer locks administrators out or makes tabs renew in turn. A token refused by the server is renewed once; if the replacement is refused too, the session ends. A token renewed in the last five seconds is always used before another renewal.
- IMPLEMENTED, stale actions: an action submitted before a sign-out does not continue after signing back in. This covers every action in Creative Production, Shop Manager (including the capture batch) and Content Studio. A late product import no longer fills the Shop Manager form after a sign-out or for another administrator.
- IMPLEMENTED, vanished campaigns: entries typed for a campaign that is no longer available are kept and announced, return with it if it reappears, and are cleared with a message when another campaign is chosen.
- TESTED, synthetic data and mocked API only: 35 new checks in `tests/executive-session-browser.cjs` (71 in total, all pass) covering clocks from two hours slow to two hours fast, clock changes mid-session, short-lived tokens, sessions stored by the previous version and two tabs. All 58 Node tests, `scripts/check-site.py` and the other four browser suites pass.
- FOLLOW-UPS, not fixed: Executive, Banner Studio, Publishing Calendar, Analytics and feature artwork show no message during an outage. Banner Studio, Catalog, Calendar and Analytics keep private data visible after a sign-out in another tab (same on main); Executive did too until the integration entry at the end of this file. A private file orphaned by a sign-out during an upload is not cleaned up.
- INDEPENDENT QA of 3598f06: pass with minors; fit to be a release candidate pending live checks. The one minor fixed afterwards: Creative Production, Shop Manager and Content Studio now hide the workspace and clear typed entries at once when a tab learns late, for example after sleeping, that it was signed out and the session replaced. The 390 px outage message reported earlier is not a defect; it is fully readable (0.09 px rounding).
- TESTED for that fix, by the developer with synthetic data and mocked API only: 20 further checks (91 in total, all pass), including that entries survive a renewal and an expiry for the same administrator. Node, site and other browser suites rerun and pass.
- TEST HARNESS: `tests/native-importer-browser.mjs` failed in CI when an extension-opened tab started loading before Playwright's route applied and reached the live page read-only. The fixture now intercepts at browser level, which covers a tab's first request, and fixture runs also carry a DNS rule against the live hosts. CORRECTION: behind a proxy that rule alone blocks nothing, because the proxy resolves names; fixture runs now also pass `--no-proxy-server`. Interception is the actual safeguard. Local evidence: 17 of 17 batch runs passed (5 under CPU load), as did two runs that forced a missed Playwright route; with the fixture disabled the test refuses to sign in or save. App and extension package unchanged.
- NOT TESTED: independent QA of the late sign-out fix, GitHub CI, real sign-in email, live Supabase, Safari and physical devices. DEPLOYED: no. VISUALLY VERIFIED: no new visual review.

### Publication evidence gate — candidate milestone
- Added private evidence-binding SQL candidate on a dedicated branch. It joins current catalog revision, registered private artwork and likeness objects, and structured affiliate attestation; includes object versions and provenance in the binding. Existing generic output is insufficient for this helper.
- TESTED: candidate compiled and executed in a rolled-back database transaction; no eligible bindings returned for current campaigns. Positive and mutation fixtures, explicit combined review, legacy RPC and worker integration, CI and release remain pending. Attestation is not independent provider verification. No production migration or publication performed.

### Campaign publication gate — 2026-12-22
- IMPLEMENTED on branch claude/campaign-publication-gate. MIGRATION NOT APPLIED to production and frontend NOT DEPLOYED. No production database, records or storage were contacted. The private operations ledger was not reachable from this session, so no assignment was claimed there.
- DEFECT REPRODUCED on a local database: an arbitrary HTTPS image URL plus free-text quality evidence moved a campaign to `ready` with no registered artwork, likeness or review.
- `database/executive_publication_gate.sql` consolidates the two earlier unapplied candidate files (binding and review, removed here; history retains them). Quality can only be completed by `rose_exec_review_campaign`, called by a signed-in administrator with the fingerprint of the evidence they were shown and four explicit checks. The approval covers product details and revision, creative brief, caption, ShopMy evidence, artwork and likeness. Later changes invalidate it. Triggers also refuse direct table writes that would set `ready`, complete quality without that approval, or complete distribution.
- Two weaknesses in the earlier candidate were corrected: its binding text varied with the session time zone, and product edits that left `updated_at` unchanged were not detected.
- BEHAVIOR CHANGE: `rose_exec_record_output` now refuses `image` and `quality`; `affiliate` uses the existing attested path and needs 20 characters of evidence. Trusted automation without a signed-in administrator cannot approve. `tests/executive-agent.sql` expectations changed accordingly.
- `executive.html` shows live readiness and a review form. The exact private artwork must load before approval is enabled. A missing or failing gate is displayed as unverified, never ready.
- TESTED locally on PostgreSQL 16 with a Supabase STUB (`bash tests/db/run.sh`), including rollback and reapply, and in Chromium with a mocked API at 390 and 1440 pixels. The new `Executive database checks` workflow targets PostgreSQL 17 and has not run yet.
- NOT TESTED: hosted Supabase (roles, Storage, PostgREST, pg_cron), live sign-in, concurrent reviewers, physical devices. VISUALLY VERIFIED: NOT CLAIMED.
- NOT IMPLEMENTED: website publication. The status function returns a preview only. The owner must decide whether reviewed artwork may be copied to public hosting, and whether the shop button uses the ShopMy link or keeps the retailer link with ShopMy shown separately. Social posting remains blocked.
- Release order: apply the migration (after agent, assets and mobile capture SQL), run `tests/executive-publication-gate.sql` (it rolls back), then deploy the frontend. `database/executive_publication_gate_rollback.sql` restores the previous functions and reopens the defect; pause the worker first.

#### Gate corrections after independent QA — 2026-12-22
- QA passed the first version with nine minor findings. All were reproduced as failing tests against that version and pass after correction. The migration is still NOT APPLIED to production and the frontend is NOT DEPLOYED.
- M1: temporary types planted by any signed-in account could run code as the function owner. Gate functions now search `pg_catalog, pg_temp`, and definer code no longer calls the older helpers.
- M2: every product column a shopper can see is part of the approval (exceptions: homepage placement, and spacing and line breaks inside text). Expired, ended, unknown-status, or withdrawn (public when reviewed) products are not ready. Publishing a reviewed draft keeps its approval, even if saving changes `updated_at`.
- M3/M5: every task write locks its campaign, closing the gap where a concurrent edit left a stale `ready` label. Review and attachment lock campaign then task. LIMIT: a direct table edit of a task row that a review or attachment is also changing can still be aborted by PostgreSQL as a deadlock; one side fails cleanly.
- M4: live readiness also needs the quality task completed by that review, no administrator hold, and a reviewer who is still an administrator. The worker never releases a hold; an administrator must.
- M6: client roles have no privileges on the review sequence. M7: whitespace, including invisible Unicode spacing, is not evidence. M8: a damaged timestamp affects only its own campaign and the worker repairs it. M9: non-administrators get one identical refusal.
- CONSUMERS MUST USE `rose_exec_publication_status`. The stored `status` label can lag product, storage, expiry or administrator changes until the next worker run, and stays stale while the worker is paused.
- Accepted behavior: restoring byte-identical evidence can make the same approval valid again until the worker clears it. A product reviewed as a draft, published, then returned to draft remains approved. After an approved product is published with a new `updated_at`, replacing artwork requires reassigning the product, which resets its evidence.
- SUPERSEDED below: the accepted behavior about reassigning a published product, and the worker-role pre-release check.

#### Gate corrections after QA retest — 2026-12-22
- Still NOT APPLIED to production and NOT DEPLOYED. Each item failed as a test on the previous version (970971b) and passes now.
- N1: publishing through the real Shop Manager form rewrites missing text as '', trims it and adds empty price fields, which dropped approval. Product content is now compared after removing those differences. CORRECTION: the ignored differences include line breaks and repeated spaces, which a shopper may be able to see. Homepage placement is not reviewed content; the price-check date is covered below. `tests/editor-publish-payload.cjs` drives the real form for mobile, batch, manual, legacy and undated-price products; the database test replays those exact payloads, with and without an `updated_at` change. An undated price now needs a new review, see below.
- The migration also redefines `rose_exec_enqueue` and `rose_exec_current_campaign` so that saving without a content change no longer wipes evidence or blocks attaching it. The same private image can be attached again without another upload while the product content is unchanged. A changed product now produces an error naming "Assign to executive".
- N2: status and queue return `releasable` and `release_blockers`. ANY PUBLISHER MUST USE `releasable`, not `ready` or the stored label. The command center shows them separately.
- N3: the worker and status functions accept the same callers as the existing executive functions, including a service_role login and a trusted definer wrapper. Reviews still require a signed-in administrator.
- N4: each worker run rechecks at most 50 ready labels, least recently checked first, using a new `gate_checked_at` column on campaigns. Live status is unaffected.
- N6: invisible characters do not count as evidence, and at least ten letters or digits are required.
- FOLLOW-UP, NOT DONE: after any real content change, artwork must be uploaded again even if the image is identical.
- PRE-RELEASE CHECKS, NOT VERIFIED:
  1. Before applying, `select jobname,username,command,active from cron.job where command ilike '%rose_exec_tick%';`. After applying, confirm `last_tick` advances on a scheduled run that processes at least one campaign and `cron.job_run_details` shows success.
  2. List the live columns and triggers of `shopping_offers` (queries are in the migration header) and confirm none changes by itself. Approval covers every column not explicitly excluded, so adding a non-empty column, or having a self-changing one, drops approvals.
  3. Find out whether anything on production updates `shopping_offers.updated_at` (query in the migration header). Shop Manager does not send it, and the gate does not rely on it.
  4. After a scheduled run, `select * from public.rose_exec_worker_failures;` should be empty. `last_tick` still advances when individual products fail.
- NEVER wrap `rose_exec_review_campaign` in a SECURITY DEFINER function: another person's action could then count as the signed-in administrator's review.

#### Gate corrections after third QA pass — 2026-12-22
- Still NOT APPLIED to production and NOT DEPLOYED. Each defect below failed as a test on the previous version (9b6a97a) and passes now.
- R1: an administrator or service_role could complete the quality task with `{"review_id":"none"}` and no review. This never made a campaign ready. The check now refuses anything except the valid review's ID, and applying the migration clears stored quality results that no valid review supports.
- R2: artwork made for a product's previous content could still be attached after an edit that left `updated_at` unchanged. Every refresh now gives the campaign a new revision, later than any artwork registered for it. Saves without a content change still keep evidence. Restoring an archived campaign also needs new artwork.
- PRICE DATE: shoppers see a recorded price only when it has a valid check date. Adding or removing the date now needs a new review; changing it to another valid date does not. Publishing an older product whose price had no date therefore needs a new review, because the form adds one.
- Only the homepage placement column is exempt from review; a `featured` value inside catalog data is reviewed.
- R3: errors while processing one product no longer stop the worker (INCOMPLETE in this version: a product whose catalog data could not be compared still did; see the next section). Failures are kept in `rose_exec_worker_failures`, logged when they start or their error changes, returned as `failed`, and retried after healthy products. A ready label that cannot be rechecked is withdrawn. Permission errors still stop the run because they affect every product.
- TESTED locally on PostgreSQL 16 with the Supabase STUB, including an install owned by a non-superuser, and in Chromium with a mocked API. NOT TESTED: hosted Supabase, live sign-in, physical devices, and the CI workflow on this commit.

#### Gate corrections after fourth QA pass — 2026-12-22
- INDEPENDENT QA of 17c2ea7: PASS WITH MINORS. Fit to be a release candidate pending hosted checks. R1 and R2 closed; R3 partly open. This follow-up commit has not been independently tested. Still NOT APPLIED to production and NOT DEPLOYED.
- F1: a product whose catalog was nested thousands of levels deep stopped every worker run, because it was compared in the query that selects products. That comparison can no longer raise. The product is recorded as failed once per step, is not refreshed on every run, and recovers when its catalog is repaired. The other selection queries in the worker only compare stored columns. The tested cases are failures while creating, refreshing, rechecking and processing a product. Permission errors, statement timeouts and database outages still stop a run.
- F2: applying the migration clears quality results and ready labels that no valid review supports. Their previous values, including people's notes, are first copied to the administrator-only activity log as `review_gate_reset`. The rollback restores functions, grants and triggers. It does NOT restore those values (they can be put back by hand from the log), evidence cleared by later product refreshes, or the worker failure list.
- The command center now shows "Assign to executive again" on a campaign whose product changed or that was closed, and says that artwork and ShopMy evidence must be added again. TESTED with a mocked API at 390 and 1440 pixels.
- FOLLOW-UPS, NOT DONE:
  1. RESOLVED on the integration branch: when the database refuses artwork, for example because the product changed first, the Creative page removes the unregistered upload. A sign-out during an upload can still leave one private, unregistered file.
  2. Any price edit requires new artwork, ShopMy evidence and review.
  3. The activity log can grow when a failing product's error text varies between runs.
  4. A product with `updated_at = infinity` is refreshed on every run.

### Private bulk image upload candidate — 2026-12-22
- IMPLEMENTED on branch claude/bulk-image-uploader, new files only: `bulk-upload.html` (noindex, not linked from any page), `rose-image-intake.js` (byte-based type detection, SHA-256, defensive ZIP reader), `rose-image-storage.js` (storage adapter), `rose-bulk-upload.js`, `database/private_image_intake.sql` and its guarded rollback. Existing admin session API is reused unchanged.
- Accepts JPEG, PNG, WebP and HEIC/HEIF up to 50 MB each, 500 per batch, plus ZIP up to 1 GB without ZIP64. Original bytes, including embedded location data, are stored unchanged. Duplicates are matched by SHA-256 in the batch and by a unique database constraint. An interrupted file restarts from its beginning; partial-file resume is not implemented.
- TESTED locally with synthetic images: 8 intake unit tests; PostgreSQL 16 role, cap, race, review and rollback tests against a small Supabase stand-in; Chromium at 390 and 1440 CSS pixels against a local HTTP stand-in, comparing stored bytes. The browser test also passed with the PR #21 session file. All 64 `*.test.cjs` tests, the banner rendering test, site checker, three executive browser tests and the importer batch browser test passed.
- NOT TESTED: real Supabase Storage or Auth, Safari, a physical iPhone or Mac, real camera HEIC files, large batches on a phone, remote CI. iPhone may convert HEIC to JPEG before the page receives it; the page explains this and shows the received format.
- DEPLOYED: no. The SQL has not been applied to any project, so the page cannot save anything until it is.
- Limits: the checksum comes from the administrator's browser. The database checks stored size and type but does not recompute the hash, so a consumer must. Rows wait at `pending` for Librarian; no Librarian code exists in this repository and that handoff is unverified. `pending` is not likeness or publication permission.
- OWNER DECISION before applying: keep originals in website storage (default cap 500 MB, refuses beyond it) or in Google Drive. No Drive connection exists in this code.

#### Bulk upload QA corrections — 2026-12-22
- Independent QA FAILED commit 5d355da on two database defects, now corrected in this candidate. The storage cap counted declared rather than stored bytes; it now counts the larger of the two, plus objects with no record, and the upload policy refuses a differing recorded size. The rollback deleted the bucket by SQL, which current Supabase Storage blocks; the empty bucket now stays and is removed through the dashboard or Storage API, and reapplying refuses a bucket that is public or has different limits.
- Also corrected: recovery of a checksum held by a wrong or abandoned reservation, resumed reservations expiring, Storage errors wrapped in HTTP 400, uploads mislabelled Duplicate after a lost reply, progress shown for failed files, missing stall timeout and cancel, noisy screen reader announcements, focus after sign-in, ZIP names without the UTF-8 flag, control-character names, skipped files counting toward 500, records whose stored file is missing, and ZIP entries hidden in extra fields. Found while testing: a double click on Retry could land on Clear list; buttons now stay in place.
- If the session cannot be confirmed, the batch pauses and keeps its list. If the session has ended, the page asks for sign-in and then continues from the same list.
- TESTED locally with synthetic images: 10 intake unit tests, PostgreSQL 16 tests with the Storage delete guard, and Chromium at 390 and 1440 CSS pixels with every non-local address blocked. Undoing each correction individually made a test fail. All 66 `*.test.cjs` tests, site checker, banner, executive and importer browser tests passed.
- NOT TESTED: unchanged from the entry above. Also unverified on a live project: whether Storage rechecks the upload policy with the final size, and whether the migration owner can read `storage.objects` past row-level security, which the cap and completion checks need.
- LIMITS: a completed original cannot be removed from this page. If its bytes do not match its checksum, reject it in review; reusing that checksum needs the project owner. `service_role` has no access to the intake tables or functions. A Librarian needs read access to the table and bucket plus its own review function; none was added because no consumer exists.
- DEPLOYED: no. SQL not applied to any project. The storage location decision above is still open.

## Bulk upload QA retest corrections — 2026-12-22

Still a candidate: not deployed, SQL not applied to any live project, no real Supabase, Safari, physical-device or camera-HEIC test, and remote CI has not run.

- **Account change (N1):** the page compares the stored session's user with the one that built the list before every request that needs a token, and when told of a change. If another administrator signed in, active work stops and the list, names and note are cleared. A file already in transfer can leave an unfinished record under the first account; it is never registered under the second.
- **Missed sign-out (N2):** the stored session is re-read on `pageshow`, `visibilitychange`, `storage` and before a cached token is used. This works with the session file on `main`.
- **Files with no record (N3):** administrators can delete them, and the page shows how many there are, their size (50 MB assumed when Storage reports none) and a delete button with confirmation. The button handles only files at checksum paths; other names need the Storage dashboard. A completed or reviewed original cannot be deleted. Another administrator's unfinished upload is protected until idle for an hour, but two devices using the *same* account are not protected from each other. `release` now answers `none` or `leftover` when there was no record.
- **Delete during completion (N4):** `complete` share-locks the Storage object row, so a single-file delete cannot remove a file between the check and the status change (batch deletes: see the next section). The function owner needs UPDATE on `storage.objects` and must bypass row-level security. Supabase's published setup scripts give `postgres` both, and the SQL test runs the functions as an equivalent non-superuser role. Confirm on the live project before applying.
- **Depends on PR #21's session file (N5):** with `main`'s `rose-admin-session.js`, a temporary sign-in service failure ends the session (the list is kept and upload resumes after signing in), and a list kept that way is not cleared by a later sign-out in another tab, because that file leaves no sign-out marker. Both work with PR #21's file. Merge PR #21 first, or accept this limit; there is no workaround here.

## Bulk upload QA third pass — 2026-12-22

Independent QA of commit `218dfdf`: **pass with minors**, fit to be a release candidate pending the live checks below. The minors are corrected in the commit that adds this section; that commit has not itself been through independent QA.

- **Batch deletes (F1, comment and docs only):** by QA's source reading, Storage's single-file delete locks the object first, but the batch-delete endpoint in tagged versions v1.11 to v1.33 may not. A hand-made batch delete at the exact moment of completion could leave a record without its file. Lookup reports that, and choosing the file again repairs it. This page only uses the single-file endpoint.
- **Deleting leftovers (F2, F3):** a file now in use or already gone is skipped and the rest are still deleted. Any other failure stops the run. The page then refreshes the count and reports how many were deleted, skipped and left, and why.
- **Focus (F4):** after an account change, keyboard focus moves to the photo picker, or to the email field if sign-in is needed.

Before release, all of these are required:

1. PR #21's session file is merged first.
2. On the live project, the migration owner can UPDATE `storage.objects` and bypasses row-level security. Also check the live Storage version (see F1).
3. One real upload, delete and rollback has been done, and the page has been checked in Safari and on an iPhone.
4. The owner has chosen where originals are stored: website storage or Google Drive.

## Christmas integration, combined QA and fixes — 2026-12-22

Branch `claude/christmas-integration`: Creative Agent access, publication gate and bulk uploader merged together. Not deployed; no SQL applied to any live project.

- **Combined QA of `64577c1`: not fit for release until D1 is fixed.** Findings:
  - **D1, major:** after one administrator signed out and another signed in from a second tab, the Executive page still showed the first one's review, and pressing Approve recorded it under the second one's name.
  - **D2:** that page kept private data and artwork on screen after a sign-out elsewhere.
  - **D3:** after a product edit, Creative Production showed the combined review as Done and preparation as recorded, although live status was not ready.
  - **D4 to D6:** the DNS claim above, two missing CI triggers, and screenshots written to the repository root.
- **D1 and D2, implemented:** the Executive page watches the session. A sign-out or account change, even one noticed late, removes campaign data, typed entries and loaded artwork at once. Every action (approve, reject, assign, assign again, register, retire or reactivate, pause, run) is refused if the verified administrator is not the one the page was drawn for, and one submitted before a sign-out never continues under a later sign-in. Sign out works during a stalled request. Sessions saved by the version on main, which leave no sign-out marker or user id, are recognised by the account in their token. A typed review survives a token renewal, an expiry or an outage for the same administrator while the page stays open and the evidence is unchanged; artwork must be loaded again before approving if the page was hidden.
- **D3, implemented:** Creative Production asks `rose_exec_publication_queue`. Review and publication count as done only when that live answer agrees; otherwise they read "Not current", or "Unverified" when the function is missing or fails.
- **Tested** with synthetic data and a mocked API at 390 and 1440 px: 70 new checks in `tests/executive-session-browser.cjs` (161 in total). Node tests, site check, all browser suites, both database suites on local PostgreSQL, and the native importer (three runs of each mode) pass. A copy of combined QA's session script, adjusted because the old review can no longer be clicked, no longer reproduces D1 or D2 against a real local database.
- **Open:** Mobile capture stays visible after an account change in another tab.
- **Not tested:** independent QA of these fixes, GitHub CI, live Supabase, real sign-in email, Safari and physical devices.

Release order, compiled by the developer from combined QA's logs and the requirements above; QA should confirm it:

1. Complete the pre-release checks for the publication gate, then apply `database/executive_publication_gate.sql`. In QA's run the current live pages kept working with it, but they have no approval form until step 2.
2. Release the merged frontend. In QA's run it also worked before the gate was applied, showing readiness as unverified, but the old database then accepted evidence for a changed product, so the database goes first.
3. Do not apply `database/private_image_intake.sql`. The original-image intake was removed from this candidate (next section).
4. Complete one real administrator sign-in, one combined review and one scheduled worker run before any campaign is announced as ready.

## Launch candidate: Supabase original intake removed — 2026-12-22

- Owner request (coordination #9 follow-up, approved in session): the original-intake path from PR #22 is removed from this candidate: bulk upload page and scripts, `database/private_image_intake*.sql`, their tests and workflow. PR #22 itself is unchanged. Do NOT apply that SQL. This supersedes the release requirements for it recorded above.
- Creative page: manual photo selection guidance, a matching line in the production brief, and notes or evidence containing an iCloud link are refused by the page. The database does not enforce this.
- REMAINING CONFLICT: the existing reference library still stores uploaded reference photos in the private `rose-executive-assets` bucket, and artwork import and the publication gate require one saved likeness reference. A no-storage flow needs a database change and an owner decision. Not done.
- Publication gate SQL and its rollback are unchanged. No merge, deploy, migration or production access.
- The account-binding fix (D1 to D6 above) was merged with this removal afterwards. At `cfbaa7f` the candidate did not contain it, so green CI on that commit does not cover D1.

## Website publication of approved campaigns — 2026-12-22

Branch `claude/campaign-website-publishing`, on top of `47d59a8`. Owner decisions used: one authorized likeness may stay in private storage, approved artwork may be public, the shop button uses the ShopMy link, and the retailer link stays on record.

- **IMPLEMENTED:** `database/executive_publication_release.sql` and its rollback, Publish to website / Take down / Public files to remove in Executive Command Center, the campaign view on the existing product page, and the file metadata check. How it works: EXECUTIVE_AGENT.md, Website publication. The gate SQL file is unchanged; the new migration replaces two of its functions, `rose_exec_guard_task` and `rose_exec_publication_status`. "Distribution" now means website only. Social posting is not built.
- **TESTED** locally with synthetic data only:
  - PostgreSQL 16 with the Supabase STUB, installed by a non-superuser owner: roles, fingerprint, checksum and overwrite protection, retries, 20 ways to lapse, takedown, replacement, leftover files, 6 two-session races, rollback, refused and successful reapply, and lookups against 10,000 products.
  - Chromium at 390 and 1440 px with a mocked API: publish, double click, lost replies, partial failures, metadata refusals, takedown, failed deletion, lapse, missing migration, account changes. Nineteen ordinary, failing or malformed lookup answers produced exactly the page content of `47d59a8`; one ordinary page was also compared pixel for pixel.
- **DEPLOYED:** no. No SQL applied to any live project.
- **VISUALLY VERIFIED:** by the developer on local screenshots with placeholder images only. Not on a preview deployment, Safari or a phone.
- **NOT TESTED:** hosted Supabase Storage, Auth or API, real artwork, a real ShopMy link, cache behaviour after deletion, GitHub CI, independent QA.

Limits:

- The metadata check runs in the administrator's browser and the database does not enforce it. It also refuses content credentials (C2PA), which some AI image tools add, so those files need a clean export before review. The review form warns when the artwork is loaded.
- When an approval lapses, the page changes at once but the public file stays until someone takes it down. Nothing deletes it automatically.
- The product page asks for the campaign together with the product and waits at most four seconds for it. If the lookup hangs, the page appears that much later.
- The JSON returned by `rose_exec_review_campaign` still contains the gate file's old `owner_decisions` value. No page shows it.
- A database owner can remove these guards deliberately.

Live Supabase checks required before release, in order:

1. Finish the publication gate checks and apply the gate first.
2. `select rolname,rolsuper,rolbypassrls from pg_roles where rolname in ('postgres','authenticator');` The migration owner must bypass row security.
3. `select has_table_privilege('postgres','storage.objects','UPDATE'),has_table_privilege('postgres','storage.buckets','UPDATE');` Both must be true. Also confirm the owner may create policies on `storage.objects`.
4. `select policyname,cmd,roles,qual,with_check from pg_policies where schemaname='storage';` No existing policy may let other users list, upload to, change or delete from every bucket.
5. `select name,metadata->>'eTag',metadata->>'size',metadata->>'mimetype' from storage.objects where bucket_id='rose-executive-assets';` The eTag must be 32 hexadecimal characters, optionally followed by a part count. Otherwise publishing refuses every file.
6. After applying, publish one test campaign from the real page. This also proves that the API signs in as `authenticator` and that two uploads of the same file get the same eTag. Then confirm that the SQL editor, even when impersonating the administrator, is refused.
7. Signed out, call `rose_public_campaign` and check that it returns two values only. Check that the public bucket cannot be listed and that the private artwork address does not open.
8. Take the test campaign down. Time how long the file's address keeps working, and correct the five-minute statement if needed.
9. Confirm that a scheduled worker run succeeds afterwards and leaves `rose_exec_worker_failures` empty.
10. Check one published product page on a preview deployment, in Safari and on an iPhone.

## Release-order rehearsal over existing rows (tests only)

- IMPLEMENTED: `tests/db/rehearsal.sh`, run by `tests/db/run.sh`. No migration, rollback or feature file changed.
- TESTED locally (PostgreSQL 16, Supabase stub, synthetic rows): worker pause and resume around the gate and release files; a held lock, an error before commit and a killed connection in each of the four SQL files; row readback through apply and rollback; dump and restore of the pre-release database.
- Behaviour confirmed, not changed: reapplying only the gate file leaves a live campaign public while new publishing fails. Rolling back the gate before the release file is accepted; it hides the campaign, leaves the release marked live, and reapplying the gate makes it public again without a new Publish. Keep the documented order: release rollback first.
- NOT TESTED: hosted Supabase, the live schema, pg_cron, hosted Storage, a production backup or restore.
- DEPLOYED: no. VISUALLY VERIFIED: not applicable.

## Publication migration: full rehearsal, pre-flight and runbook — 2026-12-22

Branch `claude/migration-rehearsal`, from `2e793bd`, including the PR #35 rehearsal above. No candidate SQL or feature file changed.

- **IMPLEMENTED:** `database/executive_publication_preflight.sql` and `database/executive_publication_verify.sql` (read-only, one statement each), `EXECUTIVE_PUBLICATION_RUNBOOK.md`, and `tests/db/rehearsal-{release,checks,worker,failures}.sh`. The runbook replaces the release order recorded above.
- **TESTED** locally on PostgreSQL 16 with the Supabase stub and synthetic rows: every row compared around every step; an error and a lost connection after each statement of all four files; each statement outside a transaction; two people applying at once; seven starting states plus PR #20; the worker running, starting or firing on a real pg_cron schedule during the migration; rollback after real use and applying again; and a bad state for every kind of STOP and WAIT in the check files. The rehearsal also found and closed a gap in the pre-flight, which first missed a gate file stopped after its first table.
- **CORRECTED after independent QA:** both check files passed unsafe access rules, because they looked for known bad patterns. They now compare every rule, grant, trigger, constraint, index, column and view with what the repository creates. Anything different is `STOP`. Rules that the repository does not define are `REVIEW` and block a `PASS` until a person confirms them (see the runbook). The files are generated by `tests/db/check-files.py`. A second QA round found unsafe rules shown as routine, and functions and views that were missed or could change after being confirmed. Now unusual rules get their own warning row or `STOP`; every function with its owner's rights, and every function and view these tables depend on, has its own row; and a confirmation ends when any of them changes. **TESTED:** every state from both QA rounds, plus 1,100 single changes before, 1,771 after the release and 256 after a rollback, none of which passes; clean states pass before, after and after a rollback, also on a database with language sorting rules and on a copy of Supabase's own storage tables. Data-only restore tested, including the circular foreign key warning.
- **FOUND, not changed:** nothing enforces the rollback order. With the gate rolled back first, a live campaign is hidden, and applying the gate again shows it without a new Publish. Proposed fix, tested on a copy: after `set local lock_timeout` in `executive_publication_gate_rollback.sql`, add `do $$ begin if to_regprocedure('public.rose_exec_release_guard()') is not null then raise exception 'Roll back executive_publication_release.sql first'; end if; end $$;`
- **CORRECTED:** the PR #35 test failed on CI because its `pg_dump` (16) is older than the server (17). The workflow now installs version 17, and the dump check is skipped if it is still older.
- **NOT TESTED:** the live schema, hosted Supabase, the SQL editor, PostgreSQL 17 (CI only), any real backup or restore.
- **DEPLOYED:** no. **VISUALLY VERIFIED:** not applicable.

## Creative reference dependency and album links (AR-CREATIVE-REF-1222-11, 2026-12-22)

Based on candidate `2e793bd` and the automatic run's `7a86352` (draft #32), which this extends.

- **Settled, no change:** importing artwork and the publication gate need ONE saved likeness reference. The owner approved storing one likeness privately on 2026-12-22, so this is intended. It supersedes the "REMAINING CONFLICT" note above. A pose reference is optional. The #22 original intake is absent since #27.
- **IMPLEMENTED:** one shared check, `rose-executive-links.js`, for iCloud, Google Photos and Dropbox links, including encoded, spaced and disguised ones. Email addresses and mentions are allowed. It covers every typed field that Creative Production and Executive Command Center save, plus the ShopMy address and the product search. Notes saved earlier that contain such a link are shown as hidden, and the production brief leaves them out.
- **Limits:** browser only; **the database does not enforce it.** It does not read links inside image files, other services such as Google Drive, or a share code without its address. Shop Manager, Content Studio and Mobile capture do not use it.
- **TESTED:** local, synthetic data, Chromium at 390 and 1440 px: `tests/executive-links.test.cjs` and `tests/executive-links-browser.cjs`, which fails on `2e793bd` and on `7a86352`. Node tests 71 of 71; site check and the executive, creative, session, publish and mobile browser suites pass. Database tests were not rerun (no SQL changed). GitHub CI, live Supabase, Safari and iPhone not tested.
- **DEPLOYED:** no.
- **VISUALLY VERIFIED:** developer looked at two local screenshots of the refusal (Creative Production at 390 px, Command Center at 1440 px). Not on a preview or a phone.

## Launch with one private likeness (AR-SINGLE-REFERENCE-LAUNCH-1222-15, 2026-12-22)

- **Result:** existing functionality is enough for launch with one saved likeness and iCloud as the photo library. No SQL or gate change was made.
- **IMPLEMENTED:** two tests, `tests/executive-single-reference.sql` (run by `tests/db/release.sh`) and `tests/executive-single-reference-browser.cjs`, and the guide "Choosing and using the likeness photo" in EXECUTIVE_AGENT.md.
- **TESTED:** local PostgreSQL 16 with the Supabase STUB and Chromium at 390 and 1440 px, synthetic data. One likeness serves several campaigns and two administrators, and again after a product edit. Anonymous and non-administrator users cannot read, list, change or delete it. Administrators cannot overwrite, move or delete it. Publishing does not copy or reveal it.
- **Known limits:** saving the same photo again stores another copy. Reloading during an interrupted save leaves an unregistered private file that no page lists. The page accepted the likeness itself as finished artwork; the next section adds a safeguard. Location and camera details in the photo are stored without a warning.
- **DEPLOYED:** no. **VISUALLY VERIFIED:** not applicable, no page changed.
- **NOT TESTED:** live Supabase permissions, storage use and plan limits, a real photo, Safari, iPhone, GitHub CI.

## Private reference photo refused as artwork — 2026-12-23

- **IMPLEMENTED:** `rose-executive-reference.js`, used by Creative Production before artwork is uploaded and by Publish to website before a public name is reserved. It refuses artwork whose SHA-256 equals that of any file in the private `references/` folder, and refuses when the comparison cannot be completed. It reads the file list first and downloads only references of exactly the same size. The review form says the artwork must not be the private reference photo.
- **Limits:** only an exact copy is found. A cropped, resized or exported-again photo is not, so **the reviewer remains the real safeguard.** Browser only; **the database does not enforce it.** A reference whose file was deleted from Storage can no longer be compared.
- **TESTED:** local, synthetic data, Chromium at 390 and 1440 px: match, no match, second reference, same size but different bytes, failed comparisons, and sign-out plus a different administrator during the check. Node tests, site check, and the executive, creative, links, single-reference, session, publish and mobile browser suites pass. Database tests were not rerun (no SQL changed).
- **DEPLOYED:** no.
- **VISUALLY VERIFIED:** developer looked at local screenshots of the review form and one refusal. Not on a preview or a phone.
- **NOT TESTED:** Supabase's real file list reply (`POST /storage/v1/object/list/rose-executive-assets`) for a signed-in administrator. If it does not answer as expected, artwork import and publishing are refused, so check it before release.
- **Post-launch option, not built:** in `rose_exec_release_check`, also refuse when the artwork's Storage eTag and size equal those of any object under `references/`. This would enforce the same exact-copy rule in the database.

## Private image worker, queue and Cloudflare connection — 2026-12-23

- **NOT part of the live website.** Not applied, not deployed, not merged. How to start, watch, stop and undo it: `workers/image-generation/RUNBOOK.md`.
- **IMPLEMENTED:** the queue (`database/image_generation_queue.sql` with rollback), the worker, and now its production form: a Supabase Edge Function packed by `build.cjs`, woken by the database only when an image is due (`image_generation_schedule.sql`), a read-only status check (`image_generation_status.sql`) and the runbook. An Executive image task becomes one call to Cloudflare Workers AI and one private AI draft in its campaign, with no manual step. Nothing here can attach, review, approve or publish.
- **LIVE WEBSITE FILES CHANGED on this branch:** four for worker drafts, listed under 2026-12-25 below, and `rose-executive-links.js`, one line, for speed only. Repeated e-mail addresses took about 1.1 s and now 4 ms; old and new gave the same answer on 300,000 random texts. **ONE LIVE CHECK FILE CHANGED:** `executive_artwork_people_verify.sql` now knows the optional queue; it says `PASS` with it, without it and after its rollback. No gate or release file changed.
- **REAL IMAGES: four**, 110 neurons each, in local test databases: three of a made-up mug on 2026-12-23, one of a made-up vase on 2026-12-25 (below). The third, at 21:23 UTC, was made by the packed function running in Deno. No person or real product was involved.
- **INDEPENDENT QA: PASSED at `a028c4d`**, with no must-fix findings to merge. **CHANGED SINCE, not checked again:** a missing, locked or damaged queue now stops only image generation, never private photos, uploads, image types, review or publishing; `image_generation_status.sql` now also proves the rights, row security, triggers and constraints of the queue's eight tables; the runbook checks the saved secrets without showing them; the daily maximum is 4,500 neurons instead of 5,000; a rare false alarm in the release's own test suite (PostgreSQL's automatic cleanup) is gone. The packed function did not change.
- **2026-12-24, ON TOP OF THE ARTWORK UPDATE, not independently checked:** the queue now needs `executive_artwork_people.sql` and is rolled back before it. A draft records image type AI and leaves "who is shown" empty, because no code can see that. The image task stays open: an administrator looks, records that nobody is shown, attaches the picture and gives the combined review. A picture requested without a person cannot be recorded as showing Amanda. No saved likeness is needed any more. A shop text that mentions people is left out of the request; one that names Amanda stops it.
- **EARLIER FOLLOW-UPS**, included in that QA: an old yes for `co.uk` no longer counts, longer lists, links that carry another address inside them are recognised; the newest saved likeness is linked instead of the oldest; the permission check also works while the engine is on request only; product pictures above 5 megapixels are refused.
- **TESTED locally on 2026-12-24, synthetic data, stand-ins only, 0 failed, over the gate, release, recurring fix and artwork files:** runbook rehearsal 18 (its SQL word for word, the packed function in Deno, a live campaign that stays the same); queue suite 37 groups; queue status file 262; broken or locked queue 15, including the real pages at 390 and 1440 px, where a worker's draft is looked at, answered, attached, approved, published and taken down; release check file with, without and after the queue 22, including the wrong rollback order; live script limits 5; release check suite 325; artwork update 48; Node 108; site check; all executive browser suites. No provider was called in this round. 16 deliberate breaks were all caught. Also `tests/db/run.sh` 177: it failed once in this round on a time limit, because PostgreSQL collected statistics while the test tables were nearly empty (20 lookups took up to 3.6 s instead of 0.22 s; load was not the cause). `run.sh` and `release.sh` now switch that off for their test tables; the limit is unchanged.
- **2026-12-25, MERGED WITH THE LIVE CLEAN COPIES (`1b8b6a1`), not independently checked:**
  - IMPLEMENTED: a worker picture, or its exact copy, cannot be attached, approved, prepared for publishing or published until a person has said who is shown. Linking a likeness reference is not an answer. A draft arrives without a reference, also when one was used to make it. The database enforces this while the queue can be read; the pages name it as the one step to take on the picture. All other artwork keeps its rules.
  - IMPLEMENTED: the pages count a worker draft as made with AI by a file (`rose-image-prepare.js`, `rose-executive-reference.js`, `rose-executive-creative.js`, `rose-executive-next.js`). Its type cannot be changed, and "Same picture" records a smaller copy as AI. "Different pictures" is believed, as for every other AI file.
  - IMPLEMENTED: the release check file names missing, changed, opened or wrongly owned functions of the queue.
  - LIMITS: while the queue cannot be read, a worker file is still recognised by its path, but a copy saved by hand is not, and can go through every step. Once the queue can be read, attaching, approving, preparing and publishing refuse a copy that is not typed AI or has no answer, until the record is corrected; the status file reports it. Taking down always works. A copy recorded as showing Amanda, although the picture was made without her likeness, is refused and reported since 2026-12-29. After a rollback nothing in the database stops such copies; applying the queue again finds them.
  - TESTED locally: each step refused before the answer and possible after it, with the queue healthy and in a fault; each new rule removed once, and noticed. Counts for the exact commit are in PR #38.
  - TESTED with one REAL image (2026-12-25 01:37 UTC): request, worker, Cloudflare, private storage, draft, answer, attaching and combined review on the real pages, up to the publish button on a local database. Nothing was published. The picture shows the same general idea as the drawn vase, but with a stray spike on one shoulder (the drawing had such corners on both sides), a brighter yellow, thicker rings and a wider neck. It is not accurate enough to advertise a product.
- **2026-12-29, MERGED WITH THE PRIVATE IMAGE LIBRARY (`4b357d1`), not independently checked:**
  - FOUND first by a failing test: once the owner had switched likeness transfer on, a reference removed in the library, or of a photo marked as a child, other people or unsure, was still sent; and, with that switch off as delivered, a private photo confirmed as a product picture was sent. Only stand-ins and synthetic pictures were involved; the queue has never been in production.
  - IMPLEMENTED: the library decides, at every step and just before the call, by the SHA-256 of the exact files. No library or no answer means that no likeness is sent. Converted copies are refused for now. Likeness transfer stays off.
  - IMPLEMENTED: a copy recorded as Amanda during a fault, of a picture made without her likeness, is refused and reported.
  - TESTED locally, synthetic data, stand-ins only: `tests/db/image-library.sh`, each case with no call and no unit counted; the queue and the library applied in either order and undone in either order. Counts for the exact commit are in PR #38.
  - NOT COVERED: wrong marks, changed copies, photos the library never held.
- **DEPLOYED:** no. **VISUALLY VERIFIED:** developer looked at local Chromium screenshots of a worker draft at 390 px. Not on a preview or a phone.
- **NOT PROVEN:** a hosted Supabase project (deploying the function, its memory and computing limits, real sign-in, Storage, `pg_cron`, `pg_net`, Vault), real products, unattended running over days, ComfyUI, a Mac.
- **Limits:** no code can see whether the Cloudflare account is on the free plan. Likeness photos stay blocked: the terms are undecided. Changed copies of a photo, a wrong brand saved on a product, unlisted short links, people in a result and product accuracy can only be caught by a person. There is no page for the permissions yet.

## Campaign image type and label — 2026-12-23 (branch claude/campaign-image-label)

Root cause: the product page called every campaign image AI-generated, because nothing recorded how it was made. Outcome: an administrator records real photo, layout or AI; the reviewer confirms it; visitors read the matching label.

- IMPLEMENTED: `image_type` on artwork records and `rose_exec_set_image_type` in the gate file; the type is in the fingerprint, the review and the public answer. Import, viewer, review and product pages. The caption template no longer calls every image generated. The check files are regenerated, and also mark a product read rule that contains OR and any owner-rights function that visitors or signed-in users can call and that reaches these tables. A name at the very end of a function body is now followed.
- TESTED locally on PostgreSQL 16 with the Supabase stub, and in Chromium at 390 and 1440 px, synthetic data: `tests/executive-image-type.sql` and two race tests (each type, missing, invalid and corrected types, direct attempts, old rows, who may record), `tests/executive-image-type-browser.cjs` (each type from import to product page, corrected while live), rollback and second apply keeping the recorded types, and all existing database, rehearsal, Node and executive browser suites.
- DEPLOYED: no. No migration has been applied to production.
- VISUALLY VERIFIED: local Chromium screenshots at 390 and 1440 px with synthetic images only. Not on a real device or with a real photo.
- FOUND, not changed: the timing test "long text is checked quickly" in `tests/executive-links.test.cjs` fails now and then on a busy machine (about 1.7 s against a limit of 1.5 s for 20,000 spaces), also without this change.
- Not covered: whether a recorded type is true, and PostgreSQL 17, which only CI runs.

## Publishing calendar keeps drafts as drafts — 2026-12-23 (branch claude/calendar-keeps-drafts)

Root cause: Save schedule, Remove scheduling and dragging in the publishing calendar always sent `status:'published'`, so changing a draft's dates published it. Outcome: the calendar changes dates only; Draft or Published is chosen in the item's editor.

- IMPLEMENTED: `publishing-calendar.html` and `rose-schedule-extra.js` send only `publish_at` and `unpublish_at`. An item made a draft in another tab also stays a draft. The schedule form and its messages say so, and dated drafts are labelled "Draft" instead of "Publishes".
- BEHAVIOUR CHANGE: scheduling a draft in the calendar no longer publishes it. Choose Published in Content Studio or the Shopping Editor.
- TESTED locally, synthetic data: `tests/publishing-calendar.test.cjs` (content, products and codes; draft and published; save, remove, drag; an older tab). It fails on the previous code. All Node tests and the site check pass. Browser trial of the real page with a fake API: save, remove and drag on drafts.
- DEPLOYED: no. VISUALLY VERIFIED: local desktop browser with synthetic items only.
- NOT TESTED: Supabase, a phone, Safari, GitHub CI, and the Playwright browser suites (not run; none of them opens this page).
- NOT COVERED: the database function `rose_advance_schedule_rules()` also publishes recurring drafts. Its fix is separate and has not been applied, so do not add repeat rules until it is.

## Private image upload and library — 2026-12-23 (branch claude/private-image-library)

Outcome: an administrator can record private photos in batches, sort them, and turn one chosen photo into a private likeness or pose reference. Guide: `PRIVATE_IMAGE_LIBRARY.md`.

- IMPLEMENTED: the uploader from PR #22 restored; previews-only storage as the default, unchanged originals as the other setting; batch names and counts; videos listed and set aside; album links refused. New library page and `database/private_image_library.sql`: filters, thumbnails, duplicates, tags, who is in the photo, promotion through the released registration function, removal that names and takes down live campaigns. Creative Production hides removed references and refuses a reference upload of a photo that is in the library.
- TESTED locally, PostgreSQL 16 with the Supabase stub and Chromium at 390 and 1440 px, made-up pictures: `tests/private-image-intake.sh`, `tests/private-image-library.sh` (including the released campaign tests with both files installed, and two administrators at once), `tests/image-library-browser.cjs` (both pages against the real SQL, including deletion and importing again), `tests/bulk-*`, all Node tests, the site check and the Creative Production browser tests.
- IMPLEMENTED: permanent deletion of one or many photos, resumable after an interruption, leaving only a checksum mark; imports without any picture; an offer to delete the picture when a photo is marked as a child or other people.
- DEPLOYED: no. The SQL is not applied, so the pages cannot work yet and nothing links to them.
- VISUALLY VERIFIED: local Chromium screenshots with made-up pictures only.
- NOT TESTED: live Supabase, Safari and iPhone, real HEIC photos, real iCloud ZIP files or ZIPs over 4 GB, PostgreSQL 17 (CI only), and independent QA of the library.
- KNOWN LIMITS: checksums are made in the browser; "Amanda alone" is a person's statement; the refusal in Creative Production is only in the page, because a database rule would need a trigger that the released health check reports as STOP; earlier database backups still hold deleted records.
- FOUND, not changed: the campaign pre-flight row "Bulk image intake is not installed" says PASS when this intake is installed, because it looks for other names (`database/executive_publication_preflight.sql`).
- QA FIXES, stage 1, 2026-12-28, IMPLEMENTED and TESTED locally: planned copies are recorded and deleted with their photo; permission text no longer reaches the campaign history; both intake files stop after 3 seconds instead of holding visitors; a library fault no longer affects other files; older references, confirmation and history of marks, faster repeat filter, skipped file names.
- STAGE 2, 2026-12-28, IMPLEMENTED: Creative Production refuses artwork that the library knows unless it is marked "Amanda alone", and asks about a child where Amanda is shown; no answer, "Yes" and "Not sure" refuse. Only a missing `rose_private_image_lookup` counts as "no library". Saved and live artwork is untouched.
- STAGE 2 TESTED locally, made-up pictures, 390 and 1440 px: `tests/db/artwork-library.cjs` on the real SQL, first without the library and the artwork update, as on the live website, then with both; `tests/executive-single-reference-browser.cjs` with twelve unclear library answers; the other Creative Production suites. DEPLOYED: no. VISUALLY VERIFIED: local Chromium only.
- STAGE 2 LIMITS: the check is in the page, not the database (proposal in `PRIVATE_IMAGE_LIBRARY.md`); an edited or re-saved copy is not recognised; the live answer for the missing function was not read, only its documented form.
- STAGE 2 QA FIXES, 2026-12-28, IMPLEMENTED: the question is now asked when saving, about the exact file, instead of in the form; new references, saved artwork when it is attached, approved or published, clean copies, corrections to "Amanda" and re-allowed references go through the same check, and the library's answer always wins. The list of ways is in `PRIVATE_IMAGE_LIBRARY.md`. On a phone the library's filters are folded.
- STAGE 2 QA FIXES TESTED locally, made-up pictures, 390 and 1440 px, without and with the library: `tests/db/artwork-library.cjs`, `tests/executive-single-reference-browser.cjs` and the other Creative Production and Command Center suites. Each check was switched off once to see its test fail. DEPLOYED: no. VISUALLY VERIFIED: local Chromium only.
- AFTER QA, 2026-12-28, IMPLEMENTED: the question to the library ends after 20 seconds with a plain message; an answer about a child given only at approving or publishing is recorded in the activity log with the file's checksum and not asked again; a likeness reference that the library knows as anything but "Amanda alone" cannot be used for new artwork or linked in a correction. No SQL file changed. A release runbook with measured numbers is in `PRIVATE_IMAGE_LIBRARY.md`.
- AFTER QA, TESTED locally, made-up pictures, 390 and 1440 px, without and with the library: `tests/db/artwork-library.cjs` and the Creative Production and Command Center suites; each new check was switched off once to see its test fail. The runbook's SQL was applied and undone on a local PostgreSQL 16 with the Supabase stub. DEPLOYED: no. VISUALLY VERIFIED: no change of layout.
- REFERENCE CHECK IN THE DATABASE, 2026-12-29 (branch claude/library-runbook), IMPLEMENTED: `private_image_library.sql` adds two triggers that refuse new artwork, corrections and attachments with a likeness reference that the library knows as anything but "Amanda alone", also at the same moment as a change of the mark. Existing links, approvals, live campaigns, taking down and publishing again are not checked. The campaign check files after the release, and before and after the artwork update, expect the triggers when the library is installed and report them as STOP when it is not. No page changed. This replaces the known limit above for references; the artwork picture itself is still checked only by the pages.
- REFERENCE CHECK, TESTED locally, PostgreSQL 16 with the Supabase stub, made-up records: `tests/db/library-guard.sh`, the page's message in `tests/db/artwork-library.cjs` at 390 and 1440 px, and the runbook followed literally with and without existing campaigns. DEPLOYED: no. VISUALLY VERIFIED: the message only, in local Chromium.
- REFERENCE CHECK, LIMITS: a reference made directly in Creative Production is matched by file size and type, because the database never sees the bytes.
- NEXT: the owner decides on the website release, then on the SQL and where originals are kept.

## First campaign fixes — 2026-12-23 (branch claude/first-campaign-fixes)

Found by acceptance testing of the released version. This first part changes no database; the second part below does.

- IMPLEMENTED: Shop Manager records today's date when a price or currency changes; before, the new price kept the old date and shoppers saw it. Creative Production no longer asks for an untrue statement when the image is a product photo without Amanda, and it asks about permission to use the image. Artwork with location, camera or other hidden data is refused at import; before, only publishing refused it, after the review.
- TESTED locally, synthetic data: the Shop Manager form, and the Creative Production, single reference, links, session, publishing and image type browser suites at 390 and 1440 px, and all Node tests. Test pictures with bytes after the image were replaced by clean ones.
- DEPLOYED: no. Independent QA pending.
- FOUND, not changed: if the campaign photo is also the shop picture, shoppers see it twice. A ShopMy link to another product is accepted, so a person must open it. Saving an unchanged price keeps its earlier date.

### Second part — 2026-12-24: artwork that stays "blocked", product-only pictures, corrections, sideways scrolling

Cause of "blocked", reproduced with the released pages and SQL and the live recurring schedule fix:

1. **Missing next step and unclear reason; the block itself was right.** Importing only stores a picture. It still has to be opened and attached, but the page kept saying "Requires likeness and artwork". After attaching, the worker marks the waiting review "blocked" although only the ShopMy link or the combined review, on another page, is outstanding.
2. **Real defect.** Saving accepted a note of 20 characters including repeated spaces; the publication check counts readable text. Such a campaign said "Ready for the combined review" while the check said the evidence was missing, and the note could not be corrected.

- IMPLEMENTED: both pages say per campaign what is missing and what to do next. The person importing chooses "No person is shown" or "Amanda is shown"; someone else is refused. The answer is stored, shown and confirmed in the review, and part of the approval. Only "no person" works without a likeness reference; artwork without an answer keeps the earlier rule. Administrators can correct the note, image type, people and reference of artwork, and disable a reference for new use. Nothing is deleted, the old value is logged, a live campaign is named before it would leave the website, and old views are refused. New files: `database/executive_artwork_people*.sql` (update, pre-flight, verify, rollback) and `rose-executive-next.js`. Long text wraps, and fields are 16 px, on Creative Production, Command Center and Shop Manager. "Ready for the combined review" is shown only when the database says a review is possible; an expired or withdrawn product and an unanswered check are named instead (found by independent QA).
- TESTED locally, synthetic data, PostgreSQL 16 with the Supabase stub and Chromium: `tests/db/artwork-people.sh` (over live-like data, failure at every statement, rollback, races, broken rules noticed), `tests/db/artwork-pages.sh` (real pages on real SQL before and after the update, 390 and 1440 px), `tests/executive-layout-browser.cjs` (70 measurements at 320, 375, 390, 414, 768, 1024 and 1440 px; before the change, up to 2977 px wide on a phone), and the existing suites.
- DEPLOYED: no. No migration has been applied to production. Order and steps: EXECUTIVE_PUBLICATION_RUNBOOK.md, "Artwork update".
- VISUALLY VERIFIED: developer looked at local Chromium screenshots at 390 and 1440 px with synthetic pictures. Not on a preview or a phone.
- NOT TESTED: Safari and a real iPhone (WebKit is not installed here), hosted Supabase. Whether the answer about people is true: a person must check that.
- Independent QA pending.

## Clean copy of finished artwork — 2026-12-24 (branch claude/artwork-publication-derivative)

Cause: the check before publishing was right that the files carried more than the picture, though its words are broader than what it can know (any editing block is called "IPTC or Photoshop"). Nothing on the site removed that data, so people had to export by hand, and an exporting program may write such data again. The check itself is unchanged and stays the last line. This is read from the source and reproduced with synthetic files; the files from the report were not inspected.

- IMPLEMENTED: `rose-image-prepare.js` makes a clean, upright, full-size copy when finished artwork is chosen, and verifies it (nothing hidden, decodes, same size, looks the same). JPEG, PNG and WebP keep their picture data untouched unless they must be turned or are too large. Only the copy is saved; the person's file is not changed. The kinds of removed data, never values, follow the private source note. A file that says it was made or changed with AI can only be recorded as AI, also in later corrections, in a clean copy, and at publishing.
- IMPLEMENTED: `rose-executive-reference.js` compares what pictures look like instead of their bytes, at import and at publishing, so a private photo is found without its hidden data, turned, resized or saved again. Any failure refuses.
- IMPLEMENTED: "Make a clean copy" for artwork saved earlier, linked from the refusal in Command Center. The old record, file and answers stay; the copy must be looked at, attached and reviewed. Attaching other artwork to a live campaign names that campaign first. The free text when attaching is optional; the ticked statement is what is recorded. No SQL change.
- TESTED locally, synthetic data, Chromium, PostgreSQL 16 with the Supabase stub: `tests/image-prepare.test.cjs`, `tests/image-prepare-browser.cjs`, `tests/db/artwork-clean.cjs` (real pages on real SQL, 390 and 1440 px, started by `tests/db/artwork-pages.sh`), and the existing suites with private photos that are now real, different pictures.
- DEPLOYED: no.
- VISUALLY VERIFIED: developer looked at local Chromium screenshots at 390 and 1440 px with synthetic pictures. Not on a preview or a phone.
- NOT TESTED: Safari, a real iPhone, real HEIC files (an AVIF file stands in), partial downloads from hosted Storage (without them whole files are loaded).
- LIMITS: this runs in the browser; the database does not enforce it. A cropped or edited private photo is not found, so the reviewer remains the real safeguard. No AI mark proves nothing, so the question stays. Compressed content credentials are removed but not read. HDR brightness data is lost. A very large sideways photo may be saved smaller where the browser limits drawing. Reference photos are still stored exactly as chosen.

### After the first QA round — 2026-12-24

- IMPLEMENTED: once the comparison has failed, found something or been stopped, nothing else starts and no progress replaces the message. A private photo whose file has another size than listed, or cannot be opened, is refused, named by its note and date, with a remedy that works; disabling it does not help.
- IMPLEMENTED: new artwork is also compared with saved AI artwork of every campaign, at import, when an image type is corrected, and at publishing. A match is recorded as AI. When only a person had said so, correcting the first record frees the second. Damaged AI artwork is named, noted in the record and skipped, because one lost draft must not stop all work.
- IMPLEMENTED: only digital source types, generator settings and names in fields that programs fill in fix the answer to AI. A name elsewhere only selects it. Content credentials without a readable answer are mentioned and nothing is selected. More generators are known (Gemini, Grok, Ideogram, Leonardo, FLUX, "Edited with Google AI", "AI-generated").
- IMPLEMENTED: a private photo is also found after its colour profile was lost. Pictures whose camera data announces another display size are prepared. Data behind the end of a colour profile is removed.
- FOUND AND FIXED: the browser sometimes declines to decode a good large picture (`decode()` on GitHub's Chromium, 19 megapixels). The page then made a needlessly small copy or called the picture damaged. It now checks such a picture a second way. A picture that is drawn empty is an error, never "another picture".
- FOUND AND FIXED: when a chosen picture was ready, the answers below its note moved by about one row, so a tap at that moment could choose another answer. They cannot be pressed until the picture is ready.
- IMPLEMENTED: plainer words for the ShopMy link; corrections are folded below "Attach"; the review picture loads when the review is opened, and Approve stays off until it is shown.
- TESTED locally as above, with a test for each item, at 390 and 1440 px.
- DEPLOYED: no. VISUALLY VERIFIED: developer looked at local Chromium screenshots at 390 px with synthetic pictures. Not on a preview or a phone.
- LIMITS: the comparison with AI artwork finds the same picture, not a cropped or edited one. A real photo that differs from its AI-edited version only in tiny details is treated as the same picture and recorded as AI.

### After the second QA round — 2026-12-24

- FOUND AND FIXED: two records of the same picture that were AI only because people said so refused each other's correction for ever. FOUND AND FIXED: a real photo could be locked as AI because of the file of a different, similar picture.
- IMPLEMENTED: when artwork looks like saved AI artwork, a person sees both pictures side by side and answers "Same picture" or "Different pictures", at import, in corrections and at publishing. "Different" keeps the own answer, is written into the private note with the record it was compared with, ends an approval, is shown in the combined review, and is not asked again for that pair. "Same" as a file that said AI stays AI. "Same" where only people said AI corrects all these records after one question that names live campaigns. No answer changes nothing. Private photos have no such way out.
- IMPLEMENTED: a saved AI file whose size differs from Storage's list, or that is not in the list, counts as unreadable. A failed second look at a picture is an error, never "another picture". Publishing asks about AI artwork that could not be compared before anything is public.
- TESTED locally, synthetic data, Chromium, PostgreSQL 16 with the Supabase stub: both ways into the deadlock, two administrators, lost replies, with and without the artwork database update, on the real pages and real SQL at 390 and 1440 px (`tests/db/artwork-clean.cjs`), and the existing suites.
- DEPLOYED: no. VISUALLY VERIFIED: developer looked at local Chromium screenshots with synthetic pictures. Not on a preview or a phone.
- LIMITS: without `database/executive_artwork_people.sql` a saved note cannot be changed, so "Different pictures" can only be recorded at import; the page says so. Records of one picture are corrected one after another, not in one database step; if it stops halfway, it says where, and saving again finishes it.
- KNOWN, not changed in this round: the list of generator names is not complete, so other AI programs may go unnoticed; pictures whose camera data announces a display size with another shape may not be compared well; about 100 saved pictures of the same shape make the comparison slow.
- Independent QA pending.

## Standalone affiliate matching logic (2026-12-22)

Command `AR-AFFILIATE-MATCH-1222-12`. Branch `claude/affiliate-matching`, on top of `2e793bd`. It includes draft PR #30 (`5300fb4`) and the fixes from an independent review of it.

- **IMPLEMENTED:** `rose-affiliate-match.js`, two-way matching between captured products and recorded ShopMy links. A match needs the same product page, brand, name and variant, plus usable provenance on the link record. Anything missing, ambiguous or conflicting returns a reason and no link. It stores nothing. Since 2026-12-25 Creative Production loads the file for earlier links (see the ShopMy section of that date); the strict two-way index itself is not connected.
- **TESTED:** `node --test tests/affiliate-match.test.cjs`, 30 of 30 pass with synthetic data only. The existing `site-map-checks.yml` workflow also runs it, through `tests/*.test.cjs`.
- **DEPLOYED:** no. **VISUALLY VERIFIED:** not applicable, nothing is visible.
- **NOT TESTED:** real captures, real ShopMy links or a ShopMy account, and a real browser (script loading was checked in a Node sandbox only).

A match means that someone recorded evidence for the link. It does not mean that the link was opened, works or earns commission.

Limits:

- The variant must be stated, selected by `?variant=` in the page address, or replaced by `single_variant: true`. Both sides must state it the same way. The importer emits neither field, so its captures match only on pages with a `?variant=` value.
- Unknown address parameters and fragments are kept because they may select a variant. A retailer's own referral parameter, such as `affiliate=`, must therefore be the same on both sides.
- Names and brands of 100 characters or more are refused, because the capture tool cuts them there.
- A ShopMy storefront or collection link cannot be told apart from a product link by its address. The person recording it has to check that.

Integration point: `RoseAffiliateMatch.createIndex(captures, links)`, then `linkFor(capture)` or `productFor(link)`. Load `rose-product-import.js` first. A later connection needs:

1. A variant field in the capture and in the saved product, or an administrator's confirmation that there is only one variant.
2. Stored link records with `affiliate_url`, `product_url`, `name`, `brand`, `variant` and `provenance` (`source`, `recorded_by`, `recorded_at`, `evidence`). The current affiliate task stores only the link, evidence, time and method.
3. The complete set of products and link records on every build. A partial set can hide a conflict.
4. A person's confirmation before a matched link is submitted through the existing attribution step. The database rules still decide what is published.

## ShopMy link offered and confirmed on one card (2026-12-25)

Branch `claude/affiliate-matching`, with `main` at `ddf7ee9` (merged in on 2026-12-28). Pages only: no database change, and `rose_exec_attach_affiliate` is used as it is.

- **IMPLEMENTED:** `rose-executive-shopmy.js`, the ShopMy step in Creative Production.
  - It offers the link that an administrator approved earlier for the same product (from the combined reviews), with the date.
  - If the shop address, name, picture, description, brand, color or size changed since, it says "Possible match" and names the changes. Price and category do not count.
  - Several earlier links are listed and none is chosen. Without one: "We couldn't find one sure link. Paste it below."
  - "Yes, this is the right product" works only after the link was opened from that card. It is the only confirmation. The page writes the note, which says only what happened. A pasted link uses the same card.
  - An earlier link that was replaced after its approval says so on the card. If the replacement never reached a review, the page only knows that a link was saved again, and says that.
  - ShopMy is not told the address of the admin page. After a blocked pop-up, the plain link counts as opened only if the page goes to the background within 3 seconds of the press.
  - A link that another product uses is named, also in another spelling. Before saving, everything is looked up again, so a change by someone else stops the save. A live campaign is named before it comes down.
- **TESTED** (synthetic data, invented links, Chromium, PostgreSQL 16 with the Supabase stub): `tests/affiliate-match.test.cjs`, `tests/db/shopmy-pages.sh` (real pages on real SQL, 390 and 1440 px, two administrators, lost replies, blocked pop-ups) and the existing page suites, adapted to the new form.
- **FOUND AND FIXED while testing:** a link offered after another card was closed could be confirmed without being opened; an old link saved without a usable note was offered but could not be confirmed.
- **DEPLOYED:** no. **VISUALLY VERIFIED:** developer looked at local Chromium screenshots at 390 and 1440 px. Not on a preview or a phone.
- **NOT TESTED:** Safari, a real iPhone, hosted Supabase, real ShopMy links. Independent QA pending.
- **LIMITS:** the page cannot see what the opened link shows. A link that was saved but never approved in a combined review is not offered after the product changes. If two administrators save at the same moment, the last one wins, as before.
- **OPEN:** importing a file from ShopMy, until its real column headings are known.

## Campaign picture first on the storefront — 2026-12-25 (branch claude/storefront-campaign-image)

- IMPLEMENTED: `rose-campaign-image.js` is the one place that asks `rose_public_campaign`, loads the picture and knows the labels. The homepage finds, all shop cards and the product page use it. The retailer picture shows at once; the campaign picture and its label take exactly its place only after the picture has loaded, and leave together. Card links are unchanged and carry no affiliate link. No SQL change; the saved retailer picture is never changed.
- IMPLEMENTED: only cards near the screen are asked about, at most three at once, once per product per page view. A shown campaign is asked about again when the shopper comes back to the page. Any failure means the retailer picture.
- IMPLEMENTED: product page: the campaign picture has a fixed 4:5 frame, so nothing moves; the retailer picture stands there until it has loaded and is then the second picture. A lookup that takes 1.5 seconds longer than the product itself shows the ordinary page first (before: up to 4 seconds without any page); see the follow-up below.
- TESTED locally, synthetic data, Chromium, 390 and 1440 px: `tests/storefront-campaign-browser.cjs` and the existing browser and unit suites. Ordinary pages stay identical to the earlier fixture.
- DEPLOYED: no.
- VISUALLY VERIFIED: developer looked at local Chromium screenshots at 390 and 1440 px with synthetic pictures. Not with the real campaign, on a preview or a phone.
- NOT TESTED: Safari, a real iPhone, hosted Supabase, screen reader software.
- LIMITS: a page that stays open in front is not asked again until the shopper leaves and returns. Cards without a retailer picture stay without a picture. On cards the campaign picture is smaller than the retailer picture, because the label needs room. The full-size file is loaded for a card.
- Independent QA pending.

### After the first QA round — 2026-12-25

- FOUND AND FIXED: a campaign answer that came more than 1.5 seconds after the product was ignored for that visit, so a slow phone lost the ShopMy link and disclosure. The lookup now has the same 4 seconds as before, and a late answer changes picture, label, link and disclosure in one step. The picture and label use the exact place of the retailer photo, which is then not shown a second time. The disclosure goes above the button when the button is still below the screen, otherwise directly under it, so the button never moves in view. Under the button it must be fully inside the visible part of the screen (toolbars and zoom counted); if not, the page stays the ordinary one until the shopper scrolls or the size changes and it fits. On a screen too small, or with text too large, for button and disclosure together, it stays ordinary. FOUND by QA and fixed: at 390x664 and similar sizes the ShopMy link could appear with its disclosure just below the screen. Nothing changes during a press or within 0.4 seconds of a press, key or scroll, nor while the button is above the screen.
- As before this branch: a broken campaign picture gives the ordinary page with the retailer link and no disclosure; a picture that hangs keeps the ShopMy link and disclosure. Now the retailer photo is shown meanwhile. For a late answer the page waits up to 4 seconds for the picture first.
- FOUND AND FIXED: a card that comes back after searching, filtering or paging is asked about again when its answer is older than a minute.
- TESTED locally, synthetic data, Chromium, 390 and 1440 px, in `tests/storefront-campaign-browser.cjs`; answers after 2.5 and 3.8 seconds also compared with the script of main (`MAIN_SHOPPING=<file>`, not part of the GitHub run).
- DEPLOYED: no. VISUALLY VERIFIED: developer looked at local Chromium screenshots with synthetic pictures. NOT TESTED: as above.

## Short tag on campaign pictures of cards — 2026-12-26 (branch claude/campaign-image-tag)

- IMPLEMENTED: on the homepage and all shop cards the text under the campaign picture is replaced by a tag in its lower left corner: "AI-generated" or "Edited image". A real campaign photo has no tag on cards. The product page keeps its full wording for every type. Picture and tag still appear and leave together; an unknown type shows no campaign picture.
- IMPLEMENTED: the picture has the whole box of the retailer picture. It is never cropped; a soft, blurred copy of the same picture fills the space beside it instead of empty bands.
- For screen readers the description says "AI-generated illustration for …", so the AI tag is not read a second time; "Edited image" is read.
- TESTED locally, synthetic data, Chromium, 390 and 1440 px, in `tests/storefront-campaign-browser.cjs`: three types, light, dark and busy pictures, portrait, square and landscape, text twice as large, broken pictures.
- DEPLOYED: no. (The storefront pictures above went live with main 80dcfe1, as reported by the coordinator.)
- VISUALLY VERIFIED: developer looked at local Chromium screenshots with synthetic pictures. NOT TESTED: Safari, a real phone, the real campaign picture, screen reader software.

## Campaign picture for products without a retailer picture — 2026-12-27 (branch claude/campaign-image-no-photo)

- FOUND AND FIXED: a card without a retailer picture was never asked about, so its live campaign picture did not show. Such cards (picture missing, empty, or refused by the address check) now stay exactly as before until an approved live campaign picture has loaded. Then picture and tag appear in the same box a picture card has. When the campaign ends, the card returns to its form without a picture.
- IMPLEMENTED: nothing moves under the shopper. Below the screen the picture is placed at once; these cards are asked about 900 px ahead, others 300 px. Otherwise the card waits until nothing was pressed, typed, scrolled or pointed at for 0.4 seconds. If its top is above the screen, the page is scrolled by the same amount, so what is on the screen stays. A card fully on the screen grows downwards once: 252 px on a phone; on a wide screen the page grows only when no card in that row has a picture.
- IMPLEMENTED: a card that comes back within a minute after searching or paging has its picture from the start.
- IMPLEMENTED: product page without a retailer picture: the campaign picture is first only when it is loaded within 1.5 seconds after the product. Otherwise the ordinary page shows, and picture, label, link and disclosure are added in one step: beside the text on a wide screen, under the button on a phone. No empty frame.
- A retailer picture that does not load is replaced by the campaign picture on cards, and is not shown beside it on the product page. After a late answer on a phone it stays where it was, and the campaign picture is under the button.
- TESTED locally, synthetic data, Chromium, 390 and 1440 px: `tests/storefront-no-photo-browser.cjs` and all existing page suites.
- DEPLOYED: no. (The tag above went live with main b4d5d90, as reported by the coordinator.)
- VISUALLY VERIFIED: developer looked at local Chromium screenshots with synthetic pictures. NOT TESTED: Safari, a real phone, the real product and campaign.

## Cards keep their size on the screen — 2026-12-27 (branch claude/campaign-image-reserved-space)

Replaces how the section above handled movement. That version was merged but never live; on a slow connection a visible card grew by 252 px.

- IMPLEMENTED: a list that contains products without a usable retailer picture waits at most 1 second for the campaign answers of only those products before it is shown. Lists without such products do not wait. With a valid campaign the card has the box of a picture card from the start: plain, empty and silent. The picture and its tag fade in together.
- IMPLEMENTED: a card on the screen never changes its size. A picture that fails, or a campaign that ends, leaves an empty box; it is taken away once the card is more than 300 px below the screen, or on the next visit. An answer after the second only changes cards more than 300 px below the screen. Cards above the screen are left alone, so the page never has to scroll by itself and nothing waits for the mouse.
- IMPLEMENTED: when such a list is opened with the back button, the page returns to the place where it was left, unless the shopper has already pressed or scrolled. The live version often misses it, because the browser follows other content while the list loads.
- IMPLEMENTED: the product page without a retailer picture no longer waits for the picture. The frame is reserved at once, as on the live version; a picture that fails gives the ordinary page.
- TESTED locally, synthetic data, Chromium, 320, 390 and 1440 px: `tests/storefront-no-photo-browser.cjs` records every frame and allows no visible card or link to move by more than 1 px, for answers after 0, 0.1, 0.5, 1.5, 3 seconds and never. Compared with b4d5d90 for delay and back button (`LIVE_DIR=<folder>`, not part of the GitHub run).
- DEPLOYED: no. VISUALLY VERIFIED: developer looked at local Chromium screenshots with synthetic pictures. NOT TESTED: Safari, a real phone, the real product and campaign.
- KNOWN, not changed: on the homepage the banners above the finds load on their own and can move the whole section, as on the live version.

## Product import from any public store — 2026-12-28 (branch claude/universal-importer, not merged, not deployed)
- CAUSE: `api/product-preview.js` accepted ten store domains only. The extension and the phone capture never had such a list and are unchanged, so nothing has to be reinstalled.
- IMPLEMENTED: any public `https://` store is accepted. Title, brand, price with currency, description and image come from schema.org Product data, then Open Graph, then the earlier fallbacks. Missing details are named and never guessed: price ranges and prices without a currency stay empty. The pasted link is saved unchanged; the clean product address is shown separately, only for reference and the duplicate check.
- IMPLEMENTED: when a store refuses, Shop Manager explains why and offers: open the product page, capture from computer or iPhone, fill in by hand with the link kept. Imports stay drafts.
- SECURITY: the function was open to anyone; it now requires a signed-in administrator, checked like `rose-admin-session.js` (sign-in plus `shop_admins`), without new secrets. Standard port only, no IP addresses, user names or local names. Every DNS answer must be public, and the connection goes to that checked IP address with the certificate verified for the store's name. Each of at most 5 redirects is checked again. 6.5 seconds, 3 MB after decompression, HTML only, no cookies, nothing of the caller forwarded, 30 requests a minute per administrator and running copy.
- TESTED locally, made-up data: `tests/product-preview.test.cjs` (local TLS server, fake resolver) and `tests/product-preview-browser.cjs` at 390 and 1440 px.
- NOT TESTED: a real store page, Anthropologie included, the function inside Vercel, and the live administrator check. DEPLOYED: no. VISUALLY VERIFIED: local screenshots only.
- LIMITS: stores with bot protection or pages that need scripts will still refuse or show little; this is not bypassed. Links that pass through an `http://` redirect are not followed. Reading an affiliate link opens it once from the server, which some networks may count as a click.
- CORRECTED after independent QA (four defects): (1) an import never removes or replaces a person's own entries; it fills empty fields, says what was kept, and asks before clearing entries for another product. (2) A hostile 3 MB page took minutes; page metadata is now read once and offers, addresses and images are limited, so the worst tested page takes under one second. Redirect addresses over 4,096 characters are refused. (3) A store answering "101 Switching Protocols" left the function waiting; the deadline now covers every wait, and both pages stop after 20 seconds with a message. (4) A list, crossed-out or expired price is no longer taken as the current one; a clearly stated, valid sale price is used, otherwise the price stays empty with a reason.
- ALSO: product data in CDATA or with raw line breaks, `schema:Product`, prices such as "1,299.00", the status text after a session ends, and products named like a security check.
- LEFT: the extension and phone shortcut use their own reader, which does not know Open Graph sale prices and may capture the regular price; correcting it needs a reinstall. "1,299" without decimals stays empty because it is ambiguous.
- PRICE, new design after a third QA: the preview service never writes a price into a form. A likely price is shown beside the Price field with one button, "Use USD 40.00"; only pressing it fills price and currency. When there is no clear price the page says why. Contradictory, conditional, ended or not yet started prices, prices for another option than the page address names, and prices from a data block that names another product are not suggested. This replaces every earlier statement above about prices being filled in. Prices captured by the extension or the phone shortcut follow the same rule since the next step below.
- FINISHED before the preview: after accepting a price the focus rests on the message, so Enter cannot save the form; a link opens the store page; used items are named; a page title that is only the shop's name is not compared with the product. A preview uses the same database as the live site: save drafts only there.
- ALSO: values that were entered, saved or accepted by a person count as own even when they equal the store's; a data block that names another product than the page title is pointed out; a second share on the phone asks before replacing entries; odd data blocks are skipped.
- CHECK ON A PREVIEW: Vercel chooses the Node version, because the project states none. The function uses only long-standing built-in modules. Try one import there before release.

### After a refusal: capture in the browser, and back to the right address — 2026-12-28 (same branch, not merged, not deployed)
- IMPLEMENTED: after a refusal there is one main button, "Open store page", in three numbered steps for the device in use: Safari's Share menu on an iPhone or iPad, the extension on a computer, by hand on other phones. The other ways and the installation are smaller links. The link is kept.
- IMPLEMENTED: prices from the shortcut, the extension and the extension's batch are only suggested, with the "Use USD ..." button; a batch saves a price only after that press. The receiving pages do this alone, so an installed shortcut or extension stays as it is.
- IMPLEMENTED: the link a search started with is kept for at most two hours in that browser and offered unchanged beside the captured store address, with the time of the search and "only if this is the same product". It is not offered for another product page of the same store, and is forgotten after its first capture, on Discard and on Clear form. A description that reads like shop advertising is marked to be checked.
- RETURN ADDRESS: `rose-capture-target.js` holds the only list: `amandarose.co`, `amanda-rose-website.vercel.app` and this project's preview addresses, `https` only; everything else means the live site. The normal shortcut script and extension are unchanged and open the live site. For a preview there is a separate test shortcut, whose script is shown on that preview's own phone page with that one address written into it, and a separate test extension (not part of the site; built with `scripts/package-product-import.py --test <file.zip>`) in which the person enters the address. On any other address, such as a Vercel branch address, the phone page says that the script opens the live site. The store page and the captured data never take part in the choice. Captured details travel only after the `#` of the address.
- LIMITS: it is not confirmed that nobody else could register a vercel.app name of the preview form; that is why the form alone never selects an address. Each preview has its own address, so the test shortcut must be updated for each one. The kept link is offered only when search and capture use the same address in the same browser.
- TESTED locally, made-up data: `tests/capture-return.test.cjs`, `tests/capture-return-browser.cjs` (390 and 1440 px; live, preview and look-alike addresses, hostile data, today's shortcut script and extension data, no save without a press).
- NOT TESTED: a real iPhone, Safari's Share menu, a real store. DEPLOYED: no. VISUALLY VERIFIED: local screenshots only.
