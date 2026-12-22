# What each platform would need

For a later, owner-approved setup. Nothing here is connected.

**Everything about the platforms below is general knowledge and NOT VERIFIED.** On 2026-12-22 the Meta, TikTok and FTC sites could not be reached from the development environment. Pinterest's limits came from search summaries, not its documentation. Check each item against the platform's current documentation before acting.

| | Instagram | Facebook | Pinterest | TikTok |
|---|---|---|---|---|
| **Account** | Professional (Business or Creator) | A Page, not a personal profile | Business account | Creator or Business account |
| **Developer setup** | Meta app; business verification may be needed | Same Meta app | Pinterest app; trial access first | TikTok app with the Content Posting product |
| **App review** | May not be needed when posting only to the owner's own account | Same | Standard access; trial Pins may be visible only to their creator | Audit needed; unaudited apps may only post privately |
| **Permissions** | `instagram_business_basic`, `instagram_business_content_publish` | `pages_manage_posts`, `pages_read_engagement`, `pages_show_list` | `pins:write`, `pins:read`, `boards:read` | `video.publish` (may also cover photos) or `video.upload` for drafts |
| **Image** | JPEG at a public address | Upload or public address | Upload or public address | Public address on a verified domain |
| **Link** | Not clickable in a caption | Clickable | Separate link field | Usually not clickable in a caption |
| **Text limit used here** | 2,200 | 63,206 | 500 (the API may allow 800) | 2,200 |
| **Disclosure tools** | Paid partnership label; AI label | Same | Check affiliate and AI labels | Commercial content setting; AI-generated setting |

The limits used by the code, including how much text shows before "more", are in `platforms.cjs`. All are marked unverified.

## Tokens

- Tokens let the holder post as Amanda. Store them only in server-side secret storage, never in the browser, this public repository, logs or audit records.
- Most expire and need renewing, so a failed renewal must stop posting and alert someone. Check each platform's lifetimes.
- Request only the permissions listed. Record who can revoke access and how.

## Costs

API access is generally thought to be free on these four platforms. Confirm this. Hosting, scheduling or third-party posting tools could cost money and would need approval.

## Disclosure rules to confirm

- **FTC (US):** disclose the commission clearly, close to the recommendation and before any "more" fold. "Affiliate link" alone may not be clear enough, so the text here says Amanda may earn a commission. A platform's own label may not be enough by itself.
- **AI images:** platforms increasingly require a label on realistic AI images, especially of a real person.
- **ShopMy and retailers:** check that each program allows its links on each platform.

## Owner decisions

1. Which platforms, and which account on each.
2. The disclosure wording, currently "Amanda may earn a commission. AI-generated image."
3. Whether approved artwork may be public for platforms to fetch. The website's public copy exists only while that campaign is live.
4. Who may authorize posts, and who corrects or deletes a wrong one. Taking down a website campaign would not remove a social post.
5. Developer accounts, app review and any cost.
