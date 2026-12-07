with reviewer_matches as (
  select
    e.id as employee_id,
    p.id as profile_id,
    count(*) over (partition by e.id) as employee_match_count,
    count(*) over (partition by p.id) as profile_match_count
  from public.employees e
  join public.profiles p
    on lower(btrim(p.email)) = lower(btrim(e.email))
  where e.auth_user_id is null
    and e.role = 'Document Reviewer'
    and e.account_status = 'Active'
    and p.role in ('Employee', 'Document Reviewer')
    and p.account_status = 'Active'
),
unique_reviewer_matches as (
  select employee_id, profile_id
  from reviewer_matches
  where employee_match_count = 1
    and profile_match_count = 1
)
update public.employees e
set auth_user_id = m.profile_id
from unique_reviewer_matches m
where e.id = m.employee_id
  and not exists (
    select 1
    from public.employees linked
    where linked.auth_user_id = m.profile_id
  );

select set_config('finance_crm.bootstrap_admin', 'on', true);

update public.profiles p
set role = 'Document Reviewer'::public.app_role
from public.employees e
where e.auth_user_id = p.id
  and e.role = 'Document Reviewer'
  and e.account_status = 'Active'
  and p.account_status = 'Active'
  and p.role = 'Employee';

select set_config('finance_crm.bootstrap_admin', 'off', true);
