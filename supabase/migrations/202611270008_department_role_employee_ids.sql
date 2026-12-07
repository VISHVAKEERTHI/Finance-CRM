do $$
declare
  department_code text;
  role_code text;
  sequence_name text;
begin
  foreach department_code in array array['BIZ', 'SAL', 'FIN', 'DOC', 'CUS', 'MGT', 'IT', 'OTH']
  loop
    foreach role_code in array array['ADM', 'MGR', 'EMP', 'DVR']
    loop
      sequence_name := format(
        'finance_crm_staff_id_%s_%s_seq',
        lower(department_code),
        lower(role_code)
      );
      execute format(
        'create sequence if not exists public.%I start with 1 increment by 1 minvalue 1 maxvalue 9999 no cycle',
        sequence_name
      );
    end loop;
  end loop;
end;
$$;

create or replace function public.finance_crm_next_staff_id(
  p_department text,
  p_role public.app_role
)
returns text
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  department_code text;
  role_code text;
  sequence_name text;
  sequence_number bigint;
begin
  department_code := case p_department
    when 'Business Development' then 'BIZ'
    when 'Sales' then 'SAL'
    when 'Finance Operations' then 'FIN'
    when 'Document Verification' then 'DOC'
    when 'Customer Support' then 'CUS'
    when 'Management' then 'MGT'
    when 'IT / Technical' then 'IT'
    when 'Other' then 'OTH'
    else null
  end;
  role_code := case p_role
    when 'Admin' then 'ADM'
    when 'Manager' then 'MGR'
    when 'Employee' then 'EMP'
    when 'Document Reviewer' then 'DVR'
    else null
  end;

  if department_code is null or role_code is null then
    raise exception 'A supported department and role are required to generate a staff ID.';
  end if;

  sequence_name := format(
    'finance_crm_staff_id_%s_%s_seq',
    lower(department_code),
    lower(role_code)
  );
  execute 'select nextval($1::regclass)'
    into sequence_number
    using 'public.' || sequence_name;

  return format('%s-%s-%s', department_code, role_code, lpad(sequence_number::text, 4, '0'));
end;
$$;

revoke all on function public.finance_crm_next_staff_id(text, public.app_role) from public, anon, authenticated;

drop trigger if exists employees_assign_staff_code on public.employees;

do $$
declare
  employee_row record;
  generated_id text;
  normalized_department text;
begin
  for employee_row in
    select id, department, role
    from public.employees
    order by coalesce(department, 'Other'), role, created_at, id
  loop
    normalized_department := case
      when employee_row.department in (
        'Business Development',
        'Sales',
        'Finance Operations',
        'Document Verification',
        'Customer Support',
        'Management',
        'IT / Technical',
        'Other'
      ) then employee_row.department
      else 'Other'
    end;
    generated_id := public.finance_crm_next_staff_id(normalized_department, employee_row.role);

    if employee_row.role = 'Admin' then
      update public.employees
      set employee_code = null, admin_code = generated_id
      where id = employee_row.id;
    else
      update public.employees
      set employee_code = generated_id, admin_code = null
      where id = employee_row.id;
    end if;
  end loop;
end;
$$;

create table if not exists public.employee_id_reservations (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid not null references auth.users(id) on delete cascade,
  department text not null,
  role public.app_role not null,
  generated_id text not null unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  consumed_at timestamptz
);

alter table public.employee_id_reservations enable row level security;
revoke all on table public.employee_id_reservations from public, anon, authenticated;
create index if not exists employee_id_reservations_owner_expiry_idx
  on public.employee_id_reservations (auth_user_id, expires_at);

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
  where auth_user_id = auth.uid()
    and expires_at <= now();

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

create or replace function public.finance_crm_create_employee(
  p_employee jsonb,
  p_reservation_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
declare
  department_name text;
  employee_role public.app_role;
  linked_auth_user_id uuid;
  employee_record public.employees%rowtype;
  reservation public.employee_id_reservations%rowtype;
begin
  if auth.uid() is null or public.finance_crm_current_role() is distinct from 'Admin' then
    raise exception 'Only an authenticated Admin may create an employee.'
      using errcode = '42501';
  end if;
  if jsonb_typeof(p_employee) is distinct from 'object' then
    raise exception 'Employee details must be provided as an object.';
  end if;

  department_name := p_employee ->> 'department';
  employee_role := (p_employee ->> 'role')::public.app_role;
  linked_auth_user_id := nullif(p_employee ->> 'auth_user_id', '')::uuid;
  if linked_auth_user_id is not null and linked_auth_user_id <> auth.uid() then
    raise exception 'An employee can only be linked to the current authenticated user.'
      using errcode = '42501';
  end if;
  if nullif(btrim(p_employee ->> 'full_name'), '') is null
    or nullif(btrim(p_employee ->> 'email'), '') is null
    or department_name is null
    or nullif(btrim(p_employee ->> 'designation'), '') is null
  then
    raise exception 'Name, email, department, and designation are required.';
  end if;

  select *
  into reservation
  from public.employee_id_reservations r
  where r.id = p_reservation_id
    and r.auth_user_id = auth.uid()
    and r.department = department_name
    and r.role = employee_role
    and r.expires_at > now()
    and r.consumed_at is null
  for update;

  if not found then
    raise exception 'The generated ID reservation is missing, expired, or does not match the employee details. Generate a new ID and try again.';
  end if;

  perform set_config('finance_crm.employee_id_reservation', p_reservation_id::text, true);

  insert into public.employees (
    auth_user_id,
    full_name,
    email,
    mobile_number,
    department,
    designation,
    role,
    account_status,
    joining_date
  )
  values (
    linked_auth_user_id,
    btrim(p_employee ->> 'full_name'),
    btrim(p_employee ->> 'email'),
    nullif(btrim(p_employee ->> 'mobile_number'), ''),
    department_name,
    btrim(p_employee ->> 'designation'),
    employee_role,
    coalesce(nullif(p_employee ->> 'account_status', '')::public.account_status, 'Active'),
    nullif(p_employee ->> 'joining_date', '')::date
  )
  returning * into employee_record;

  return to_jsonb(employee_record);
end;
$$;

create or replace function public.finance_crm_assign_staff_id()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
declare
  reservation_text text;
  reservation_id_value uuid;
  reservation public.employee_id_reservations%rowtype;
  generated_id text;
begin
  if tg_op = 'UPDATE' then
    new.employee_code := old.employee_code;
    new.admin_code := old.admin_code;
    return new;
  end if;

  if new.department is null or new.role is null then
    raise exception 'Department and role are required to generate a staff ID.';
  end if;

  reservation_text := nullif(current_setting('finance_crm.employee_id_reservation', true), '');
  if reservation_text is not null then
    reservation_id_value := reservation_text::uuid;
    select *
    into reservation
    from public.employee_id_reservations r
    where r.id = reservation_id_value
      and r.auth_user_id = auth.uid()
      and r.department = new.department
      and r.role = new.role
      and r.expires_at > now()
      and r.consumed_at is null
    for update;

    if not found then
      raise exception 'The employee ID reservation is invalid or has already been used.';
    end if;
    generated_id := reservation.generated_id;
    update public.employee_id_reservations
    set consumed_at = now()
    where id = reservation_id_value;
  else
    generated_id := public.finance_crm_next_staff_id(new.department, new.role);
  end if;

  if new.role = 'Admin' then
    new.employee_code := null;
    new.admin_code := generated_id;
  else
    new.employee_code := generated_id;
    new.admin_code := null;
  end if;

  return new;
end;
$$;

drop trigger if exists finance_crm_employee_ids_immutable on public.employees;
create trigger finance_crm_employee_ids_immutable
before insert or update on public.employees
for each row
execute function public.finance_crm_assign_staff_id();

revoke all on function public.finance_crm_reserve_employee_id(text, public.app_role) from public, anon, authenticated;
revoke all on function public.finance_crm_create_employee(jsonb, uuid) from public, anon, authenticated;
revoke all on function public.finance_crm_assign_staff_id() from public, anon, authenticated;

grant execute on function public.finance_crm_reserve_employee_id(text, public.app_role) to authenticated;
grant execute on function public.finance_crm_create_employee(jsonb, uuid) to authenticated;
