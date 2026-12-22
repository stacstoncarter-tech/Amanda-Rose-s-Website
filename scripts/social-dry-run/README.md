# Social publication dry run

A simulation of social publishing. It posts nothing: no network calls, credentials, timers or database, and the website does not load it.

`runOnce()` makes one attempt at one approved post. Tests: `node --test tests/social-publish.test.cjs`.

- **Authorization:** an approval must match a fingerprint of the account, platform, caption, disclosures, artwork hash, link and time, and be unexpired. `checkReleasable` must also return `true` at the moment of sending.
- **Disclosure:** the affiliate disclosure must open the caption. Digitally generated artwork also needs its own disclosure.
- **One post:** the key is campaign, platform and account. Retries reuse it. Changed content is refused once an attempt is recorded.
- **Unconfirmed sends:** the adapter's `lookup` is asked first. Without a clear answer nothing is resent and the post needs a person. A live platform's "absent" must be authoritative, or an expired claim could post twice.
- **Audit:** every call records its outcome, without caption or link text.

Before any live use: a durable store with atomic claims and an append-only audit table, approvals issued by the server rather than the caller, a `checkReleasable` wired to `rose_exec_publication_status`, per-platform format limits, and a way for a person to resolve `needs_review` or correct a post that was never sent. These are not built.
