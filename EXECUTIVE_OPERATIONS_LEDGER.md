# Executive operations ledger — contributor runbook

The application campaign engine and the operations ledger are distinct. Campaign task truth stays in existing `rose_exec_*` tables. The management ledger lives in the private `rose_ops` schema in the same database, **not in public GitHub issues or files**. The repository versions the implementation, migrations and synthetic tests only.

## Access and workstreams

Use an already-authorized trusted management SQL connection. Do not create another privileged credential or grant web roles access. There is no public REST or browser endpoint for this ledger. The SQL schema, tables, sequence and routines explicitly deny public, anon, authenticated and service_role; RLS is enabled without permissive policies. The functions are security invoker. The report omits claim tokens. Keep command contents, account evidence, private URLs, tokens and personal information out of publicly visible commits and pull requests.

`select * from rose_ops.workstreams order by id;` returns the registered workstreams and source locations. Read the actual target repository/source and its instructions before making changes. Workstream registration is not proof a worker is running or a previous conversation can receive messages.

## Command-to-report protocol

1. Use a stable unique command key for each distinct authorized request. Submit with `rose_ops.submit(key, workstream, instruction, priority, source_ref, dependency_keys)`. Priority is 0–100 (higher is earlier). Dependencies must already exist; retries with matching key and payload return the same UUID. Different payloads under the same key are rejected. Do not interpolate unescaped text into SQL.
2. Read `rose_ops.report`; unresolved dependencies are listed in `waiting_on`. The executive's pause control is checked on every claim. Use `rose_ops.review(key, priority, false, note)` to reprioritize queued/blocked tasks. Use `true` only when new evidence resolves a blocked prerequisite.
3. `select rose_ops.claim('unique-worker-run') as claim;` picks the highest ready task in one atomic transaction. Use the returned id, token, and exact worker id for subsequent actions. A null result means no claim, not task completion. There can be only one assigned command across workstreams to avoid competing repo or deployment changes. Do not start another write assignment while one is held. The claim does not lock independent GitHub clients that bypass the protocol.
4. Execute in an appropriate recoverable branch/source. Verify acceptance with actual tests and read-backs; respect the existing release gates and no-additional-spend limits. Do not represent planned or mocked external publication, generation or sales as actual.
5. Write results using `rose_ops.finish(id,token,worker,'done',report,evidence,verification)` only for verified completion of the command. For unmet prerequisites, use outcome `blocked`, precise reason and available evidence. For a verified partial milestone use `rose_ops.checkpoint(id,token,worker,report,evidence,verification)`; the command requeues and the prior progress remains in the report. Evidence/verification fields must refer to real test, PR, commit, deployment, or other authoritative readback, not a fabricated receipt. The database enforces presence, not external truth; the worker must independently verify.
6. Read back the result and audit event, and report the command key, actual work, evidence, current blocker, and next ready item. An owner can submit or reprioritize other commands even while a worker is assigned. The ledger is independent of the conversation UI.
7. Do not auto-expire work: an interrupted worker could still be editing remotely. If an assignment is stranded, first verify the worker is stopped and external branch/deployment activity is safe. An authorized management operator can then resolve the outstanding assignment using its private token and exact worker identity (record the verified reason as blocked). Requeue only on a documented review. Never expose the token in reports.

## Safe verification

- Initial schema: `database/executive_operations_ledger.sql`.
- Partial progress extension: `database/executive_operations_checkpoint.sql`.
- `database/tests/executive_operations_ledger.sql` is a bootstrap-only rollback test: run in an isolated clone/empty ledger with the existing executive settings table, before seeding commands. It exercises pause in a rolled-back transaction. Do not run on an active production queue.
- `database/tests/executive_operations_checkpoint.sql` checks checkpoint behavior inside a rollback transaction; run with a disposable queued command in an isolated clone, no active assignment, and unpaused settings.
- Read-only production verification: query the report, verify the privacy grants, and compare campaign task/offer counts with the pre-change baseline. A live read-only canary may be submitted, claimed once by competing workers, completed with independently checked evidence, and read back. Do not insert real or synthetic private data in GitHub.
- An hourly executive automation can use the trusted management connection; existing database cron is separate and continues managing campaign draft tasks. This is not an automatic chat-to-chat messaging API. A chat can participate when its session supports the management connector and follows this protocol.

## Release and recovery

Both migrations add new private objects only; they do not alter existing public tables or change product records or auth policy. Check the private grants and existing campaign state after deployment. Roll back code on its dedicated branch if needed. Do not drop the operational schema or delete its event history as an automatic rollback once real commands exist; pause execution and preserve records for review. No frontend or production website deployment is required for these backend-only routines.

## Specialist department assignments

A participating specialist conversation or worker can claim only its assigned workstream with `select rose_ops.claim_scoped('unique-worker-run','workstream-id') as claim;`. The executive continues to use `rose_ops.claim(worker)` for global priority. Both use the same global exclusion lock, pause and dependency checks; never change unrelated priorities just to get a department assignment. A null result means wait or do read-only inspection. Other chats cannot be triggered by this function. Use the normal checkpoint, finish and read-back protocol. Apply `database/executive_operations_scoped_claim.sql` after the foundation migration; `database/tests/executive_operations_scoped_claim.sql` is a rollback-only test for isolated fixtures.

## Bounded scheduled passes
Apply `database/executive_operations_scheduled_guard.sql` after scoped claim. Reserved `hourly-executive:` workers are rejected by both persistent claim entry points. Scheduled workers may perform independent bounded work only and record a unique receipt with `rose_ops.record_scheduled_pass(worker,workstream,outcome,report,evidence,verification)`. Read back the matching row; retry only identical receipts. Never treat a receipt as command completion. Preserve pause and supervised claims; recover stranded supervised claims only after an operator verifies the worker stopped and external activity is safe. Rollback tests in `database/tests/executive_operations_scheduled_guard.sql` verify rejection, idempotence, collision, assignment preservation and client denial. No automatic lock expiry.
