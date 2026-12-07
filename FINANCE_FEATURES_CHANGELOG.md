# Finance CRM financial servicing update

This update extends the existing loan-servicing implementation. It does not add a payment gateway or online payment collection.

## Changes

- Improved month arithmetic so EMI dates clamp to the final valid day of shorter months (for example, 31 January -> 28/29 February).
- Preserved paise precision for total interest calculations to match PostgreSQL `numeric(14,2)` columns.
- Added contractual-interest KPI and expanded the loan ledger summary to show contractual interest, total repayable and remaining interest separately.
- Added loan portfolio KPIs to the main dashboard: active loans, principal disbursed, contractual interest, repayments collected, outstanding balance and overdue instalments.
- Improved repayment form validation: principal plus interest allocation must equal the amount received; negative allocations are rejected; currency inputs support paise.
- When an installment has previous partial repayments, the form calculates remaining principal and interest portions from the repayment ledger.
- Changed repayment posting to call a PostgreSQL RPC so receipt insertion, installment update and loan balance update happen in one database transaction.
- Changed loan creation to call a PostgreSQL RPC so loan account and all installment rows are created in one transaction.
- Added server-side checks for approved application/customer matching, schedule totals, installment counts, supported interest methods, role and customer access.
- Restricted direct browser writes to loan balances and schedules; the client must use the controlled database functions.
- Added a Days Past Due (DPD) value to the loan ledger schedule view for unpaid and partially paid installments.
- EMI calculations now preserve paise precision instead of rounding the displayed EMI to whole rupees.
- Added migrations `202611270004_atomic_loan_repayments.sql` and `202611270005_atomic_loan_creation.sql`.

## Important deployment sequence

1. Keep your current `.env.local` file locally. It is intentionally not included in this ZIP.
2. Inspect your remote Supabase migration history and schema before applying anything.
3. If migrations 001, 002 and 003 are not already applied, review and apply them in order using your normal approved migration process.
4. Review migration 004 independently, then apply it only after migrations 001-003 are confirmed applied and the remote schema matches.
5. Review migration 005 and apply it after 004; it revokes direct client writes to loan accounts and schedules and requires the new loan-creation RPC.
6. Test loan creation and repayment posting using test customers/loans before recording real repayments.
7. Run `npm ci`, `npm run build` and `npm run lint` in your Windows/Antigravity environment.

Do not run migration 004 before the `loans`, `loan_repayment_schedules`, and `loan_repayments` tables and helper functions exist.

## Financial semantics

- `principal_amount` is the disbursed principal recorded for the loan.
- `total_interest` is contractual interest calculated by the selected method at loan creation.
- `total_repayable` is principal plus contractual interest.
- `total_principal_paid` and `total_interest_paid` are allocation totals from recorded repayments.
- `outstanding_balance` is `total_repayable - principal paid - interest paid`, floored at zero.
- The outstanding figure is the remaining scheduled contractual amount; it is not a payoff quote including unmodeled fees, penalties, daily accrual, or prepayment rebates.
- This version supports Flat and Reducing Balance monthly amortization. It does not claim to support arbitrary compounding frequencies, daily accrual, floating rates, late fees, restructuring schedules or foreclosure calculations.

## Transaction safety

The browser must not directly insert loan or schedule rows, insert repayment rows, or directly update loan/schedule balances. The new RPC validates the caller's role and customer access, checks the payment allocation, locks the loan and selected schedule, then performs all related writes in one transaction.

The migration is a local SQL file only. It has not been applied to any Supabase project by this update.


## Production readiness

See `PRODUCTION_READINESS_CHECKLIST.md` for required staging tests, database migration order, operational controls and features still outside scope. This package has not been certified production-ready: remote Supabase behavior, RLS, rollback, concurrency, full build and finance policy review remain unverified.
