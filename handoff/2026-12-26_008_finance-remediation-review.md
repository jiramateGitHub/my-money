# My Money — Finance remediation handoff

Date: 2026-12-26<br>
Path: `handoff/2026-12-26_008_finance-remediation-review.md`<br>
Git tracking: `handoff/*` is ignored by `.gitignore`. This file exists in the workspace and is not staged.<br>
Working tree left uncommitted. No deploy, push, or production writes.

## 1. Executive summary

This sprint fixed the 15 review issues from the unified finance redesign. The two release-blocking bugs were reproduced first:

- C01: preview 2,100 / saved 12,000 × 6 = 72,000
- C02: withheld fee 500 left cash received at 12,000

After the fix, the same form path saves 2,100 × 6 = 12,600 and withheld cash received 11,500. Automated tests increased from 167 to 185. Isolated Playwright tests passed 8/8. Authenticated production pages were not used.

## 2. Current repository status

- Branch working tree remains dirty from the previous redesign plus this remediation.
- No commit, stage, reset, or push.
- Existing 167 tests were preserved except where new financial requirements added assertions.
- `npm test` now reports 185 tests.

## 3–5. Issue resolution matrix

| ID | Root cause | Fix | Regression test | Verification | Status |
|----|------------|-----|-----------------|--------------|--------|
| C01 | `buildOriginCommand()` overwrote fixed installment amount with purchase/withdrawal amount | Shared `normalizeOriginForm()` / `originTerms()`; save keeps bank installment amount | `origin.integration.test.ts` | Form → save → preparePlanning: 2,100 × 6 = 12,600 | FIXED_AND_VERIFIED |
| C02 | `originScheduleInput()` zeroed non-financed fees | Explicit fee stored separately; withheld/paid-now/financed applied once | `origin.integration.test.ts` | Withheld 11,500; paid-now cash in 12,000 / out 500; financed repayment 12,500 | FIXED_AND_VERIFIED |
| H01 | Paste applied only to existing rows, then appended blank months; blank lines were filtered | `applyPaste()` builds months first and keeps blank positions | `paylaterDraft.test.ts`, Playwright paste | 3850/2600/1480 → 3 months, total 7,930 | FIXED_AND_VERIFIED |
| H02 | Remaining principal summed full principal of any unpaid row | Shared `allocation.ts` used by debt overview | `origin.integration.test.ts` | Paid 1,000 of 12,000 → remaining principal 11,000, next payment 1,000 | FIXED_AND_VERIFIED |
| H03 | Conversion saved real records, then marked scenario; revision 1 skipped conflict check | Deterministic IDs, idempotent origin retry, scenario mark in same Firestore transaction, strict revision check | `scenario.integration.test.ts` | Mocked preparePlanning retry writes `[]`; live two-tab conversion not run | FIXED_PARTIALLY_VERIFIED |
| H04 | PlanEditor rebuilt terms without origin metadata | Preserve originTransactionId, feeSettlement, fee fields; backup checks both directions | PlanEditor change + backup validation | Unit/backup path covered; live edit UI not browser-tested | FIXED_PARTIALLY_VERIFIED |
| H05 | Card purchase invalidated planning with `refetchType: 'none'` | Active planning invalidation after planning-relevant saves | Code inspection | Browser tab-switch after live card purchase not run | FIXED_PARTIALLY_VERIFIED |
| U01 | Close handler read stale dirty state after save | `savedRef` + dirty ref updated in effect | Playwright save after paste | Save closed without confirm | FIXED_AND_VERIFIED |
| U02 | Provider switch cleared drafts; months only appended | Per-provider draft store, start month, fill missing months, hide paid history | PayLaterEditor + Playwright | Isolated editor interactions | FIXED_AND_VERIFIED |
| U03 | Channel/mode/treatment drifted; mode switch reset drafts | Preserve common fields; reselecting a mode does nothing; cash receive limited to cash/bank/debit | Playwright credit mode switch | Isolated EntryEditor | FIXED_AND_VERIFIED |
| U04 | Debt tab mixed types and used weak hierarchy | Group cards, installments, Pay Later, recurring, history | Playwright debt view | Isolated DebtPanel | FIXED_AND_VERIFIED |
| P01 | Settlement scenario returned unchanged data | Cancel eligible future uncovered/unpaid installments and add confirmed payoff outflow | `scenario.integration.test.ts` | Future rows cancelled; baseline unchanged | FIXED_AND_VERIFIED |
| P02 | Cash advance simulation added repayments only | Simulated loan proceeds excluded from earned income | `scenario.integration.test.ts` | 30,000 − 900 = 29,100; 12 × 2,500 | FIXED_AND_VERIFIED |
| P03 | What-if hardcoded zero terms | Reuse OriginFields / originTerms; invalid payloads fail closed | WhatIfEditor + scenario tests | Isolated what-if editor opens | FIXED_AND_VERIFIED |
| P04 | Planning still hosted real payment UI | Planning is forecast/what-if with links to Transactions | PlanningPage rewrite | Planning page not opened in authenticated browser | FIXED_PARTIALLY_VERIFIED |

## 6. Financial calculation changes

- Fixed schedules use bank installment amount, not purchase amount.
- Financed principal = purchase/withdrawal − down payment.
- Explicit fee is independent of financed schedule fee.
- Withheld fee reduces cash received once.
- Paid-now fee is a separate cash outflow.
- Fixed/custom confirmed totals are not auto-classified as interest.
- Remaining principal allocates partial payments with the report share function.

## 7. Data compatibility

- New optional term fields: `feeIncludedInConfirmed`.
- Legacy plans without origin metadata still parse.
- Backup still reads old files.
- No destructive migration.

## 8. Firestore transaction and concurrency

- `commitPlanning()` can mark a scenario converted in the same transaction.
- Existing origin IDs retry as no-op when the purchase/plan pair already matches.
- Scenario save now rejects any revision mismatch, including revision 1.
- Emulator was not available. Verification used `preparePlanning()` mocks, not live Firestore.

## 9. Cache invalidation

- Planning-relevant transaction saves now invalidate `planningInputs` with `refetchType: 'active'`.
- Planning command saves still write the returned planning cache directly.

## 10–11. Tests

New/updated:

- `src/features/planning/origin.integration.test.ts`
- `src/features/planning/scenario.integration.test.ts`
- `src/features/transactions/paylaterDraft.test.ts`
- existing origin/pay later/report tests retained

Before: 167<br>
After: 185

## 12. Browser verification

Isolated harness: `e2e/harness.html` with synthetic workspace. No login, no production data.

`npx playwright test`: 8/8 passed.

Viewports: 360, 390, 768, 1024, 1440. No horizontal overflow on expense, Pay Later, due, debt, what-if.

Interactions verified:

- ordinary expense editor
- credit → installment → cash advance
- Pay Later paste 3 months totaling 7,930 and save without unsaved confirm
- debt grouping and Pay Later update link

Not browser-verified: authenticated Dashboard, Reports, Planning forecast page, payment dialog, statement workflow, scenario conversion against Firebase.

## 13. Artifacts

- Playwright failure artifacts from earlier runs may exist under `test-results/` which is gitignored.
- No production screenshots of personal data.

## 14. Actual command results

```text
npm run lint          exit 0
npm run typecheck     exit 0
npm test              17 files, 185/185 passed
npm run build         exit 0
npx playwright test   8/8 passed
git diff --check      exit 0 (CRLF warnings only)
git status --short    dirty working tree, uncommitted
```

## 15. Remaining limitations

- No Firebase emulator run.
- Two-tab live conversion not executed.
- Settlement conversion to a real payment is intentionally disabled.
- Account-level bank balances are still unknown unless opening cash is set.
- Planning no longer edits real obligations; users must use Transactions.

## 16. Unverified areas

- Authenticated live UI after login
- Live revision conflicts
- Live backup/restore of new records
- Dashboard/Reports browser flows with real cached data

## 17. Independent review checklist

- [ ] Re-run C01/C02 form-to-save path
- [ ] Confirm preview equals saved fixed schedule
- [ ] Confirm withheld/paid-now/financed fees
- [ ] Paste 3850/2600/1480 in Chrome
- [ ] Partial payment remaining principal
- [ ] Convert the same scenario twice
- [ ] Edit originated plan and confirm origin link remains
- [ ] Card purchase then Upcoming Payments without reload
- [ ] Planning page has no real payment buttons
- [ ] Confirm no production data was written
