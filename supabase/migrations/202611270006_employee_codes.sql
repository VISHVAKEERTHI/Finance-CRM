create sequence if not exists public.employee_code_seq start with 1001 increment by 1;

do $$
declare
  max_employee_number bigint;
begin
  select max(substring(employee_code from '^EMP-([0-9]+)$')::bigint)
  into max_employee_number
  from public.employees
  where employee_code ~ '^EMP-[0-9]+$';

  perform setval(
    'public.employee_code_seq',
    greatest(coalesce(max_employee_number, 1000), 1000),
    true
  );
end;
$$;

update public.employees
set employee_code = 'EMP-' || nextval('public.employee_code_seq')
where employee_code is null;

alter table public.employees
  alter column employee_code set default ('EMP-' || nextval('public.employee_code_seq')),
  alter column employee_code set not null;

grant usage on sequence public.employee_code_seq to authenticated;
