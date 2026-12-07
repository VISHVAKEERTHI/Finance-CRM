# Finance CRM — production-readiness status

## Current implementation scope

- Existing CRM workflows: customers, applications, follow-ups, KYC documents, employees and reports.
- Loan servicing: Flat and Reducing Balance monthly amortization, loan accounts, installment schedules, manual repayment receipts and principal/interest allocations.
- Atomic database operations: loan account + schedule creation and repayment posting use PostgreSQL transactions through security-definer RPCs.
- Portfolio dashboard: loan principal, contractual interest, repayments collected, outstanding balances and overdue installment count.
- DPD display: overdue days are calculated from the installment due date for unpaid/partially paid schedule rows.
- No payment gateway is included.

## Required database migration order

Review the actual remote Supabase migration history first. Apply only missing migrations, in order:

1. `202611250001_init.sql`
2. `202611250002_customer_finance_fields.sql`
3. `202611260003_loan_servicing_and_repayments.sql`
4. `202611270004_atomic_loan_repayments.sql`
5. `202611270005_atomic_loan_creation.sql`

Migrations 004 and 005 change grants and revoke direct browser writes to financial ledgers. Confirm the deployed frontend calls both RPCs before applying them. Do not blindly replay migrations or run these against production without a backup and a reviewed migration plan.

## Mandatory release gates — not yet verified

- [ ] Install exact lockfile dependencies with `npm ci` in the target CI/Windows environment.
- [ ] Run `npm run build` and `npm run lint`; resolve all errors and warnings.
- [ ] Apply migrations to a staging Supabase project, not production first.
- [ ] Verify RLS for Admin, Manager, Employee, Document Reviewer and unauthenticated users.
- [ ] Test atomic loan creation rollback when any schedule insert fails.
- [ ] Test atomic repayment rollback when receipt, schedule or loan updates fail.
- [ ] Test concurrent repayments against the same loan.
- [ ] Reconcile every installment and loan balance against the repayment ledger.
- [ ] Test partial payments, exact payments, overpayments, ad-hoc payments, zero-interest loans and final-installment rounding.
- [ ] Verify local-date boundaries, leap years, month-end due dates and past/future payment dates.
- [ ] Obtain finance/legal approval for interest conventions, payment allocation order, overdue policy, accounting treatment and receipt requirements.
- [ ] Configure backups, restore testing, monitoring, audit retention, HTTPS, secrets management and production access controls.

## Financial limitations

This build uses monthly contractual amortization. It does not implement daily interest accrual, late fees/penalties, floating rates, arbitrary compounding, prepayment rebates, foreclosure/payoff quotes, restructuring, write-offs, NOC generation, GST/TDS treatment or accounting journal integration. Outstanding balance is scheduled contractual principal plus interest remaining; it is not a legally binding foreclosure quote.

## Verification performed in this workspace

- TypeScript/TSX files passed a syntax transpilation check.
- Flat and Reducing Balance sample schedules passed arithmetic reconciliation for a ₹200,000, 12%, 24-month sample, including principal, interest, total repayable, zero closing balance and month-end date clamping.
- Full `npm run build` could not be completed here because dependency installation timed out and required type packages (`vite/client`, `node`) are unavailable in this runtime. This is an environment limitation, not a successful build result.
- No live Supabase project was accessed or modified. Remote schema, RLS, RPC deployment and staging/production behavior remain unverified.

**Release decision:** suitable for staging integration and QA after migrations are reviewed; not certified production-ready until every mandatory release gate is completed.
