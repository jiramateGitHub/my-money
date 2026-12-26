# My Money — Unified finance redesign handoff

Date: 2026-12-26<br>
Scope: `D:\Development\Repos\Others\MyApp\my-money` only<br>
Working tree left uncommitted. No production deploy, push, or live data writes.

## 1. Implementation summary

My Money now records real money events from Transactions, including ordinary expenses, credit-card purchases, product installments, cash-advance installments, and monthly Pay Later bills. Dashboard shows spendable capacity and shortcuts. Planning is forecast plus isolated what-if. Reports keep existing category/trip views and add installment purchase, Pay Later obligation, and financing distinctions.

Ordinary expense entry stays on the short form. Credit and Pay Later details appear only after the matching channel is selected.

## 2. Completed phases

- Phase 0: repository audit
- Phase 1: unified transaction entry
- Phase 2: credit installments and cash advances
- Phase 3: Pay Later monthly billing
- Phase 4: Transactions tabs for all / due / debt
- Phase 5: Dashboard metrics and shortcuts
- Phase 6: Planning forecast and isolated scenarios
- Phase 7: Reports consistency
- Phase 8: lint, typecheck, tests, production build, login-page responsive check, documentation

## 3. Changed files grouped by feature

### Domain and money
- `src/lib/money.ts`
- `src/features/transactions/domain.ts`
- `src/features/planning/domain.ts`
- `src/features/planning/origin.ts`
- `src/features/planning/originForm.ts`
- `src/features/planning/scenarios.ts`
- `src/features/overview/metrics.ts`
- `src/features/overview/report.ts`
- `src/features/settings/schema.ts`

### Repositories and backup
- `src/features/transactions/repository.ts`
- `src/features/planning/repository.ts`
- `src/features/data/domain.ts`
- `src/features/data/repository.ts`

### UI
- `src/features/transactions/EntryEditor.tsx`
- `src/features/transactions/PayLaterEditor.tsx`
- `src/features/transactions/ObligationPanels.tsx`
- `src/features/transactions/TransactionsPage.tsx`
- `src/features/planning/OriginEditor.tsx`
- `src/features/planning/WhatIfEditor.tsx`
- `src/features/planning/PlanningPage.tsx`
- `src/features/overview/DashboardPage.tsx`
- `src/features/overview/ReportsPage.tsx`
- `src/features/settings/SettingsPage.tsx`
- `src/index.css`

### Tests and docs
- `src/features/planning/origin.test.ts`
- `src/features/overview/overview.test.ts`
- `src/features/transactions/domain.test.ts`
- `src/features/data/domain.test.ts`
- `src/features/data/repository.test.ts`
- `src/features/settings/schema.test.ts`
- `SYSTEM_DESIGN.md`
- `handoff/2026-12-26_007_unified-finance-redesign.md`

## 4. New and modified data structures

- Transaction treatment adds `installmentPurchase`.
- Optional `originPlanId` links purchase, cash-advance proceeds, down payment, or paid-now fee to an installment plan.
- Installment terms may store `originTransactionId` and `feeSettlement`.
- Payment method `paylater?: { dueDay }`.
- Collection `users/{uid}/paylaterBills/{methodId:YYYY-MM}`: methodId, billingMonth, dueDate, amountMinor, note, audit/revision.
- Collection `users/{uid}/scenarios/{id}`: name, kind, payload, convertedId, audit/revision.
- PlanningData includes `paylaterBills`.
- Backup includes `paylaterBills` and `scenarios`. Legacy backups without those groups parse as empty arrays.

No destructive migration. Existing records without the new optional fields remain valid.

## 5. Financial calculation rules

- Money stays integer satang. Dates stay Asia/Bangkok.
- Ordinary transfer expense: consumption +100, cash out +100, new obligation 0.
- Card purchase: consumption +, cash out today 0, card obligation +. Billing cycle still uses `cardCycle()`.
- Installment purchase: consumption once, scheduled repayments, cash out today 0 unless down payment or fee is paid today. Full purchase is not added again as a card bill.
- Cash advance: cash in for amount actually received, earned income 0, ordinary purchase 0, debt principal +, interest/fees from the schedule. Withheld fees reduce cash received.
- Card/statement/installment/Pay Later payment: cash out, obligation down, no extra purchase spending.
- Pay Later update replaces the month total. Paid history is kept. Bill below paid amount is rejected.
- `makeSchedule()`, `buildOccurrences()`, `dueFor()`, `forecastPreview()`, `cashTotals()`, `statementTotal()` remain the shared engines.
- Dashboard `cashBase` is opening cash + cashIn − cashOut only when opening cash is set and intervening months are loaded. Otherwise unknown.
- Dashboard `spendable` is cashBase − remaining committed payments this month − remaining living budget when cashBase is known. Otherwise forecast remaining, labeled as an estimate. Forecast income is never treated as received cash.

## 6. Prevention of double-counting

- Card purchases and installment purchases are excluded from cash out.
- Installment purchases are not grouped into card statement estimates.
- Covered installments have `cashRemaining = 0` and are payable through the statement.
- Loan proceeds and cash-advance principal are excluded from earned income.
- Pay Later bills are obligations, not fabricated category purchases.
- Pay Later month IDs are deterministic, so a second save updates rather than appends.
- Forecast income replacement logic is unchanged.
- Scenario application copies planning data in memory and does not write real records.

## 7. Firestore rules and index changes

- Rules unchanged. Owner UID recursive allowlist still covers `paylaterBills` and `scenarios`.
- Indexes unchanged. New collections are read with documentId pagination, same as plans/statements.
- Rules were not published.

## 8. Backward compatibility and migration

- Old transactions without `originPlanId` still parse.
- Old Pay Later methods without `paylater.dueDay` default to day 25 in Settings and the bill editor.
- No automatic migration against live data.
- Existing installment plans remain real obligations and are not converted into scenarios.

## 9. Backup and restore considerations

- Backup reads and writes `paylaterBills` and `scenarios`.
- Restore preview includes those paths.
- Legacy backups remain readable.
- Restore was not executed against live data.

## 10. Automated tests added

- 12,000 THB 0% for six months
- 10,000 / 3 satang remainder
- Down payment cash today
- Cash advance excluded from earned income
- Cash advance paid-now fee
- Fixed bank installment
- Annual reducing balance
- Pay Later create/update/idempotent save
- Partial payment then bill increase
- Bill below paid amount and fully paid lock
- Explicit zero and two providers in one month
- Scenario isolation
- Installment purchase report once, cash out 0
- Pay Later payment as unknown debt cash
- Dashboard estimate label when cash base unknown
- Pay Later method due day schema
- Legacy backup parse
- Existing card cutoff, statement coverage, backup, income, pending, and forecast tests retained

## 11. Commands executed and actual results

```text
npm run typecheck
  tsc -b
  exit 0

npm run lint
  eslint .
  exit 0

npm test
  vitest run
  14 files, 167/167 passed

npm run build
  tsc -b && vite build
  exit 0
  preview server: vite preview --host 127.0.0.1 --port 4173
```

## 12. Responsive UI verification results

Preview at `http://127.0.0.1:4173/#/login` after production build.

| Width | Result |
|---|---|
| 360 | login rendered, no horizontal overflow (`scrollWidth === clientWidth`) |
| 390 | no horizontal overflow |
| 768 | no horizontal overflow |
| 1024 | no horizontal overflow |
| 1440 | login rendered, no horizontal overflow |

Unauthenticated `/#/transactions` redirected to `/#/login`.

Authenticated Dashboard, Transactions, Pay Later editor, installment form, Planning what-if, and Reports were **not** exercised in the browser. The preview session was logged out, and this pass did not sign in or write live records.

Screenshots of authenticated workflows were not captured. Login screenshots were taken at 360 and 1440 only.

## 13. Known limitations

- The app still has optional opening cash, not per-account bank balances. Unknown cash is labeled, not fabricated.
- Early debt settlement savings are not estimated when lender terms are unknown.
- Planning still keeps the previous due/plan/card payment UI as a fallback. Real payment work is also available on Transactions.
- Pay Later default due date uses the provider due day in the billing month. Users can change the due date per month.
- What-if income is simulated as pending income and is not written until conversion.
- Scenario conversion for Pay Later opens the monthly editor; it does not auto-save.
- No Firebase emulator run in this pass.

## 14. Remaining risks

- Authenticated UI, keyboard flows, and live revision conflicts were not re-verified after the redesign.
- Origin save writes purchase + plan + optional down/fee in one planning transaction; a failed retry depends on the existing revision guard.
- If a converted scenario is marked after the real save, a crash between those two writes could leave `convertedId` empty. The real record would still exist; conversion UI should be checked before saving again.
- Report Pay Later payments stay in the unknown bucket because aggregate bills have no supplied category or interest split.
- Large authenticated dialogs at 360px were not visually confirmed.

## 15. Manual QA checklist

Use a test account and synthetic records only. Do not write production personal data.

- [ ] Ordinary expense still saves in the short form
- [ ] Income, multi-month income, pending, trip, notes, suggestions
- [ ] Card full purchase shows billing preview and cutoff boundary
- [ ] Product installment 0% / fixed / flat / reducing / custom
- [ ] Down payment and paid-now fee create cash out once
- [ ] Cash advance increases cash, not earned income
- [ ] Pay Later multi-month edit, paste, Enter, blank row, explicit zero
- [ ] Repeat Pay Later save does not duplicate the month
- [ ] Partial Pay Later payment survives a later bill increase
- [ ] Fully paid Pay Later month stays locked until confirmed
- [ ] Transactions tabs: all / due / debt
- [ ] Covered installment is not a second payable
- [ ] Dashboard spendable label when opening cash is unknown
- [ ] Planning what-if does not change Dashboard totals
- [ ] Convert scenario, review, explicit save, second convert blocked
- [ ] Reports: purchase once, payment once, Pay Later obligation visible
- [ ] Backup/restore includes new collections on a disposable copy
- [ ] 360 / 390 / 768 / 1024 / 1440 authenticated layouts

## 16. Items requiring independent code review

- `preparePlanning` origin and Pay Later write sets
- `installmentPurchase` cash/consumption/report paths
- Pay Later paid-history and fully-paid lock
- Scenario isolation and conversion marking
- Dashboard spendable formula versus existing forecast remaining
- Backup validation for originPlanId and Pay Later provider references
- Whether Planning payment UI should later become read-only
