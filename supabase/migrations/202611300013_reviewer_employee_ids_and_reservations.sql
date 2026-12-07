drop function if exists public.finance_crm_list_active_document_reviewers();

create function public.finance_crm_list_active_document_reviewers()
returns table(auth_user_id uuid, full_name text, employee_code text)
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
  select e.auth_user_id, e.full_name, e.employee_code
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

create or replace function public.finance_crm_reserve_employee_id(
  p_department text,
  p_role public.app_role
)
returns table(reservation_id uuid, generated_id text)
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
declare
  reserved_id text;
begin
  if auth.uid() is null or public.finance_crm_current_role() is distinct from 'Admin' then
    raise exception 'Only an authenticated Admin may reserve an employee ID.'
      using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(auth.uid()::text || ':' || p_department || ':' || p_role::text, 0)
  );

  select r.id, r.generated_id
  into reservation_id, reserved_id
  from public.employee_id_reservations r
  where r.auth_user_id = auth.uid()
    and r.department = p_department
    and r.role = p_role
    and r.consumed_at is null
  order by r.created_at, r.id
  limit 1
  for update;

  if found then
    update public.employee_id_reservations
    set expires_at = now() + interval '2 hours'
    where id = reservation_id;
    generated_id := reserved_id;
    return next;
    return;
  end if;

  reserved_id := public.finance_crm_next_staff_id(p_department, p_role);
  insert into public.employee_id_reservations (
    auth_user_id,
    department,
    role,
    generated_id,
    expires_at
  )
  values (
    auth.uid(),
    p_department,
    p_role,
    reserved_id,
    now() + interval '2 hours'
  )
  returning id into reservation_id;

  generated_id := reserved_id;
  return next;
end;
$$;

revoke all on function public.finance_crm_reserve_employee_id(text, public.app_role) from public, anon, authenticated;
grant execute on function public.finance_crm_reserve_employee_id(text, public.app_role) to authenticated;
