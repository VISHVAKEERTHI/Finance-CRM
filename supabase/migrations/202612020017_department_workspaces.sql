create or replace function public.finance_crm_current_department()
returns text
language sql
stable
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
  select e.department
  from public.employees e
  where e.auth_user_id = auth.uid()
    and e.account_status = 'Active'
  order by e.created_at, e.id
  limit 1
$$;

create or replace function public.finance_crm_employee_in_department(
  p_employee_id uuid,
  p_department text
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
  select exists (
    select 1
    from public.employees e
    where e.id = p_employee_id
      and e.department = p_department
      and e.account_status = 'Active'
  )
$$;

revoke all on function public.finance_crm_current_department() from public, anon;
revoke all on function public.finance_crm_employee_in_department(uuid, text) from public, anon, authenticated;
grant execute on function public.finance_crm_current_department() to authenticated;

create table if not exists public.service_tickets (
  id uuid primary key default gen_random_uuid(),
  ticket_number bigint generated always as identity unique,
  department text not null check (department in ('Customer Support', 'IT / Technical')),
  title text not null check (length(btrim(title)) between 3 and 160),
  description text not null check (length(btrim(description)) between 3 and 5000),
  category text not null,
  priority text not null default 'Normal'
    check (priority in ('Low', 'Normal', 'High', 'Urgent')),
  status text not null default 'New'
    check (status in ('New', 'In Progress', 'Waiting on Customer', 'Resolved', 'Closed')),
  customer_id uuid references public.customers(id) on delete set null,
  requested_by uuid not null references auth.users(id) on delete cascade,
  assigned_employee_id uuid references public.employees(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (department = 'Customer Support'
      and category in ('Customer Complaint', 'Account Details', 'Application Status', 'Document Assistance', 'Repayment Question', 'Other'))
    or
    (department = 'IT / Technical'
      and customer_id is null
      and category in ('Access / Login', 'Hardware', 'Software', 'Network', 'CRM Issue', 'Other'))
  )
);

create table if not exists public.service_ticket_comments (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.service_tickets(id) on delete cascade,
  author_id uuid references auth.users(id) on delete set null,
  body text not null check (length(btrim(body)) between 1 and 3000),
  created_at timestamptz not null default now()
);

create table if not exists public.service_ticket_events (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.service_tickets(id) on delete cascade,
  action text not null,
  actor_id uuid references auth.users(id) on delete set null,
  old_status text,
  new_status text,
  old_assigned_employee_id uuid references public.employees(id) on delete set null,
  new_assigned_employee_id uuid references public.employees(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists service_tickets_department_status_idx
  on public.service_tickets (department, status, updated_at desc);
create index if not exists service_tickets_requester_idx
  on public.service_tickets (requested_by, created_at desc);
create index if not exists service_tickets_assignee_idx
  on public.service_tickets (assigned_employee_id, status);
create index if not exists service_ticket_comments_ticket_idx
  on public.service_ticket_comments (ticket_id, created_at);
create index if not exists service_ticket_events_ticket_idx
  on public.service_ticket_events (ticket_id, created_at);

alter table public.service_tickets enable row level security;
alter table public.service_ticket_comments enable row level security;
alter table public.service_ticket_events enable row level security;

revoke all on table public.service_tickets, public.service_ticket_comments, public.service_ticket_events
  from public, anon, authenticated;
grant select, insert, update on table public.service_tickets to authenticated;
grant select, insert on table public.service_ticket_comments to authenticated;
grant select on table public.service_ticket_events to authenticated;

create or replace function public.finance_crm_list_service_ticket_customers()
returns table(id uuid, customer_code text, full_name text, mobile_number text)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
begin
  if auth.uid() is null
    or public.finance_crm_current_role() is null
    or public.finance_crm_current_role() not in ('Admin', 'Manager', 'Employee')
  then
    raise exception 'An authenticated CRM employee is required.'
      using errcode = '42501';
  end if;

  return query
  select c.id, c.customer_code, c.full_name, c.mobile_number
  from public.customers c
  where public.finance_crm_current_role() = 'Admin'
    or public.finance_crm_customer_visible(c.id)
    or public.finance_crm_current_department() = 'Customer Support'
  order by c.full_name;
end;
$$;

revoke all on function public.finance_crm_list_service_ticket_customers() from public, anon, authenticated;
grant execute on function public.finance_crm_list_service_ticket_customers() to authenticated;

drop policy if exists service_tickets_read on public.service_tickets;
create policy service_tickets_read on public.service_tickets for select to authenticated
  using (
    public.finance_crm_current_role() = 'Admin'
    or requested_by = auth.uid()
    or assigned_employee_id = public.finance_crm_current_employee_id()
    or (
      public.finance_crm_current_role() in ('Manager', 'Employee')
      and department = public.finance_crm_current_department()
    )
  );

drop policy if exists service_tickets_create on public.service_tickets;
create policy service_tickets_create on public.service_tickets for insert to authenticated
  with check (
    public.finance_crm_current_role() in ('Admin', 'Manager', 'Employee')
    and requested_by = auth.uid()
  );

drop policy if exists service_tickets_update on public.service_tickets;
create policy service_tickets_update on public.service_tickets for update to authenticated
  using (
    public.finance_crm_current_role() = 'Admin'
    or (
      public.finance_crm_current_role() = 'Manager'
      and department = public.finance_crm_current_department()
    )
    or (
      public.finance_crm_current_role() = 'Employee'
      and department = public.finance_crm_current_department()
      and assigned_employee_id = public.finance_crm_current_employee_id()
    )
  )
  with check (
    public.finance_crm_current_role() = 'Admin'
    or (
      public.finance_crm_current_role() = 'Manager'
      and department = public.finance_crm_current_department()
    )
    or (
      public.finance_crm_current_role() = 'Employee'
      and department = public.finance_crm_current_department()
      and assigned_employee_id = public.finance_crm_current_employee_id()
    )
  );

drop policy if exists service_ticket_comments_read on public.service_ticket_comments;
create policy service_ticket_comments_read on public.service_ticket_comments for select to authenticated
  using (exists (select 1 from public.service_tickets t where t.id = ticket_id));

drop policy if exists service_ticket_comments_create on public.service_ticket_comments;
create policy service_ticket_comments_create on public.service_ticket_comments for insert to authenticated
  with check (
    public.finance_crm_current_role() in ('Admin', 'Manager', 'Employee')
    and
    author_id = auth.uid()
    and exists (select 1 from public.service_tickets t where t.id = ticket_id)
  );

drop policy if exists service_ticket_events_read on public.service_ticket_events;
create policy service_ticket_events_read on public.service_ticket_events for select to authenticated
  using (exists (select 1 from public.service_tickets t where t.id = ticket_id));

create or replace function public.finance_crm_guard_service_ticket()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
declare
  actor_role public.app_role;
  current_department text;
  current_employee_id uuid;
begin
  actor_role := public.finance_crm_current_role();
  current_department := public.finance_crm_current_department();
  current_employee_id := public.finance_crm_current_employee_id();

  if tg_op = 'INSERT' then
    if auth.uid() is null
      or actor_role is null
      or actor_role not in ('Admin', 'Manager', 'Employee')
      or new.requested_by is distinct from auth.uid()
    then
      raise exception 'An authorized signed-in employee must create the service request.'
        using errcode = '42501';
    end if;
    if new.assigned_employee_id is not null then
      if actor_role <> 'Admin'
        and not (actor_role = 'Manager' and current_department = new.department)
      then
        raise exception 'Only an Admin or a manager in the ticket department may assign requests.'
          using errcode = '42501';
      end if;
      if not public.finance_crm_employee_in_department(new.assigned_employee_id, new.department) then
        raise exception 'The assignee must be an active employee in the ticket department.';
      end if;
    end if;
    if new.customer_id is not null
      and actor_role <> 'Admin'
      and current_department <> 'Customer Support'
      and not public.finance_crm_customer_visible(new.customer_id)
    then
      raise exception 'You cannot link a customer record that is outside your authorized access.'
        using errcode = '42501';
    end if;
    new.status := 'New';
    new.updated_at := now();
    return new;
  end if;

  if new.id is distinct from old.id
    or new.ticket_number is distinct from old.ticket_number
    or new.department is distinct from old.department
    or new.requested_by is distinct from old.requested_by
    or new.created_at is distinct from old.created_at
  then
    raise exception 'Ticket identity and ownership fields cannot be changed.';
  end if;

  if actor_role = 'Admin' or (
    actor_role = 'Manager'
    and old.department = current_department
  ) then
    if new.assigned_employee_id is not null
      and not public.finance_crm_employee_in_department(new.assigned_employee_id, new.department)
    then
      raise exception 'The assignee must be an active employee in the ticket department.';
    end if;
    if new.customer_id is not null
      and actor_role <> 'Admin'
      and current_department <> 'Customer Support'
      and not public.finance_crm_customer_visible(new.customer_id)
    then
      raise exception 'You cannot link a customer record that is outside your authorized access.'
        using errcode = '42501';
    end if;
  elsif actor_role = 'Employee'
    and old.department = current_department
    and old.assigned_employee_id = current_employee_id
  then
    if new.title is distinct from old.title
      or new.description is distinct from old.description
      or new.category is distinct from old.category
      or new.priority is distinct from old.priority
      or new.customer_id is distinct from old.customer_id
      or new.assigned_employee_id is distinct from old.assigned_employee_id
    then
      raise exception 'Assigned employees may update ticket status only.';
    end if;
  else
    raise exception 'You are not authorized to update this service request.'
      using errcode = '42501';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.finance_crm_record_service_ticket_event()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, auth, pg_temp
as $$
declare
  event_action text;
begin
  if tg_op = 'INSERT' then
    event_action := 'Created';
  elsif new.status is distinct from old.status
    and new.assigned_employee_id is distinct from old.assigned_employee_id
  then
    event_action := 'Status and assignment updated';
  elsif new.status is distinct from old.status then
    event_action := 'Status changed';
  elsif new.assigned_employee_id is distinct from old.assigned_employee_id then
    event_action := 'Assignment changed';
  else
    event_action := 'Ticket updated';
  end if;

  insert into public.service_ticket_events (
    ticket_id,
    action,
    actor_id,
    old_status,
    new_status,
    old_assigned_employee_id,
    new_assigned_employee_id
  )
  values (
    new.id,
    event_action,
    auth.uid(),
    case when tg_op = 'UPDATE' then old.status else null end,
    new.status,
    case when tg_op = 'UPDATE' then old.assigned_employee_id else null end,
    new.assigned_employee_id
  );

  return new;
end;
$$;

drop trigger if exists service_tickets_guard on public.service_tickets;
create trigger service_tickets_guard
  before insert or update on public.service_tickets
  for each row execute function public.finance_crm_guard_service_ticket();

drop trigger if exists service_tickets_record_event on public.service_tickets;
create trigger service_tickets_record_event
  after insert or update on public.service_tickets
  for each row execute function public.finance_crm_record_service_ticket_event();

revoke all on function public.finance_crm_guard_service_ticket() from public, anon, authenticated;
revoke all on function public.finance_crm_record_service_ticket_event() from public, anon, authenticated;
