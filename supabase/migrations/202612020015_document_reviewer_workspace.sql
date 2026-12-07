alter type public.document_type add value if not exists 'Passport';
alter type public.document_type add value if not exists 'Voter ID';
alter type public.document_type add value if not exists 'Driving Licence';
alter type public.document_type add value if not exists 'Business Proof';
alter type public.document_status add value if not exists 'Under Review';

alter table public.customer_documents
  add column if not exists expiry_date date;

alter table public.document_verification_history
  add column if not exists reviewer_user_id uuid references auth.users(id) on delete set null;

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
      raise exception 'Only pending or in-review documents can be updated by their assigned reviewer.'
        using errcode = '23514';
    end if;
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

  if v_current_role = 'Employee' and old.uploaded_by = auth.uid()
     and (to_jsonb(new) - array['is_current','replaced_by','deleted_at','updated_at'])
       is distinct from
       (to_jsonb(old) - array['is_current','replaced_by','deleted_at','updated_at']) then
    raise exception 'Employees may only replace or retire documents they uploaded.';
  end if;

  return new;
end;
$$;

create or replace function public.finance_crm_record_verification()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
declare
  v_action text;
begin
  if tg_op = 'INSERT' then
    insert into public.document_verification_history (
      document_id, action, previous_status, new_status, performed_by,
      reviewer_user_id, rejection_reason, review_notes
    ) values (
      new.id, 'Uploaded', null, new.verification_status, new.uploaded_by,
      new.reviewer_user_id, new.rejection_reason, new.review_notes
    );
    return new;
  end if;

  if new.reviewer_user_id is distinct from old.reviewer_user_id then
    v_action := case
      when old.reviewer_user_id is null then 'Reviewer assigned'
      else 'Reviewer reassigned'
    end;
  elsif new.verification_status is distinct from old.verification_status
     or new.rejection_reason is distinct from old.rejection_reason
     or new.review_notes is distinct from old.review_notes then
    v_action := case new.verification_status::text
      when 'Under Review' then 'Review started'
      when 'Verified' then 'Approved'
      when 'Rejected' then 'Rejected'
      when 'Resubmission Required' then 'Re-upload requested'
      else 'Review updated'
    end;
  else
    return new;
  end if;

  insert into public.document_verification_history (
    document_id, action, previous_status, new_status, performed_by,
    reviewer_user_id, rejection_reason, review_notes
  ) values (
    new.id, v_action, old.verification_status, new.verification_status,
    auth.uid(), new.reviewer_user_id, new.rejection_reason, new.review_notes
  );
  return new;
end;
$$;

revoke insert, update, delete, truncate on public.document_verification_history from public, anon, authenticated;
grant select on public.document_verification_history to authenticated;

revoke all on function public.finance_crm_protect_document_update() from public, anon, authenticated;
revoke all on function public.finance_crm_record_verification() from public, anon, authenticated;
