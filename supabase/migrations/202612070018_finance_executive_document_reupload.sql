create or replace function public.finance_crm_is_finance_executive()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
  select exists (
    select 1
    from public.employees e
    where e.auth_user_id = auth.uid()
      and e.department = 'Finance Operations'
      and e.designation = 'Finance Executive'
      and e.role = 'Employee'
      and e.account_status = 'Active'
  )
$$;

create or replace function public.finance_crm_can_manage_storage_path(p_path text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.customer_documents d
    where d.storage_path = p_path
      and d.deleted_at is null
      and public.finance_crm_customer_visible(d.customer_id)
      and (
        public.finance_crm_current_role() in ('Admin','Manager')
        or (public.finance_crm_current_role() = 'Employee' and d.uploaded_by = auth.uid())
        or public.finance_crm_is_finance_executive()
      )
  )
$$;

drop policy if exists documents_update on public.customer_documents;
create policy documents_update on public.customer_documents for update to authenticated
  using (
    deleted_at is null
    and (
      (
        public.finance_crm_customer_visible(customer_id)
        and (
          public.finance_crm_current_role() in ('Admin','Manager')
          or (public.finance_crm_current_role() = 'Employee' and uploaded_by = auth.uid())
          or public.finance_crm_is_finance_executive()
        )
      )
      or reviewer_user_id = auth.uid()
    )
  )
  with check (
    (
      public.finance_crm_customer_visible(customer_id)
      and (
        public.finance_crm_current_role() in ('Admin','Manager')
        or (public.finance_crm_current_role() = 'Employee' and uploaded_by = auth.uid())
        or public.finance_crm_is_finance_executive()
      )
    )
    or reviewer_user_id = auth.uid()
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
    if new.verification_status::text <> 'Pending Verification'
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
    if new.verification_status::text <> 'Pending Verification'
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
    if old.verification_status::text not in ('Pending Verification', 'Under Review')
       or new.verification_status::text = 'Pending Verification' then
      raise exception 'Only pending or in-review documents can be updated by their assigned reviewer.';
    end;
    if new.verification_status::text in ('Rejected', 'Resubmission Required')
       and nullif(btrim(new.rejection_reason), '') is null then
      raise exception 'A reason is required when rejecting or requesting re-upload.'
        using errcode = '23514';
    end if;
  end if;

  if v_current_role = 'Document Reviewer'
     and (to_jsonb(new) - array['verification_status','verified_by','verification_date','rejection_reason','review_notes','updated_at'])
       is distinct from
       (to_jsonb(old) - array['verification_status','verified_by','verification_date','rejection_reason','review_notes','updated_at']) then
    raise exception 'Document reviewers may only update verification fields.';
  end if;

  if v_current_role = 'Employee'
     and (old.uploaded_by = auth.uid() or public.finance_crm_is_finance_executive())
     and (to_jsonb(new) - array['is_current','replaced_by','deleted_at','updated_at'])
       is distinct from
       (to_jsonb(old) - array['is_current','replaced_by','deleted_at','updated_at']) then
    raise exception 'Employees may only replace or retire documents they are authorized to manage.';
  end if;

  return new;
end;
$$;
