-- Run this script in the Supabase SQL Editor to allow employees to update their own profile details
-- (e.g. Full Name, Mobile Number, Department) without encountering RLS permission errors.

-- 1. Allow employees to read their own employee row by auth ID or email
drop policy if exists employees_read on public.employees;
create policy employees_read on public.employees for select to authenticated
  using (
    auth_user_id = auth.uid()
    or lower(email) = lower(coalesce(auth.jwt()->>'email', ''))
    or public.finance_crm_current_role() = 'Admin'
    or (
      public.finance_crm_current_role() = 'Manager'
      and (
        manager_id = public.finance_crm_current_employee_id()
        or id = public.finance_crm_current_employee_id()
      )
    )
  );

-- 2. Allow employees to update their own employee record
drop policy if exists employees_update_own on public.employees;
create policy employees_update_own on public.employees for update to authenticated
  using (
    auth_user_id = auth.uid()
    or lower(email) = lower(coalesce(auth.jwt()->>'email', ''))
  )
  with check (
    auth_user_id = auth.uid()
    or lower(email) = lower(coalesce(auth.jwt()->>'email', ''))
  );

-- 3. Automatically link all existing employees to their auth.users account by email
update public.employees e
set auth_user_id = u.id
from auth.users u
where lower(e.email) = lower(u.email)
  and (e.auth_user_id is null or e.auth_user_id <> u.id);

-- 4. Verify linking
select id as employee_id, full_name, email, role, auth_user_id
from public.employees;
