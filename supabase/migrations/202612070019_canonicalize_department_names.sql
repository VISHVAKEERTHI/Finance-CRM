update public.employees
set department = case lower(regexp_replace(btrim(department), '[[:space:]_-]+', ' ', 'g'))
  when 'customer support' then 'Customer Support'
  when 'it technical' then 'IT / Technical'
  when 'finance operations' then 'Finance Operations'
  when 'document verification' then 'Document Verification'
  when 'business development' then 'Business Development'
  when 'management' then 'Management'
  when 'sales' then 'Sales'
  when 'other' then 'Other'
  else department
end
where department is not null;

create or replace function public.finance_crm_current_department()
returns text
language sql
stable
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
  select case lower(regexp_replace(btrim(e.department), '[[:space:]_-]+', ' ', 'g'))
    when 'customer support' then 'Customer Support'
    when 'it technical' then 'IT / Technical'
    when 'finance operations' then 'Finance Operations'
    when 'document verification' then 'Document Verification'
    when 'business development' then 'Business Development'
    when 'management' then 'Management'
    when 'sales' then 'Sales'
    when 'other' then 'Other'
    else e.department
  end
  from public.employees e
  where e.account_status = 'Active'
    and (
      e.auth_user_id = auth.uid()
      or (
        e.auth_user_id is null
        and lower(e.email) = lower(auth.jwt() ->> 'email')
      )
    )
  order by (e.auth_user_id = auth.uid()) desc, e.created_at, e.id
  limit 1
$$;

update public.service_tickets
set department = case lower(regexp_replace(btrim(department), '[[:space:]_-]+', ' ', 'g'))
  when 'customer support' then 'Customer Support'
  when 'it technical' then 'IT / Technical'
  else department
end
where department is not null;

