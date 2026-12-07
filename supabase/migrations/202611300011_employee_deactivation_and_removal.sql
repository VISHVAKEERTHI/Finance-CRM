create or replace function public.finance_crm_current_role()
returns public.app_role
language sql
stable
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
  select p.role
  from public.profiles p
  where p.id = auth.uid()
    and p.account_status = 'Active'
    and not exists (
      select 1
      from public.employees e
      where e.auth_user_id = p.id
        and e.account_status is distinct from 'Active'
    )
$$;

create or replace function public.finance_crm_can_access_document(p_document_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
  select exists (
    select 1
    from public.customer_documents d
    where d.id = p_document_id
      and (
        public.finance_crm_customer_visible(d.customer_id)
        or (
          d.reviewer_user_id = auth.uid()
          and public.finance_crm_is_document_reviewer(auth.uid())
        )
      )
  )
$$;

create or replace function public.finance_crm_can_read_storage_path(p_path text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
  select exists (
    select 1
    from public.customer_documents d
    where d.storage_path = p_path
      and d.deleted_at is null
      and (
        public.finance_crm_customer_visible(d.customer_id)
        or (
          d.reviewer_user_id = auth.uid()
          and public.finance_crm_is_document_reviewer(auth.uid())
        )
      )
  )
$$;

drop policy if exists documents_read on public.customer_documents;
create policy documents_read on public.customer_documents for select to authenticated
  using (
    deleted_at is null
    and (
      public.finance_crm_customer_visible(customer_id)
      or (
        reviewer_user_id = auth.uid()
        and public.finance_crm_is_document_reviewer(auth.uid())
      )
    )
  );

drop policy if exists documents_update on public.customer_documents;
create policy documents_update on public.customer_documents for update to authenticated
  using (
    deleted_at is null
    and (
      (
        public.finance_crm_customer_visible(customer_id)
        and (
          public.finance_crm_current_role() in ('Admin', 'Manager')
          or (public.finance_crm_current_role() = 'Employee' and uploaded_by = auth.uid())
        )
      )
      or (
        reviewer_user_id = auth.uid()
        and public.finance_crm_is_document_reviewer(auth.uid())
      )
    )
  )
  with check (
    (
      public.finance_crm_customer_visible(customer_id)
      and (
        public.finance_crm_current_role() in ('Admin', 'Manager')
        or (public.finance_crm_current_role() = 'Employee' and uploaded_by = auth.uid())
      )
    )
    or (
      reviewer_user_id = auth.uid()
      and public.finance_crm_is_document_reviewer(auth.uid())
    )
  );

create or replace function public.finance_crm_list_reviewer_document_customers()
returns table(customer_id uuid, full_name text, customer_code text)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
begin
  if auth.uid() is null or not public.finance_crm_is_document_reviewer(auth.uid()) then
    raise exception 'An active Document Reviewer is required.'
      using errcode = '42501';
  end if;

  return query
  select distinct c.id, c.full_name, c.customer_code
  from public.customers c
  join public.customer_documents d on d.customer_id = c.id
  where d.reviewer_user_id = auth.uid()
    and d.deleted_at is null
    and d.is_current;
end;
$$;

create or replace function public.finance_crm_delete_employee(p_employee_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
declare
  v_employee public.employees%rowtype;
begin
  if auth.uid() is null or public.finance_crm_current_role() is distinct from 'Admin' then
    raise exception 'Only an active Admin may permanently remove employees.'
      using errcode = '42501';
  end if;

  select *
  into v_employee
  from public.employees
  where id = p_employee_id
  for update;

  if not found then
    raise exception 'Employee not found.'
      using errcode = 'P0002';
  end if;

  if v_employee.role = 'Admin' then
    raise exception 'Admin employee records cannot be permanently removed.'
      using errcode = '42501';
  end if;

  if v_employee.auth_user_id is not null then
    update public.profiles
    set role = 'Employee',
        account_status = 'Inactive'
    where id = v_employee.auth_user_id;
  end if;

  delete from public.employees
  where id = v_employee.id;
end;
$$;

revoke all on function public.finance_crm_delete_employee(uuid) from public, anon, authenticated;
grant execute on function public.finance_crm_delete_employee(uuid) to authenticated;
