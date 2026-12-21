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
