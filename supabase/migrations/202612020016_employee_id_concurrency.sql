create unique index if not exists employees_staff_identifier_unique_idx
  on public.employees ((coalesce(employee_code, admin_code)))
  where employee_code is not null or admin_code is not null;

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

  delete from public.employee_id_reservations
  where expires_at <= now();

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
