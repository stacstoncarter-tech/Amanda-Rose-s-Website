# Amanda Rose approved site architecture

Approved by Stacston Carter on 2026-11-08. This is the required structure for all future public pages.

## Homepage and hubs

- Homepage: index.html. Preserve its header, banner, approved artwork, and circular category design.
- Shopping hub: shop.html.
- Entertainment: content.html (Watch Now), mini-series.html, delores.html, beauty.html (Beauty Life), fashion.html, unbox.html.
- Editorial: journal.html (The Rose Journal).
- Faith and community: community.html and faith.html.
- Directory: explore.html; quick social links: links.html; public navigation index: sitemap.html.

## Shopping hierarchy

shop.html → departments.html → department.html?department=ID → category.html?department=ID&category=ID → optional &subcategory=SLUG → product.html?id=EXISTING_RECORD_ID → external retailer.

While a product has a published campaign, its page shows the approved image, labelled as a photo, an image made from a photo, or AI-generated, beside the retailer photo, and its shop button opens the reviewed ShopMy link (owner decision, 2026-12-22). The retailer link stays on the product record and returns by itself when the campaign ends. No other page changes, and no second product page is created. See EXECUTIVE_AGENT.md, Website publication.

Other discovery paths converge on the same product ID:
- brands.html → brand.html?brand=SLUG → product.
- deals.html → discount-codes.html or deals.html?type=sales|freebies|exclusive → product.
- collections.html → collection.html?collection=favorites|shop-my-videos|shop-the-look|seasonal|gift-guides → product.
- Content/story → explicitly featured product; product → explicitly related content.

`rose-site-map.js` is the canonical department/category/subcategory taxonomy. `rose-shopping.js` is the single shopping renderer. Do not copy renderers or create duplicate product records for different discovery paths.

## Classification and content relationships

Existing published records remain in Supabase. No schema or records were modified for this release. `shopping-curation.json` is versioned curation keyed by existing record ID:

```json
{
  "products": {
    "EXISTING_PRODUCT_ID": {
      "brand": "Brand name",
      "department": "fashion",
      "shopping_category": "clothing",
      "subcategory": "Activewear",
      "collections": ["shop-the-look"],
      "related_content_ids": ["EXISTING_CONTENT_ID"],
      "deal_type": "sales"
    }
  },
  "content": {
    "EXISTING_CONTENT_ID": {"product_ids": ["EXISTING_PRODUCT_ID"]}
  }
}
```

Keep both directions of explicit content/product relationships in sync. Assign collections, deals, and featured relationships only when supported by the content; never imply Amanda reviewed or featured an unrelated product. New products appear in All Finds and their existing broad department immediately. Add precise classification here when publishing a product. New brands derive from published records, with explicit brand names preferred over hostname fallback. Empty categories show honest empty states, not invented products. Existing expired/unpublished records never appear.

Content views reuse the existing published-content renderer and video player. Journal selects articles; category hubs select the existing category; Unbox, Mini-Series, and Delores currently use explicit title/description matching. Use descriptive titles for these series. `content.html?item=ID` opens one published item, including full article description. Category shopping links are discovery suggestions, not claims that a specific product appeared in a video.

## Mandatory rules for every future page

1. Place the page in this sitemap; link from its parent and provide a route back.
2. Use shared header, taxonomy, navigation, and applicable renderer. Preserve header design.
3. Include breadcrumbs, a descriptive page title, accessible controls, responsive layouts, and clear loading/empty/error states.
4. Content with featured products links to canonical product IDs; products link back to the relevant content. Use broad related-shopping links only when explicit product relationships are unavailable.
5. Keep brand codes separate from product uploads, with an obvious route between them.
6. Never fabricate stock, prices, sales, discounts, reviews, or collections. Preserve retailer tracking URLs.
7. Validate local destinations, JavaScript syntax, mobile overflow, filtering, canonical product links, and preserved homepage header/banner before release.
8. Update this document, the public sitemap, and IMPLEMENTATION_STATUS.md when approved structure changes. Any departure requires the user's approval.

## Admin catalog controls (prepared 2026-12-07)

`catalog-admin.html`, linked from Shop Manager, assigns existing products to the canonical taxonomy and collections. `rose-catalog.js` validates classification and merges nullable `shopping_offers.catalog` metadata over versioned legacy defaults. Public shopping and content pages share this loader. Product-owned related_content_ids are authoritative; reverse content links are derived rather than independently written. New products with null metadata retain existing fallback behavior.

The proposed additive SQL is in database/admin_catalog.sql. The nullable column was applied on 2026-12-07 after inspecting schema, grants, and RLS. Approved-admin save/read-back and anonymous/non-admin update denial passed. Browser save/reload tests passed on a disposable draft, which was removed afterward. Never weaken policies or publish credentials. The plugin should eventually open the same product editor and use these classification rules.

## Vendor product capture

`product-import.html`, linked from Shop Manager, provides the downloadable Chrome extension and installation steps. Captures open `offer-editor.html` with product data in a temporary URL fragment; the editor clears the fragment, retains a normalized pending capture in that tab’s session storage for up to two hours until successful apply or discard, and requires verified admin sign-in and an explicit apply/save. New captures start as drafts. Retailer URLs retain tracking; same retailer/path captures open the existing canonical record. Imported price/currency/date live in `shopping_offers.catalog` alongside classification; catalog organization must preserve these fields. Prices are labeled recorded snapshots, never current-price guarantees. Native extension installation is performed by the administrator; no credentials or background browsing access are included. Version 1.2 also supports a local extension-only queue (100 captures, up to 10 per reviewed batch), same-tab recoverable batch review, and an explicit authenticated Save selected as drafts action that performs sequential database-wide duplicate lookup, inserts only new unfeatured drafts, and verifies their saved fields independently. Captures remain in the extension queue until the operator removes them; removal never deletes catalog records. New saved products become eligible for the Executive Agent’s scheduled discovery; no publishing or affiliate attribution is inferred.

## Paginated catalog read model (2026-12-14)

Public shopping routes use RoseShopApi.page and the SELECT-only, security-invoker rose_public_catalog view, with 24 products per page. Search/filter/sort run in PostgreSQL; brand directories use bounded rose_catalog_brands aggregates. Admin products use rose_offer_catalog under existing authenticated RLS and render 50 products per page. Canonical product IDs and shopping routes are unchanged. Captures remain drafts until explicitly published; homepage highlights are separate and display three newest featured offers.

The additive SQL is in database/scalable_catalog.sql and database/scalable_catalog_readonly.sql. rose_catalog_meta preserves the existing per-ID defaults from shopping-curation.json; update that function alongside the JSON if those legacy fallbacks change. New product classification belongs in shopping_offers.catalog. Database duplicate lookup uses rose_find_offer_url, approved-admin membership and an indexed retailer/product-path identity. Original rows and policies are preserved.

## Shop Manager authentication

Shop Manager and Catalog Organizer reuse a verified administrator session on the same origin. The temporary anonymous access was removed by `database/restore_shop_manager_auth.sql`. The public catalog exposes currently published offers, and the administrator role is required to create, edit, delete or read draft offers and use the duplicate lookup.
