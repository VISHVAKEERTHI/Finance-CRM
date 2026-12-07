-- Manual one-time bootstrap. Run only in Supabase SQL Editor as the project owner.
-- This file is not a migration and is never run by `supabase db push`.

begin;

select set_config('finance_crm.bootstrap_admin', 'on', true);

do $bootstrap_initial_admin$
declare
  target_email text := 'vishvakeerthi112@gmail.com';
  target_user auth.users%rowtype;
  employee_row_id uuid;
begin
  select * into target_user
  from auth.users
  where lower(email) = lower(target_email);

  if not found then
    raise exception 'No Supabase Auth user exists for email %. Make sure to create this user in Authentication > Users first.', target_email;
  end if;

  if exists (
    select 1 from public.profiles
    where role = 'Admin' and id <> target_user.id
  ) then
    raise exception 'An Admin profile already exists. Do not use the initial-admin bootstrap.';
  end if;

  insert into public.profiles (id, email, full_name, role, account_status)
  values (
    target_user.id,
    target_user.email,
    coalesce(nullif(target_user.raw_user_meta_data->>'full_name', ''), target_user.email),
    'Admin',
    'Active'
  )
  on conflict (id) do update
    set email = excluded.email,
        full_name = excluded.full_name,
        role = 'Admin',
        account_status = 'Active';

  insert into public.employees (
    auth_user_id, full_name, email, department, designation, role, account_status
  )
  values (
    target_user.id,
    coalesce(nullif(target_user.raw_user_meta_data->>'full_name', ''), target_user.email),
    target_user.email,
    'Management',
    'CRM Administrator',
    'Admin',
    'Active'
  )
  on conflict (email) do update
    set auth_user_id = excluded.auth_user_id,
        full_name = excluded.full_name,
        department = excluded.department,
        designation = excluded.designation,
        role = excluded.role,
        account_status = excluded.account_status
    where employees.auth_user_id is null
       or employees.auth_user_id = excluded.auth_user_id
  returning id into employee_row_id;

  if employee_row_id is null then
    raise exception 'An employee row with this email is already linked to another Auth account; no bootstrap completed.';
  end if;
end;
$bootstrap_initial_admin$;

commit;
