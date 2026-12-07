-- Migration: Loan Servicing, EMI Schedules & Manual Repayment Management
-- Tables: loans, loan_repayment_schedules, loan_repayments

create sequence if not exists public.loan_code_seq start with 1 increment by 1;
create sequence if not exists public.receipt_code_seq start with 1 increment by 1;

-- 1. LOAN ACCOUNTS TABLE
create table if not exists public.loans (
  id uuid primary key default gen_random_uuid(),
  loan_code text not null unique default ('LOAN-' || lpad(nextval('public.loan_code_seq')::text, 6, '0')),
  customer_id uuid not null references public.customers(id) on delete restrict,
  application_id uuid references public.finance_applications(id) on delete set null,
  assigned_employee_id uuid references public.employees(id) on delete set null,
  principal_amount numeric(14,2) not null check (principal_amount > 0),
  interest_rate numeric(5,2) not null check (interest_rate >= 0),
  interest_type text not null default 'Reducing Balance' check (interest_type in ('Reducing Balance', 'Flat')),
  tenure_months integer not null check (tenure_months > 0),
  emi_amount numeric(14,2) not null check (emi_amount > 0),
  total_interest numeric(14,2) not null default 0,
  total_repayable numeric(14,2) not null default 0,
  total_principal_paid numeric(14,2) not null default 0,
  total_interest_paid numeric(14,2) not null default 0,
  outstanding_balance numeric(14,2) not null default 0,
  disbursement_date date not null default current_date,
  first_emi_date date not null,
  maturity_date date not null,
  loan_status text not null default 'Active' check (loan_status in ('Active', 'Closed', 'Overdue', 'Restructured', 'Defaulted')),
  remarks text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. EMI REPAYMENT SCHEDULES (Amortization Schedule)
create table if not exists public.loan_repayment_schedules (
  id uuid primary key default gen_random_uuid(),
  loan_id uuid not null references public.loans(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete restrict,
  installment_number integer not null check (installment_number > 0),
  due_date date not null,
  opening_balance numeric(14,2) not null,
  principal_amount numeric(14,2) not null,
  interest_amount numeric(14,2) not null,
  total_installment numeric(14,2) not null,
  closing_balance numeric(14,2) not null,
  paid_amount numeric(14,2) not null default 0,
  paid_date date,
  status text not null default 'Pending' check (status in ('Pending', 'Paid', 'Partially Paid', 'Overdue')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_loan_installment unique (loan_id, installment_number)
);

-- 3. MANUAL REPAYMENT TRANSACTIONS LEDGER
create table if not exists public.loan_repayments (
  id uuid primary key default gen_random_uuid(),
  receipt_number text not null unique default ('REC-' || lpad(nextval('public.receipt_code_seq')::text, 6, '0')),
  loan_id uuid not null references public.loans(id) on delete restrict,
  schedule_id uuid references public.loan_repayment_schedules(id) on delete set null,
  customer_id uuid not null references public.customers(id) on delete restrict,
  payment_date date not null default current_date,
  amount_paid numeric(14,2) not null check (amount_paid > 0),
  principal_portion numeric(14,2) not null default 0,
  interest_portion numeric(14,2) not null default 0,
  payment_method text not null default 'Cash' check (payment_method in ('Cash', 'Bank Transfer (NEFT/RTGS)', 'UPI', 'Cheque', 'Demand Draft')),
  reference_number text,
  notes text,
  collected_by uuid references public.employees(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

-- Indexes for performance
create index if not exists loans_customer_idx on public.loans(customer_id);
create index if not exists loans_status_idx on public.loans(loan_status);
create index if not exists schedules_loan_idx on public.loan_repayment_schedules(loan_id);
create index if not exists schedules_due_date_idx on public.loan_repayment_schedules(due_date);
create index if not exists repayments_loan_idx on public.loan_repayments(loan_id);
create index if not exists repayments_customer_idx on public.loan_repayments(customer_id);

-- Row-Level Security (RLS)
alter table public.loans enable row level security;
alter table public.loan_repayment_schedules enable row level security;
alter table public.loan_repayments enable row level security;

-- Policies for loans
drop policy if exists loans_read on public.loans;
create policy loans_read on public.loans for select to authenticated
  using (public.finance_crm_customer_visible(customer_id));

drop policy if exists loans_insert on public.loans;
create policy loans_insert on public.loans for insert to authenticated
  with check (
    public.finance_crm_current_role() in ('Admin', 'Manager', 'Employee')
    and public.finance_crm_customer_visible(customer_id)
  );

drop policy if exists loans_update on public.loans;
create policy loans_update on public.loans for update to authenticated
  using (public.finance_crm_customer_visible(customer_id))
  with check (public.finance_crm_customer_visible(customer_id));

drop policy if exists loans_admin_delete on public.loans;
create policy loans_admin_delete on public.loans for delete to authenticated
  using (public.finance_crm_current_role() = 'Admin');

-- Policies for repayment schedules
drop policy if exists schedules_read on public.loan_repayment_schedules;
create policy schedules_read on public.loan_repayment_schedules for select to authenticated
  using (public.finance_crm_customer_visible(customer_id));

drop policy if exists schedules_insert on public.loan_repayment_schedules;
create policy schedules_insert on public.loan_repayment_schedules for insert to authenticated
  with check (
    public.finance_crm_current_role() in ('Admin', 'Manager', 'Employee')
    and public.finance_crm_customer_visible(customer_id)
  );

drop policy if exists schedules_update on public.loan_repayment_schedules;
create policy schedules_update on public.loan_repayment_schedules for update to authenticated
  using (public.finance_crm_customer_visible(customer_id))
  with check (public.finance_crm_customer_visible(customer_id));

-- Policies for repayments ledger
drop policy if exists repayments_read on public.loan_repayments;
create policy repayments_read on public.loan_repayments for select to authenticated
  using (public.finance_crm_customer_visible(customer_id));

drop policy if exists repayments_insert on public.loan_repayments;
create policy repayments_insert on public.loan_repayments for insert to authenticated
  with check (
    public.finance_crm_current_role() in ('Admin', 'Manager', 'Employee')
    and public.finance_crm_customer_visible(customer_id)
  );

-- Grants
grant all on public.loans to authenticated;
grant all on public.loan_repayment_schedules to authenticated;
grant all on public.loan_repayments to authenticated;
grant usage on sequence public.loan_code_seq to authenticated;
grant usage on sequence public.receipt_code_seq to authenticated;
