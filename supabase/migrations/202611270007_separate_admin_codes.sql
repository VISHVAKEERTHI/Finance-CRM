create sequence if not exists public.admin_code_seq start with 1001 increment by 1;

alter table public.employees
  add column if not exists admin_code text,
  alter column employee_code drop not null,
  alter column employee_code drop default;

create unique index if not exists employees_admin_code_key
  on public.employees (admin_code)
  where admin_code is not null;

do $$
declare
  max_admin_number bigint;
begin
  select max(substring(admin_code from '^ADM-([0-9]+)$')::bigint)
  into max_admin_number
  from public.employees
  where admin_code ~ '^ADM-[0-9]+$';

  perform setval(
    'public.admin_code_seq',
    greatest(coalesce(max_admin_number, 1000), 1000),
    true
  );
end;
$$;

update public.employees
set admin_code = 'ADM-' || nextval('public.admin_code_seq')
where role = 'Admin' and admin_code is null;

update public.employees
set employee_code = null
where role = 'Admin';

update public.employees
set employee_code = 'EMP-' || nextval('public.employee_code_seq')
where role <> 'Admin' and employee_code is null;

do $$
declare
  max_employee_number bigint;
begin
  select max(substring(employee_code from '^EMP-([0-9]+)$')::bigint)
  into max_employee_number
  from public.employees
  where role <> 'Admin' and employee_code ~ '^EMP-[0-9]+$';

  perform setval(
    'public.employee_code_seq',
    greatest(coalesce(max_employee_number, 1000), 1000),
    true
  );
end;
$$;

create or replace function public.finance_crm_assign_staff_code()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.role = 'Admin' then
    new.employee_code := null;
    if new.admin_code is null then
      new.admin_code := 'ADM-' || nextval('public.admin_code_seq');
    end if;
  else
    new.admin_code := null;
    if new.employee_code is null then
      new.employee_code := 'EMP-' || nextval('public.employee_code_seq');
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists employees_assign_staff_code on public.employees;
create trigger employees_assign_staff_code
before insert or update of role, employee_code, admin_code
on public.employees
for each row
execute function public.finance_crm_assign_staff_code();

grant usage on sequence public.employee_code_seq to authenticated;
grant usage on sequence public.admin_code_seq to authenticated;
