-- Atomic repayment posting. This migration is local until explicitly applied.
-- It validates the allocation and updates the receipt ledger, installment and
-- loan balances in one PostgreSQL transaction.

create or replace function public.finance_crm_record_loan_repayment(
  p_loan_id uuid,
  p_schedule_id uuid,
  p_customer_id uuid,
  p_payment_date date,
  p_amount_paid numeric,
  p_principal_portion numeric,
  p_interest_portion numeric,
  p_payment_method text,
  p_reference_number text default null,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_loan public.loans%rowtype;
  v_schedule public.loan_repayment_schedules%rowtype;
  v_repayment_id uuid;
  v_schedule_paid numeric(14,2);
  v_schedule_principal_paid numeric(14,2);
  v_schedule_interest_paid numeric(14,2);
  v_new_principal_paid numeric(14,2);
  v_new_interest_paid numeric(14,2);
  v_new_outstanding numeric(14,2);
  v_new_schedule_paid numeric(14,2);
  v_new_status text;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required to record a repayment.';
  end if;
  if public.finance_crm_current_role() not in ('Admin', 'Manager', 'Employee') then
    raise exception 'Your CRM role cannot record repayments.';
  end if;
  if p_amount_paid is null or p_amount_paid <= 0
     or p_principal_portion is null or p_principal_portion < 0
     or p_interest_portion is null or p_interest_portion < 0 then
    raise exception 'Enter a positive payment and non-negative principal/interest allocations.';
  end if;
  if round(p_principal_portion + p_interest_portion, 2) <> round(p_amount_paid, 2) then
    raise exception 'Principal and interest portions must add up to the payment amount.';
  end if;
  if p_payment_method not in ('Cash', 'Bank Transfer (NEFT/RTGS)', 'UPI', 'Cheque', 'Demand Draft') then
    raise exception 'Unsupported repayment method.';
  end if;

  select * into v_loan
  from public.loans
  where id = p_loan_id
  for update;
  if not found then raise exception 'Loan not found.'; end if;
  if v_loan.customer_id <> p_customer_id then
    raise exception 'Customer does not match this loan.';
  end if;
  if not public.finance_crm_customer_visible(v_loan.customer_id) then
    raise exception 'You are not authorized to access this customer loan.';
  end if;
  if v_loan.loan_status = 'Closed' then raise exception 'This loan is already closed.'; end if;

  if p_principal_portion > v_loan.principal_amount - v_loan.total_principal_paid
     or p_interest_portion > v_loan.total_interest - v_loan.total_interest_paid then
    raise exception 'The repayment allocation exceeds the remaining principal or interest.';
  end if;

  if p_schedule_id is not null then
    select * into v_schedule
    from public.loan_repayment_schedules
    where id = p_schedule_id and loan_id = p_loan_id and customer_id = p_customer_id
    for update;
    if not found then raise exception 'The selected installment does not belong to this loan.'; end if;

    select coalesce(sum(amount_paid), 0),
           coalesce(sum(principal_portion), 0),
           coalesce(sum(interest_portion), 0)
      into v_schedule_paid, v_schedule_principal_paid, v_schedule_interest_paid
    from public.loan_repayments
    where schedule_id = p_schedule_id;

    if p_amount_paid > v_schedule.total_installment - v_schedule_paid then
      raise exception 'Payment exceeds the remaining amount due for this installment.';
    end if;
    if p_principal_portion > v_schedule.principal_amount - v_schedule_principal_paid
       or p_interest_portion > v_schedule.interest_amount - v_schedule_interest_paid then
      raise exception 'Principal or interest allocation exceeds the remaining installment component.';
    end if;
  end if;

  insert into public.loan_repayments (
    loan_id, schedule_id, customer_id, payment_date, amount_paid,
    principal_portion, interest_portion, payment_method,
    reference_number, notes, collected_by, created_by
  ) values (
    p_loan_id, p_schedule_id, p_customer_id, p_payment_date, round(p_amount_paid, 2),
    round(p_principal_portion, 2), round(p_interest_portion, 2), p_payment_method,
    nullif(trim(p_reference_number), ''), nullif(trim(p_notes), ''),
    public.finance_crm_current_employee_id(), auth.uid()
  ) returning id into v_repayment_id;

  if p_schedule_id is not null then
    v_new_schedule_paid := v_schedule_paid + round(p_amount_paid, 2);
    update public.loan_repayment_schedules
    set paid_amount = v_new_schedule_paid,
        paid_date = case when v_new_schedule_paid >= total_installment then p_payment_date else null end,
        status = case
          when v_new_schedule_paid >= total_installment then 'Paid'
          when v_schedule.due_date < current_date then 'Overdue'
          else 'Partially Paid'
        end
    where id = p_schedule_id;
  end if;

  v_new_principal_paid := v_loan.total_principal_paid + round(p_principal_portion, 2);
  v_new_interest_paid := v_loan.total_interest_paid + round(p_interest_portion, 2);
  v_new_outstanding := greatest(0, v_loan.total_repayable - v_new_principal_paid - v_new_interest_paid);

  select case when exists (
    select 1 from public.loan_repayment_schedules s
    where s.loan_id = p_loan_id and s.status <> 'Paid' and s.due_date < current_date
      and (s.id <> coalesce(p_schedule_id, '00000000-0000-0000-0000-000000000000'::uuid)
           or v_new_schedule_paid < s.total_installment)
  ) then 'Overdue' else 'Active' end into v_new_status;
  if v_new_outstanding <= 0 then v_new_status := 'Closed'; end if;

  update public.loans
  set total_principal_paid = v_new_principal_paid,
      total_interest_paid = v_new_interest_paid,
      outstanding_balance = v_new_outstanding,
      loan_status = v_new_status
  where id = p_loan_id;

  return v_repayment_id;
end;
$$;

revoke all on function public.finance_crm_record_loan_repayment(uuid, uuid, uuid, date, numeric, numeric, numeric, text, text, text) from public, anon;
grant execute on function public.finance_crm_record_loan_repayment(uuid, uuid, uuid, date, numeric, numeric, numeric, text, text, text) to authenticated;

-- Prevent browser clients from bypassing the atomic repayment function.
revoke insert on public.loan_repayments from authenticated;
revoke update on public.loans from authenticated;
revoke update on public.loan_repayment_schedules from authenticated;

-- Keep ordinary application inserts needed for loan disbursement/schedule creation.
grant insert, select on public.loans to authenticated;
grant insert, select on public.loan_repayment_schedules to authenticated;
grant select on public.loan_repayments to authenticated;

-- Keep updated_at current on loan and installment records.
drop trigger if exists finance_crm_loans_updated_at on public.loans;
create trigger finance_crm_loans_updated_at
before update on public.loans
for each row execute function public.finance_crm_set_updated_at();

drop trigger if exists finance_crm_loan_schedules_updated_at on public.loan_repayment_schedules;
create trigger finance_crm_loan_schedules_updated_at
before update on public.loan_repayment_schedules
for each row execute function public.finance_crm_set_updated_at();
