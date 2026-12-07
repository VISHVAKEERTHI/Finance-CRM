do $$
declare
  target_employee_id uuid;
begin
  select id
  into target_employee_id
  from public.employees
  where lower(btrim(full_name)) = 'mithun'
    and department = 'Document Verification'
    and role = 'Document Reviewer'
    and employee_code = 'DOC-DVR-0002'
  for update;

  if target_employee_id is null then
    raise exception 'Could not uniquely identify Mithun with employee ID DOC-DVR-0002. No employee IDs were changed.';
  end if;

  if exists (
    select 1
    from public.employees
    where employee_code = 'DOC-DVR-0001'
  ) or exists (
    select 1
    from public.employee_id_reservations
    where generated_id = 'DOC-DVR-0001'
  ) then
    raise exception 'DOC-DVR-0001 is already assigned or reserved. No employee IDs were changed.';
  end if;
end;
$$;

drop trigger if exists finance_crm_employee_ids_immutable on public.employees;

update public.employees
set employee_code = 'DOC-DVR-0001'
where lower(btrim(full_name)) = 'mithun'
  and department = 'Document Verification'
  and role = 'Document Reviewer'
  and employee_code = 'DOC-DVR-0002';

create trigger finance_crm_employee_ids_immutable
before insert or update on public.employees
for each row
execute function public.finance_crm_assign_staff_id();
