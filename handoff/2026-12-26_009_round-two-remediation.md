# My Money · Round 2 remediation

Changes remain in the working tree. No staging, commit, deployment, migration or production data access.

| Review | Correction | Evidence |
| --- | --- | --- |
| R2-C01 | Lock linked schedules in the editor and repository. Preserve terms on rename. | Browser rename kept 1,200,000 satang. Repository rejects a settlement-method change. |
| R2-C02 | Omit unused installmentAmount and validate before saving. Surface rejected saves. | Firebase SDK WriteBatch.set validation in all five modes without commit. |
| R2-H01 | Include financing in monthly and cumulative simulation while keeping earned income separate. | Browser comparison shows +29,100, then −2,500. Future receipt test checks timing. |
| R2-H02 | Restore saved origin, payoff and income values in their editors. | Browser loan edit and income prefill, domain round trips. |
| R2-H03 | Rebuild custom schedules from text or legacy rows. Reject ambiguous fixed amounts. | Scenario integration tests. |
| R2-H04 | Cache returned revision and atomically mark income conversion. | Mocked Firestore rejects a stale revision and second conversion for income and a one-time plan. |
| R2-H05 | Use outstanding occurrences and exclude the payoff from living-budget usage. | Partial payment and rescheduled installment regression. |
| R2-U01 | Synchronize channel, treatment and shared fields. | Browser switches credit → installment → cash and checks the method and amount. |
| R2-U02 | Derive Pay Later dialog state from navigation. | Browser opens and closes twice on the same route. |
| R2-U03 | Track dirty state across providers and confirm before discarding other drafts. | Browser dismisses the warning and restores the first draft. |
| R2-U04 | Restore due-month history, planned income and eligible statement actions. | Browser opens payment history and statement edit, then confirms a mock deletion. |

## Checks

- Lint, TypeScript, 191 Vitest tests, production build and diff whitespace check.
- 16 Playwright cases using isolated fixtures, cached queries, installed Chromium and a temporary Vite test server. Widths 360, 390, 768, 1024 and 1440. No production authentication or persistence.
- No emulator or live concurrency run. A disposable environment is still needed to verify real transaction contention, authenticated persistence, and a full backup/restore round trip. No historical balances were recalculated.
