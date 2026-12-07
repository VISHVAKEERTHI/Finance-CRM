create or replace function public.finance_crm_required_identity_documents_verified(
  p_customer_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
  select
    exists (
      select 1
      from public.customer_documents d
      where d.customer_id = p_customer_id
        and d.document_type = 'Aadhaar Card'::public.document_type
        and d.deleted_at is null
        and d.is_current
        and d.verification_status = 'Verified'::public.document_status
        and d.reviewer_user_id is not null
        and d.verified_by = d.reviewer_user_id
    )
    and exists (
      select 1
      from public.customer_documents d
      where d.customer_id = p_customer_id
        and d.document_type = 'PAN Card'::public.document_type
        and d.deleted_at is null
        and d.is_current
        and d.verification_status = 'Verified'::public.document_status
        and d.reviewer_user_id is not null
        and d.verified_by = d.reviewer_user_id
    )
$$;

create or replace function public.finance_crm_customer_documents_reviewed(
  p_customer_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
  select public.finance_crm_required_identity_documents_verified(p_customer_id)
    and not exists (
      select 1
      from public.customer_documents d
      where d.customer_id = p_customer_id
        and d.deleted_at is null
        and d.is_current
        and (
          d.reviewer_user_id is null
          or d.verification_status <> 'Verified'::public.document_status
          or d.verified_by is distinct from d.reviewer_user_id
        )
    )
$$;

revoke all on function public.finance_crm_required_identity_documents_verified(uuid) from public, anon, authenticated;
revoke all on function public.finance_crm_customer_documents_reviewed(uuid) from public, anon, authenticated;

create or replace function public.finance_crm_is_document_reviewer(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
  select exists (
    select 1
    from public.profiles p
    join public.employees e on e.auth_user_id = p.id
    where p.id = p_user_id
      and p.role = 'Document Reviewer'
      and p.account_status = 'Active'
      and e.role = 'Document Reviewer'
      and e.account_status = 'Active'
  )
$$;

drop policy if exists documents_insert on public.customer_documents;
create policy documents_insert on public.customer_documents for insert to authenticated
  with check (
    public.finance_crm_current_role() in ('Admin', 'Manager', 'Employee')
    and public.finance_crm_customer_visible(customer_id)
    and reviewer_user_id is not null
    and public.finance_crm_is_document_reviewer(reviewer_user_id)
  );

create or replace function public.finance_crm_protect_document_update()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
declare
  v_current_role text;
  review_fields_changed boolean;
begin
  v_current_role := public.finance_crm_current_role();

  if tg_op = 'INSERT' then
    if auth.uid() is null or new.uploaded_by is distinct from auth.uid() then
      raise exception 'An authenticated uploader is required.'
        using errcode = '42501';
    end if;
    if new.reviewer_user_id is null
       or not public.finance_crm_is_document_reviewer(new.reviewer_user_id) then
      raise exception 'Assign an active Document Reviewer before uploading.'
        using errcode = '23514';
    end if;
    if new.verification_status is distinct from 'Pending Verification'::public.document_status
       or new.verified_by is not null
       or new.verification_date is not null then
      raise exception 'New documents must be submitted for review before verification.'
        using errcode = '23514';
    end if;
    return new;
  end if;

  review_fields_changed :=
    new.verification_status is distinct from old.verification_status
    or new.verified_by is distinct from old.verified_by
    or new.verification_date is distinct from old.verification_date
    or new.rejection_reason is distinct from old.rejection_reason
    or new.review_notes is distinct from old.review_notes;

  if new.reviewer_user_id is distinct from old.reviewer_user_id then
    if v_current_role is null
       or v_current_role not in ('Admin', 'Manager')
       or new.reviewer_user_id is null
       or not public.finance_crm_is_document_reviewer(new.reviewer_user_id) then
      raise exception 'Only an Admin or Manager may assign an active Document Reviewer.'
        using errcode = '42501';
    end if;
    if new.verification_status is distinct from 'Pending Verification'::public.document_status
       or new.verified_by is not null
       or new.verification_date is not null
       or new.rejection_reason is not null
       or new.review_notes is not null then
      raise exception 'Reassigning a reviewer resets the document to pending review.'
        using errcode = '23514';
    end if;
  elsif review_fields_changed then
    if v_current_role is distinct from 'Document Reviewer'
       or auth.uid() is distinct from old.reviewer_user_id
       or not public.finance_crm_is_document_reviewer(auth.uid())
       or new.verified_by is distinct from auth.uid() then
      raise exception 'Only the assigned Document Reviewer may review this document.'
        using errcode = '42501';
    end if;
  end if;

  if v_current_role = 'Document Reviewer'
     and (to_jsonb(new) - array['verification_status','verified_by','verification_date','rejection_reason','review_notes','updated_at'])
       is distinct from
       (to_jsonb(old) - array['verification_status','verified_by','verification_date','rejection_reason','review_notes','updated_at']) then
    raise exception 'Document reviewers may only update verification fields.';
  end if;

  if v_current_role = 'Employee' and old.uploaded_by = auth.uid()
     and (to_jsonb(new) - array['is_current','replaced_by','deleted_at','updated_at'])
       is distinct from
       (to_jsonb(old) - array['is_current','replaced_by','deleted_at','updated_at']) then
    raise exception 'Employees may only replace or retire documents they uploaded.';
  end if;

  return new;
end;
$$;

drop trigger if exists finance_crm_protect_document_update on public.customer_documents;
create trigger finance_crm_protect_document_update
  before insert or update on public.customer_documents
  for each row execute function public.finance_crm_protect_document_update();

create or replace function public.finance_crm_list_reviewer_document_customers()
returns table(customer_id uuid, full_name text, customer_code text)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
begin
  if auth.uid() is null or public.finance_crm_current_role() is distinct from 'Document Reviewer' then
    raise exception 'An authenticated Document Reviewer is required.'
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

revoke all on function public.finance_crm_list_reviewer_document_customers() from public, anon;
grant execute on function public.finance_crm_list_reviewer_document_customers() to authenticated;

create or replace function public.finance_crm_list_active_document_reviewers()
returns table(auth_user_id uuid, full_name text)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
begin
  if auth.uid() is null
     or public.finance_crm_current_role() is null
     or public.finance_crm_current_role() not in ('Admin', 'Manager', 'Employee') then
    raise exception 'An authenticated finance team member is required.'
      using errcode = '42501';
  end if;

  return query
  select e.auth_user_id, e.full_name
  from public.employees e
  join public.profiles p on p.id = e.auth_user_id
  where e.role = 'Document Reviewer'
    and e.account_status = 'Active'
    and p.role = 'Document Reviewer'
    and p.account_status = 'Active'
    and e.auth_user_id is not null
  order by e.full_name;
end;
$$;

revoke all on function public.finance_crm_list_active_document_reviewers() from public, anon, authenticated;
grant execute on function public.finance_crm_list_active_document_reviewers() to authenticated;

create or replace function public.finance_crm_customer_documents_reviewed_for_approval()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
begin
  if new.application_status = 'Approved'::public.application_status then
    if auth.uid() is null
       or public.finance_crm_current_role() is null
       or public.finance_crm_current_role() not in ('Admin', 'Manager', 'Employee') then
      raise exception 'An authenticated finance team member is required to approve an application.'
        using errcode = '42501';
    end if;
    if not public.finance_crm_customer_documents_reviewed(new.customer_id) then
      raise exception 'Aadhaar and PAN must be verified by their assigned reviewer, and all current customer documents must be verified before approval.'
        using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists finance_crm_application_documents_before_insert on public.finance_applications;
create trigger finance_crm_application_documents_before_insert
  before insert on public.finance_applications
  for each row execute function public.finance_crm_customer_documents_reviewed_for_approval();

drop trigger if exists finance_crm_application_documents_before_update on public.finance_applications;
create trigger finance_crm_application_documents_before_update
  before update of customer_id, application_status on public.finance_applications
  for each row execute function public.finance_crm_customer_documents_reviewed_for_approval();

create or replace function public.finance_crm_recheck_approved_applications(
  p_customer_id uuid
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
begin
  update public.finance_applications a
  set application_status = case
    when public.finance_crm_required_identity_documents_verified(a.customer_id)
      then 'Under Review'::public.application_status
    else 'Documents Pending'::public.application_status
  end
  where a.customer_id = p_customer_id
    and a.application_status = 'Approved'::public.application_status
    and not public.finance_crm_customer_documents_reviewed(a.customer_id);
end;
$$;

create or replace function public.finance_crm_recheck_documents_after_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
begin
  if tg_op = 'DELETE' then
    perform public.finance_crm_recheck_approved_applications(old.customer_id);
    return old;
  end if;

  if tg_op = 'UPDATE' and old.customer_id is distinct from new.customer_id then
    perform public.finance_crm_recheck_approved_applications(old.customer_id);
  end if;
  perform public.finance_crm_recheck_approved_applications(new.customer_id);
  return new;
end;
$$;

drop trigger if exists finance_crm_documents_recheck_applications on public.customer_documents;
create trigger finance_crm_documents_recheck_applications
  after insert or update or delete on public.customer_documents
  for each row execute function public.finance_crm_recheck_documents_after_change();

update public.finance_applications a
set application_status = case
  when public.finance_crm_required_identity_documents_verified(a.customer_id)
    then 'Under Review'::public.application_status
  else 'Documents Pending'::public.application_status
end
where a.application_status = 'Approved'::public.application_status
  and not public.finance_crm_customer_documents_reviewed(a.customer_id);

create or replace function public.finance_crm_require_reviewed_documents_for_loan()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
declare
  application_status public.application_status;
begin
  if auth.uid() is null
     or public.finance_crm_current_role() is null
     or public.finance_crm_current_role() not in ('Admin', 'Manager', 'Employee') then
    raise exception 'An authenticated finance team member is required to create a loan.'
      using errcode = '42501';
  end if;

  if not public.finance_crm_customer_documents_reviewed(new.customer_id) then
    raise exception 'Loan creation is blocked until Aadhaar, PAN, and all current customer documents are verified by their assigned reviewers.'
      using errcode = '23514';
  end if;

  if new.application_id is not null then
    select a.application_status
    into application_status
    from public.finance_applications a
    where a.id = new.application_id
      and a.customer_id = new.customer_id;

    if not found or application_status is distinct from 'Approved'::public.application_status then
      raise exception 'The loan must reference an approved application for the selected customer.'
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists finance_crm_loan_documents_before_insert on public.loans;
create trigger finance_crm_loan_documents_before_insert
  before insert on public.loans
  for each row execute function public.finance_crm_require_reviewed_documents_for_loan();

drop trigger if exists finance_crm_loan_documents_before_update on public.loans;
create trigger finance_crm_loan_documents_before_update
  before update of customer_id, application_id on public.loans
  for each row execute function public.finance_crm_require_reviewed_documents_for_loan();

revoke all on function public.finance_crm_protect_document_update() from public, anon, authenticated;
revoke all on function public.finance_crm_customer_documents_reviewed_for_approval() from public, anon, authenticated;
revoke all on function public.finance_crm_recheck_approved_applications(uuid) from public, anon, authenticated;
revoke all on function public.finance_crm_recheck_documents_after_change() from public, anon, authenticated;
revoke all on function public.finance_crm_require_reviewed_documents_for_loan() from public, anon, authenticated;
