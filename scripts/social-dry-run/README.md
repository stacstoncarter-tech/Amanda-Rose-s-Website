# Social publication dry run

A simulation of social publishing. **It cannot post.** There are no network calls, credentials, timers or live adapters, callers cannot supply an adapter, and the website does not load it. Every result says `dryRun: true`, and success is called `simulated`.

Tests: `node --test tests/social-publish.test.cjs`. Before any real setup: [PLATFORM_REQUIREMENTS.md](PLATFORM_REQUIREMENTS.md).

## Use

`createDryRun({ store, readStatus, isAdministrator })` returns:

1. `preview`: the exact post built from the live `rose_exec_publication_status`, with a digest.
2. `authorize`: an administrator approves that digest for one platform and time.
3. `run`: one attempt at the scheduled time. `simulate` picks the pretend reply: `accepted`, `try_later`, `refused` or `lost_reply`.
4. `withdraw`: cancels an authorization that has not run.
5. `resolve`: records what an administrator found when checking an unconfirmed attempt by hand, `found` or `not_found`. Both close it for good, and neither allows another send.

## Rules

- **Approval:** the campaign must be `releasable` when authorized and again when run. The authorization covers one administrator, campaign, campaign fingerprint, review, platform, text and time. If any of these has changed when it runs, it ends for good and a new one is needed.
- **One post:** one per campaign and platform, however often it is edited or rescheduled. Rescheduling replaces the earlier time.
- **Retries:** only after a definite "not accepted, try later", at most three attempts. A lost reply, or a run that stops midway, goes to `needs_review` and is never sent again.
- **Schedule:** local time plus a region such as `America/New_York`. A time skipped by a clock change is refused. A time that happens twice needs `first` or `second`. Authorizations expire, by default 60 minutes after the scheduled time.
- **Text:** the commission and AI-image disclosure comes first and the ShopMy link last. A caption that is too long is refused, never shortened. All images are labelled AI-generated, because the status does not say how an image was made.
- **Refused captions:** other links, account tags, hidden characters, private details, and wording that suggests Amanda used the product. The wording check is a simple screen and can be wrong both ways, so the administrator must still read the text.
- **Audit:** IDs, digests, times and fixed reason codes only. It never holds the text, link, private paths, notes or the administrator's identity. The administrator's ID is kept in the private store row.

## Not built

- A durable store with atomic commits.
- A signed-in server endpoint, a real scheduler and real status reads.
- A screen for resolving `needs_review`, or a way to post again after `not_found`. That is an owner decision.
- Image upload and format checks.
- Any live adapter.

A live version would still have a brief gap between the final check and the send. Nothing can close it completely.
