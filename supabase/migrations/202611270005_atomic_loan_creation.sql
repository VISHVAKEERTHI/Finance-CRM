-- Atomic loan account + amortization schedule creation.
-- Apply only after migrations 001 through 004 have been reviewed and applied.

create or replace function public.finance_crm_create_loan_with_schedule(
  p_loan jsonb,
  p_schedule jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_loan_id uuid;
  v_customer_id uuid;
  v_application_id uuid;
  v_assigned_employee_id uuid;
  v_principal numeric(14,2);
  v_total_interest numeric(14,2);
  v_total_repayable numeric(14,2);
  v_tenure integer;
  v_schedule_principal numeric(14,2);
  v_schedule_interest numeric(14,2);
  v_schedule_count integer;
  v_schedule_total numeric(14,2);
begin
  if auth.uid() is null then raise exception 'Authentication is required to create a loan.'; end if;
  if public.finance_crm_current_role() not in ('Admin', 'Manager', 'Employee') then
    raise exception 'Your CRM role cannot create loans.';
  end if;
  if jsonb_typeof(p_loan) <> 'object' or jsonb_typeof(p_schedule) <> 'array' then
    raise exception 'Invalid loan or schedule payload.';
  end if;

  v_customer_id := (p_loan->>'customer_id')::uuid;
  v_application_id := nullif(p_loan->>'application_id', '')::uuid;
  v_principal := round((p_loan->>'principal_amount')::numeric, 2);
  v_total_interest := round((p_loan->>'total_interest')::numeric, 2);
  v_total_repayable := round((p_loan->>'total_repayable')::numeric, 2);
  v_tenure := (p_loan->>'tenure_months')::integer;
  v_schedule_count := jsonb_array_length(p_schedule);

  select c.assigned_employee_id into v_assigned_employee_id
  from public.customers c where c.id = v_customer_id;
  if not found or not public.finance_crm_customer_visible(v_customer_id) then
    raise exception 'You are not authorized to create a loan for this customer.';
  end if;
  if v_principal <= 0 or v_total_interest < 0 or v_total_repayable <> v_principal + v_total_interest then
    raise exception 'Loan principal, interest and total repayable are inconsistent.';
  end if;
  if v_tenure <= 0 or v_schedule_count <> v_tenure then
    raise exception 'The schedule must contain exactly one installment per loan month.';
  end if;
  if (p_loan->>'interest_type') not in ('Flat', 'Reducing Balance') then
    raise exception 'Unsupported interest calculation method.';
  end if;
  if (p_loan->>'interest_rate')::numeric < 0 or (p_loan->>'emi_amount')::numeric <= 0 then
    raise exception 'Interest rate and EMI values are invalid.';
  end if;
  if (p_loan->>'first_emi_date')::date <= (p_loan->>'disbursement_date')::date then
    raise exception 'The first EMI date must be after the disbursement date.';
  end if;
  if (p_loan->>'maturity_date')::date < (p_loan->>'first_emi_date')::date then
    raise exception 'Maturity date cannot be before the first EMI date.';
  end if;
  if v_application_id is not null then
    perform 1 from public.finance_applications a
    where a.id = v_application_id and a.customer_id = v_customer_id
      and a.application_status = 'Approved'
    for update;
    if not found then raise exception 'Select an approved application belonging to this customer.'; end if;
  end if;

  select round(coalesce(sum((x->>'principal_amount')::numeric), 0), 2),
         round(coalesce(sum((x->>'interest_amount')::numeric), 0), 2),
         round(coalesce(sum((x->>'total_installment')::numeric), 0), 2)
    into v_schedule_principal, v_schedule_interest, v_schedule_total
  from jsonb_array_elements(p_schedule) x;
  if v_schedule_principal <> v_principal or v_schedule_interest <> v_total_interest
     or v_schedule_total <> v_total_repayable then
    raise exception 'Schedule principal/interest totals do not match the loan terms.';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_schedule) x
    where (x->>'installment_number') is null
       or (x->>'due_date') is null
       or (x->>'principal_amount')::numeric < 0
       or (x->>'interest_amount')::numeric < 0
       or (x->>'installment_number')::integer < 1
       or (x->>'installment_number')::integer > v_tenure
       or (x->>'opening_balance')::numeric < 0
       or (x->>'closing_balance')::numeric < 0
       or (x->>'principal_amount')::numeric < 0
       or (x->>'interest_amount')::numeric < 0
       or round((x->>'total_installment')::numeric, 2) <>
          round((x->>'principal_amount')::numeric + (x->>'interest_amount')::numeric, 2)
  ) then raise exception 'One or more schedule installments contain invalid values.'; end if;
  if (select count(distinct (x->>'installment_number')::integer) from jsonb_array_elements(p_schedule) x) <> v_tenure then
    raise exception 'Installment numbers must be unique and complete.';
  end if;

  insert into public.loans (
    customer_id, application_id, assigned_employee_id, principal_amount,
    interest_rate, interest_type, tenure_months, emi_amount, total_interest,
    total_repayable, total_principal_paid, total_interest_paid, outstanding_balance,
    disbursement_date, first_emi_date, maturity_date, loan_status, remarks, created_by
  ) values (
    v_customer_id, v_application_id,
    v_assigned_employee_id,
    v_principal, (p_loan->>'interest_rate')::numeric, p_loan->>'interest_type',
    v_tenure, (p_loan->>'emi_amount')::numeric, v_total_interest, v_total_repayable,
    0, 0, v_total_repayable,
    (p_loan->>'disbursement_date')::date, (p_loan->>'first_emi_date')::date,
    (p_loan->>'maturity_date')::date, 'Active', p_loan->>'remarks', auth.uid()
  ) returning id into v_loan_id;

  insert into public.loan_repayment_schedules (
    loan_id, customer_id, installment_number, due_date, opening_balance,
    principal_amount, interest_amount, total_installment, closing_balance,
    paid_amount, status
  )
  select v_loan_id, v_customer_id,
         (x->>'installment_number')::integer, (x->>'due_date')::date,
         (x->>'opening_balance')::numeric, (x->>'principal_amount')::numeric,
         (x->>'interest_amount')::numeric, (x->>'total_installment')::numeric,
         (x->>'closing_balance')::numeric, 0, 'Pending'
  from jsonb_array_elements(p_schedule) x
  order by (x->>'installment_number')::integer;

  return v_loan_id;
end;
$$;

revoke all on function public.finance_crm_create_loan_with_schedule(jsonb, jsonb) from public, anon;
grant execute on function public.finance_crm_create_loan_with_schedule(jsonb, jsonb) to authenticated;

-- Browser clients must use the validated transactional function for loan creation.
revoke insert, update, delete on public.loans from authenticated;
revoke insert, update, delete on public.loan_repayment_schedules from authenticated;
grant select on public.loans to authenticated;
grant select on public.loan_repayment_schedules to authenticated;
