# Social publishing: Instagram and Facebook

Posts campaigns that are **live on the website** to one Instagram account and one Facebook Page. It is off by default, and nothing is connected, applied to production or deployed. It has been tested only against a local stand-in for Meta.

## How it works

1. An administrator opens `executive-social.html`, picks a live campaign and platform, and gets a draft made from the approved caption.
2. They edit the text, choose a time, and approve the exact account, image, text and time.
3. Every five minutes a scheduled job starts the sender. It asks the database for due posts, checks everything again and posts.
4. The sender reads the post back and compares the account and text. The page shows the result.

| Part | File |
|---|---|
| Queue, approval, rules | `database/executive_social.sql` (undo: `executive_social_rollback.sql`) |
| Sender | `supabase/functions/social-sender/` |
| Five-minute job, last step | `database/executive_social_schedule.sql` |
| Administrator page | `executive-social.html`, `rose-executive-social.js` |

## Rules

- **Switches:** one for all sending and one per platform. All start off. The global switch also stops removals and read-backs.
- **Approval ends** if the campaign, evidence, image, link, account or approver changes, or the campaign is taken down. This is checked at every run, when a post is due, and immediately before sending. To change the text or time, approve again; this replaces the earlier approval.
- **Text:** starts with the affiliate disclosure and the image label for photo, layout or AI. It must contain the reviewed ShopMy link once and no other link. Account tags, hidden characters and wording that suggests Amanda used the product are refused. That wording check is a simple screen, so a person must still read the text. Text that is too long is refused, never cut.
- **Time:** in the saved time zone. A time skipped by a clock change is refused, and a repeated one needs a choice. If a post cannot go out by its latest time (2 hours by default), it is marked as missed and not sent.
- **Never twice:** the request that makes a post public is made once per approval. A lost or unclear answer becomes "Check by hand" and is never sent again. A clear refusal ends as "Not posted" and needs a new approval. Only the steps before that request are retried, at most three times.
- **One post per campaign and platform**, unless it was certainly not posted or has been removed. After "It is not there" the campaign stays blocked on that platform, because a mistaken check would cause a double post.
- **Tokens** exist only in the function's secrets. They are never in the database, browser, logs or this repository. Meta's error texts are dropped; only the numbers are kept.

## Taking a post down

Taking a campaign down cancels its waiting posts at once. A post that is already public stays until an administrator presses **Remove**, because deleting also deletes its likes and comments.

- **Facebook:** deletion through the API is documented.
- **Instagram:** deletion through the API is documented for the Facebook Login route, with the extra permission `instagram_manage_contents`.
- **By hand:** if Meta does not confirm a deletion, or the post was confirmed only by a person, someone must delete it on the platform.

## Where it runs for $0

**Supabase Edge Function, started by the database's own scheduler.** The free plan includes 500,000 function calls a month ([pricing](https://supabase.com/pricing)); every five minutes is about 9,000. The function can last 150 seconds ([limits](https://supabase.com/kb/troubleshooting/edge-function-limits)). `pg_cron` already runs the Executive worker, and Supabase documents [this way of scheduling functions](https://supabase.com/docs/guides/functions/schedule-functions). A free project pauses after a week without activity, and then nothing is sent.

**Not Vercel:** cron jobs on the free Hobby plan run only once a day ([limits](https://vercel.com/docs/cron-jobs/usage-and-pricing)). Its newer Schedules can run every 15 minutes, but the function would then need the database's master key in a second place.

## What Meta requires

Meta's site could not be opened from the development environment. "Docs" means that a search quoted the linked Meta page on 2026-12-23. Check each page again before setup.

| Topic | Finding | Basis |
|---|---|---|
| Login route | **Facebook Login** (Instagram linked to the Page). The Instagram Login route does not offer deletion or the paid partnership label | Docs: [media](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media), [deletion](https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media) |
| Accounts | Instagram professional account linked to a Facebook Page. Some Pages must complete Page Publishing Authorization first | Docs: [publishing](https://developers.facebook.com/documentation/instagram-platform/content-publishing) |
| App review | Standard Access is meant for apps used only by people with a role on the app, so review and business verification should not be needed for the owner's own accounts | Docs: [access levels](https://developers.facebook.com/documentation/development/graph-api/overview/access-levels). **Not tried** |
| App mode | Posts made in Development mode can be seen only by people with a role on the app, so the app must be Live. Business-type apps have no modes | Docs: [app modes](https://developers.facebook.com/documentation/development/build-and-test/app-modes) |
| Instagram permissions | `instagram_basic`, `instagram_content_publish`, `pages_read_engagement`, `pages_show_list`; `instagram_manage_contents` to delete | Docs for deletion and publishing; the exact full list is **unverified** |
| Facebook permissions | `pages_manage_posts`, `pages_read_engagement`, `pages_show_list`; deletion may also need `pages_manage_engagement` | Docs: [Page photos](https://developers.facebook.com/docs/graph-api/reference/page/photos/). Meta's pages differ on deletion |
| Tokens | User tokens last about 60 days. Page tokens made from them have no expiry date but can be invalidated. System user tokens can be set not to expire | Docs: [tokens](https://developers.facebook.com/documentation/facebook-login/guides/access-tokens/get-long-lived). There is no automatic renewal here; code 190 on the page means a new token is needed |
| Image | Instagram: JPEG only, up to 8 MB, 4:5 to 1.91:1, at a public address. Facebook: JPEG or PNG here | Docs for Instagram; Facebook's limits **unverified** |
| Text | Instagram: 2,200 characters and 30 hashtags; links in captions are not clickable. Facebook: 5,000 is our own limit | Docs, except clickable links (general knowledge) |
| Daily limit | Instagram: 100 API posts in 24 hours; one passage says 50 for carousels | Docs: [publishing](https://developers.facebook.com/documentation/instagram-platform/content-publishing) |
| Meta's own scheduling | Facebook Pages have it, but Meta's pages disagree on 30 or 75 days. None was found for Instagram. Not used, so both platforms get the same last check | Docs |
| Affiliate posts | Meta treats commission links as branded content that needs the **paid partnership label**. The sender sets it on Instagram (`is_paid_partnership`). No way without naming a partner was found for Facebook, so a person must check there | Docs and [Instagram help](https://help.instagram.com/616901995832907); accepted without a named partner per Docs, **not tried** |
| AI label | Set on Instagram for AI images (`is_ai_generated`). For Facebook photos no confirmed setting was found | Docs: [changelog](https://developers.facebook.com/documentation/instagram-platform/changelog/) |

## Setup, only with the owner's approval at each step

Meta:

1. Make the Instagram account professional and link it to the Facebook Page.
2. Turn on two-factor sign-in, and complete Page Publishing Authorization if Meta asks for it.
3. Create a Meta developer account and a Business-type app. Give nobody else a role.
4. Add the permissions above at Standard Access. Do not apply for Advanced Access unless Meta refuses without it.
5. In Business settings, create a system user, assign the app, the Page and the Instagram account, and create the tokens. For Facebook use the Page's token.
6. Note the numeric Instagram account ID and Page ID. Never send tokens by chat or email.

Then, in Supabase:

7. Take a backup. Apply `executive_social.sql`. Everything is still off.
8. Deploy the function with JWT checking off. Enter its secrets: `META_INSTAGRAM_TOKEN`, `META_FACEBOOK_PAGE_TOKEN` and a random `SOCIAL_SENDER_SECRET` of at least 32 characters.
9. Deploy the website page. Enter the two accounts.
10. Create the two Vault secrets named in `executive_social_schedule.sql` and run that file.
11. Turn on Facebook only. Approve one real campaign, watch it, check its labels, then test Remove. Repeat for Instagram.

**To stop at once:** press "Turn off all sending". This cannot recall a post that is already being sent.

## Tests

- `node --test tests/social-sender.test.cjs`
- `bash tests/db/social.sh` (disposable local database)
- `node tests/executive-social-browser.cjs`

`executive_publication_verify.sql` predates these functions and may list them for review if it is run after this file is applied.
