# Finance Customer Follow-up CRM

A production-oriented React, TypeScript, Vite and Supabase CRM for finance customer management. It does not include or collect online payments.

## What was created

- React SPA with responsive sidebar and CRM routes
- Supabase authentication and protected routes
- Customer, application, follow-up, document, employee and reports modules
- Recharts dashboard
- Supabase PostgreSQL schema, RLS policies and private Storage configuration
- Safe demonstration seed data
- Vercel SPA deployment configuration

## VS Code terminal commands

```powershell
cd "D:\Finance CRM"
npm install
npm run dev
npm run build
npm run lint
```

Open `http://localhost:5173`.

## Supabase setup

1. Create a project at https://supabase.com/dashboard.
2. Open **Project Settings > API** and copy:
   - Project URL -> `VITE_SUPABASE_URL`
   - Anon/Public or publishable key -> `VITE_SUPABASE_ANON_KEY`
3. Create the local environment file:

```powershell
Copy-Item .env.example .env
```

Set both values in `.env`. Never add `SUPABASE_SERVICE_ROLE_KEY` to Vite code or a frontend environment variable.

4. Apply the migration. If Supabase CLI is installed:

```powershell
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push
```

These commands authenticate the CLI, link the project, and apply files in `supabase/migrations/`. They make database changes, so run them only after review.

Alternative: open Supabase SQL Editor and run migration files in filename order:

1. `supabase/migrations/202611250001_init.sql`
2. `supabase/migrations/202611250002_customer_finance_fields.sql`
3. `supabase/migrations/202611260003_loan_servicing_and_repayments.sql`
4. `supabase/migrations/202611270004_atomic_loan_repayments.sql`
5. `supabase/migrations/202611270005_atomic_loan_creation.sql`
6. `supabase/migrations/202611270006_employee_codes.sql`
7. `supabase/migrations/202611270007_separate_admin_codes.sql`
8. `supabase/migrations/202611270008_department_role_employee_ids.sql`
9. `supabase/migrations/202611280009_document_review_loan_gate.sql`
10. `supabase/migrations/202611300010_document_reviewer_auth_link.sql`

Migration 001 creates the secure baseline and checks for existing CRM objects or an incompatible Storage bucket before creating anything. Migration 002 adds finance requirement fields and the normalized-mobile unique index. It reports customer IDs with empty or duplicate normalized phone numbers and never deletes customer rows. It retains the existing accepted phone format rather than imposing a new digit-count constraint.
Migration 006 backfills missing employee codes. Migration 007 separates employee and Admin code columns. Migration 008 assigns department/role-based IDs, reserves IDs securely for the employee form, and preserves IDs on later employee edits. Existing employee IDs are migrated to the new format; customer data is unchanged.
Migration 009 requires Aadhaar and PAN verification, reviewer assignment for every active customer document, and review by the assigned Document Reviewer before an application can be approved or a loan created. It moves existing Approved applications that do not meet the review gate back to Documents Pending or Under Review; review this production status change before applying the migration.
Migration 010 links active Document Reviewer employee records to active Auth profiles with the same email and synchronizes their profile role. Reviewer accounts without a matching Auth profile remain unavailable until an account is created for that employee.

5. Migration 001 creates `customer-documents` only if it is absent. If the bucket already exists with different settings, migration stops without overwriting it. Inspect the bucket and its objects in Supabase Storage before deciding whether to adopt or migrate it. The required configuration is private access, 10 MiB maximum size, and PDF/JPG/PNG types.

6. Configure authentication:
   - Enable Email/Password in **Authentication > Providers**.
   - Add `http://localhost:5173` and the final Vercel URL as redirect URLs.
   - Create users in **Authentication > Users**.
   - New signups receive an Employee profile. Existing Auth users are not automatically backfilled and there is no default Admin.
   - Auth sessions are isolated per browser tab, including duplicated tabs. Sign in separately in each tab; signing out of one tab does not sign out the others. Sessions persist when that tab reloads.

7. Bootstrap the first Admin only after confirming the intended account. Open `supabase/bootstrap_admin.sql`, replace its email placeholder with the exact existing Auth email, review it, and execute it manually in Supabase SQL Editor as the project owner. It fails if another Admin exists or the employee email is linked to a different Auth user. This script is separate from migrations and cannot be called by app users.

8. Optional safe demo data:

```powershell
npx supabase db execute --file supabase/seed.sql
```

Do not seed real customer data.

## Test the database connection

1. Add the Supabase variables to `.env`.
2. Run `npm run dev`.
3. Create an auth user and matching profile.
4. Sign in at `/login`.
5. Create or inspect records in the CRM and confirm RLS permits only your role and assignment scope.

## Document verification

Admin, Manager or Employee users can upload customer documents and assign an active Document Reviewer. Aadhaar and PAN are required; address, employment and other supporting documents are optional. Only the assigned Document Reviewer can verify or reject a document. Rejections require a reason.

An application cannot be approved, and a loan cannot be created, until the current Aadhaar and PAN and every other current document have been verified by their assigned reviewers. Verification history is inserted by a database trigger and is not directly editable by app users. The app retires document metadata and removes its private object where permitted. Never make the bucket public.

## Overdue EMI follow-ups

The **Follow-ups** page includes a live queue of installments past their due date with an unpaid balance on loans that are not closed. This queue is derived from the repayment schedule, so it does not create duplicate call records. Use **Log collection call** to record an actual customer contact. The queue refreshes after repayment updates.

## Vercel deployment

1. Push the project to GitHub.
2. Import it at https://vercel.com/new.
3. Framework preset: Vite.
4. Build command: `npm run build`.
5. Output directory: `dist`.
6. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
7. Deploy.
8. Add the Vercel URL to Supabase Auth redirect URLs.
9. Redeploy after environment changes.

`vercel.json` provides SPA routing fallback.

## Updating after deployment

```powershell
git add .
git commit -m "Update Finance CRM"
git push
```

Vercel builds and deploys the push. Apply database migration changes separately through Supabase CLI or SQL Editor.
