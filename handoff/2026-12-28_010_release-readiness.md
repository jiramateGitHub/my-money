# My Money · Release handoff

**28 December 2026 · Local checks passed. Hosted CI and mobile device checks remain open.**

Local `main` was at `8de7637`, eight commits ahead of the local `origin/main` reference `79687ca` before this documentation update. The remote was not refreshed. No push, deployment, rules publication, migration or production data access occurred during this QA round.

## Changes since [handoff 009](2026-12-26_009_round-two-remediation.md)

The previous handoff predates the isolated emulator suite. Through `79687ca`, the app also gained responsive finance forms, trip-linked installment purchases, separate dashboard and report views, monthly forecast details, local KBank and Krungthai slip review, and a daily cash calendar.

| Local commits | What changed | Where to look |
| --- | --- | --- |
| `7800d3f`, `dbda4c7`, `5f1b50f`, `88562c4` | Resumable JSON recovery, versioned CSV, previews, confirmation and concurrent import checks | [Data management](../src/features/data/DataPanel.tsx) and [emulator runner](../e2e/emulator/run.mjs) |
| `c8cef74` | Long card and installment names wrap on mobile. If ledger and slip index reads disagree, the app reads once more before reporting a persistent mismatch. A changed preview still blocks writing. | [Backup repository](../src/features/data/repository.ts) |
| `b7d0a98` | Loading, empty and failed reads have distinct UI states. A calculation error no longer appears as zero outstanding debt. | [Query states](../src/components/QueryState.tsx) and [browser tests](../e2e/states.spec.ts) |
| `8d7393b` | Debt and due tabs defer monthly ledger reads. A save refreshes each affected month and trip once. A conflicting cache update triggers a fresh planning read. | [Cache updates](../src/features/transactions/refresh.ts) |
| `8de7637` | Chromium tests run before the Firebase-configured build. Playwright starts and closes its own Vite instance on loopback port 4174. | [Pages workflow](../.github/workflows/pages.yml) and [test server](../e2e/startServer.ts) |

## Reproduce the checks

Use Node 24 and a clean checkout. Run `npm ci` before installing browser dependencies. Keep any local emulator JAR and JRE outside `node_modules` if they need to survive a clean install.

| Command | Last local result |
| --- | --- |
| `npm run lint`, `npm run typecheck`, `npm run build` | Passed on Windows |
| `npm test` | 231 passed in 19 files |
| `npx playwright install --with-deps --only-shell chromium`, then `npm run test:e2e` | 32 passed with CI settings, two workers and synthetic data. The server released port 4174. Mobile coverage includes 360 and 390 px. |
| `npm run test:emulator` | Passed separately at `8d7393b`. Requires Java 21, Playwright Chromium and a local JAR. See [setup and scope](../SYSTEM_DESIGN.md#141-lean-strategy). |

The emulator restored 212 transactions and compared the exported documents, dashboard, reports, calendar, trip totals and 12-month forecast. It verified resuming after a committed batch, replaying a CSV in another browser, and accepting one of two concurrent imports of the same slip. Adding, editing and soft-deleting an expense reconciled across views. After a 20-way split, the active month refreshed in two pages covering 334 documents and cash totals stayed unchanged. The counter measured the ledger refresh only. Production billing remains unmeasured.

## Next checks

1. On a clean Ubuntu runner, verify Chromium installation and the full Pages workflow. A push to `main` or manual dispatch can deploy Pages after a successful build. The emulator suite runs separately.
2. On Safari and a physical touch device, check the statement button with a long card name, the debt warning, date controls, file selection and backup downloads. Use synthetic data. The browser slip tests stub OCR.
3. For recovery testing, use JSON to preserve linked plans, payments and history. CSV imports ordinary transactions only. Pause edits on other devices during recovery. After an interruption, review the same file again and download a fresh backup before confirming. Previously committed batches remain in place.
