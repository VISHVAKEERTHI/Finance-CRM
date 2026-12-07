-- Run this script in the Supabase SQL Editor to ensure your Admin permissions are active
-- and to fix the "new row violates row-level security policy for table employees" error.

-- 1. Ensure current user is explicitly Admin in both profiles and employees
alter table public.profiles disable trigger finance_crm_protect_profile_role;

update public.profiles
set role = 'Admin', account_status = 'Active'
where lower(email) = 'vishvakeerthi112@gmail.com';

update public.employees
set role = 'Admin',
    account_status = 'Active',
    auth_user_id = (select id from auth.users where lower(email) = 'vishvakeerthi112@gmail.com' limit 1)
where lower(email) = 'vishvakeerthi112@gmail.com';

alter table public.profiles enable trigger finance_crm_protect_profile_role;

-- 2. Upgrade finance_crm_current_role() so it recognizes Admin from either profiles or employees table
create or replace function public.finance_crm_current_role()
returns public.app_role language sql stable security definer set search_path = public, pg_temp as $$
  select case 
    when exists (
      select 1 from public.profiles p 
      where p.id = auth.uid() and p.role = 'Admin'
    ) or exists (
      select 1 from public.employees e 
      where (e.auth_user_id = auth.uid() or lower(e.email) = lower(coalesce(auth.jwt()->>'email',''))) and e.role = 'Admin'
    ) then 'Admin'::public.app_role
    else coalesce(
      (select p.role from public.profiles p where p.id = auth.uid()),
      (select e.role from public.employees e where (e.auth_user_id = auth.uid() or lower(e.email) = lower(coalesce(auth.jwt()->>'email','')))),
      'Employee'::public.app_role
    )
  end;
$$;

-- 3. Upgrade finance_crm_protect_profile_role() so it never blocks dashboard operations
create or replace function public.finance_crm_protect_profile_role()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  -- Allow service_role, postgres superuser, or SQL editor execution
  if auth.uid() is null or current_setting('finance_crm.bootstrap_admin', true) = 'on' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if public.finance_crm_current_role() = 'Admin' then
      return new;
    end if;
    new.role := 'Employee';
    return new;
  end if;

  if new.role is distinct from old.role then
    if public.finance_crm_current_role() is distinct from 'Admin' then
      raise exception 'Only an existing Admin may change user roles.';
    end if;
  end if;
  return new;
end;
$$;

-- 4. Re-ensure employee RLS policies allow Admin
drop policy if exists employees_admin_insert on public.employees;
create policy employees_admin_insert on public.employees for insert to authenticated
  with check (public.finance_crm_current_role() = 'Admin');

drop policy if exists employees_admin_update on public.employees;
create policy employees_admin_update on public.employees for update to authenticated
  using (public.finance_crm_current_role() = 'Admin')
  with check (public.finance_crm_current_role() = 'Admin');

-- 5. Return status confirmation
select 
  p.id as user_id,
  p.email,
  p.role as profile_role,
  e.role as employee_role
from public.profiles p
left join public.employees e on lower(e.email) = lower(p.email)
where lower(p.email) = 'vishvakeerthi112@gmail.com';
