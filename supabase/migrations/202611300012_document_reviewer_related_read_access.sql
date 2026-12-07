create or replace function public.finance_crm_reviewer_customer_visible(p_customer_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
  select auth.uid() is not null
    and public.finance_crm_is_document_reviewer(auth.uid())
    and exists (
      select 1
      from public.customer_documents d
      where d.customer_id = p_customer_id
        and d.reviewer_user_id = auth.uid()
        and d.deleted_at is null
        and d.is_current
    )
$$;

revoke all on function public.finance_crm_reviewer_customer_visible(uuid) from public, anon;
grant execute on function public.finance_crm_reviewer_customer_visible(uuid) to authenticated;

drop policy if exists customers_reviewer_read on public.customers;
create policy customers_reviewer_read on public.customers for select to authenticated
  using (public.finance_crm_reviewer_customer_visible(id));

drop policy if exists applications_reviewer_read on public.finance_applications;
create policy applications_reviewer_read on public.finance_applications for select to authenticated
  using (public.finance_crm_reviewer_customer_visible(customer_id));

drop policy if exists loans_reviewer_read on public.loans;
create policy loans_reviewer_read on public.loans for select to authenticated
  using (public.finance_crm_reviewer_customer_visible(customer_id));

drop policy if exists schedules_reviewer_read on public.loan_repayment_schedules;
create policy schedules_reviewer_read on public.loan_repayment_schedules for select to authenticated
  using (public.finance_crm_reviewer_customer_visible(customer_id));

drop policy if exists repayments_reviewer_read on public.loan_repayments;
create policy repayments_reviewer_read on public.loan_repayments for select to authenticated
  using (public.finance_crm_reviewer_customer_visible(customer_id));
