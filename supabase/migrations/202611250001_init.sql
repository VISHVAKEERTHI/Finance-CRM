do $migration_preflight$
declare
  conflicts text;
  existing_bucket storage.buckets%rowtype;
begin
  select string_agg(object_name, ', ')
  into conflicts
  from (values
    ('table public.profiles', to_regclass('public.profiles') is not null),
    ('table public.employees', to_regclass('public.employees') is not null),
    ('table public.customers', to_regclass('public.customers') is not null),
    ('table public.finance_applications', to_regclass('public.finance_applications') is not null),
    ('table public.follow_ups', to_regclass('public.follow_ups') is not null),
    ('table public.customer_documents', to_regclass('public.customer_documents') is not null),
    ('table public.document_verification_history', to_regclass('public.document_verification_history') is not null),
    ('table public.activity_logs', to_regclass('public.activity_logs') is not null),
    ('type public.app_role', to_regtype('public.app_role') is not null),
    ('type public.account_status', to_regtype('public.account_status') is not null),
    ('type public.customer_status', to_regtype('public.customer_status') is not null),
    ('type public.employment_type', to_regtype('public.employment_type') is not null),
    ('type public.lead_source', to_regtype('public.lead_source') is not null),
    ('type public.application_status', to_regtype('public.application_status') is not null),
    ('type public.followup_type', to_regtype('public.followup_type') is not null),
    ('type public.followup_outcome', to_regtype('public.followup_outcome') is not null),
    ('type public.document_type', to_regtype('public.document_type') is not null),
    ('type public.document_status', to_regtype('public.document_status') is not null),
    ('sequence public.customer_code_seq', to_regclass('public.customer_code_seq') is not null)
  ) as objects(object_name, object_exists)
  where object_exists;

  if conflicts is not null then
    raise exception 'Finance CRM migration stopped before making changes. These objects already exist and must be reviewed: %', conflicts;
  end if;

  if exists (
    select 1
    from pg_trigger
    where tgrelid = 'auth.users'::regclass
      and tgname = 'finance_crm_on_auth_user_created'
      and not tgisinternal
  ) then
    raise exception 'Finance CRM auth trigger already exists; inspect it before rerunning this migration.';
  end if;

  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'finance_crm_%'
  ) or exists (
    select 1 from pg_trigger
    where tgname like 'finance_crm_%' and not tgisinternal
  ) or exists (
    select 1 from pg_policies
    where policyname like 'finance_crm_%'
  ) then
    raise exception 'Finance CRM helper objects already exist; inspect the partial installation before applying this migration.';
  end if;

  if exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = any(array[
        'customers_unique_mobile',
        'customers_assigned_employee_idx',
        'customers_status_idx',
        'customers_created_idx',
        'customers_search_idx',
        'applications_customer_idx',
        'applications_employee_idx',
        'applications_status_idx',
        'applications_date_idx',
        'followups_customer_idx',
        'followups_employee_idx',
        'followups_schedule_idx',
        'followups_completed_idx',
        'documents_customer_idx',
        'documents_application_idx',
        'documents_status_idx',
        'documents_reviewer_idx',
        'document_history_document_idx',
        'activity_logs_entity_idx'
      ])
  ) then
    raise exception 'A Finance CRM index name already exists; inspect it before applying this migration.';
  end if;

  if exists (
    select 1 from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and policyname like 'finance_crm_storage_%'
  ) then
    raise exception 'Finance CRM Storage policies already exist; inspect them before rerunning this migration.';
  end if;

  select * into existing_bucket
  from storage.buckets
  where id = 'customer-documents';

  if found and (
    existing_bucket.name is distinct from 'customer-documents'
    or existing_bucket.public is distinct from false
    or existing_bucket.file_size_limit is distinct from 10485760
    or existing_bucket.allowed_mime_types is distinct from array['application/pdf','image/jpeg','image/png']::text[]
  ) then
    raise exception 'Bucket customer-documents already exists with different settings. Review it in Supabase Storage; this migration will not overwrite it.';
  end if;
end;
$migration_preflight$;

create extension if not exists pgcrypto;

create type public.app_role as enum ('Admin', 'Manager', 'Employee', 'Document Reviewer');
create type public.account_status as enum ('Active', 'Inactive', 'Suspended');
create type public.customer_status as enum ('New', 'Contacted', 'Active', 'Dormant', 'Closed');
create type public.employment_type as enum ('Salaried', 'Self Employed', 'Business', 'Professional', 'Retired', 'Unemployed', 'Other');
create type public.lead_source as enum ('Website', 'Referral', 'Walk-in', 'Social Media', 'Telecaller', 'Advertisement', 'Other');
create type public.application_status as enum ('New', 'Contacted', 'Documents Pending', 'Under Review', 'Submitted', 'Approved', 'Rejected', 'On Hold', 'Closed');
create type public.followup_type as enum ('First Contact', 'Phone Call', 'WhatsApp', 'Email', 'Office Visit', 'Document Reminder', 'Application Update');
create type public.followup_outcome as enum ('Interested', 'Not Interested', 'Call Again', 'No Response', 'Documents Required', 'Documents Received', 'Application In Progress', 'Completed');
create type public.document_type as enum ('Aadhaar Card', 'PAN Card', 'Bank Statement', 'Salary Slip', 'Address Proof', 'Employment Proof', 'Other Supporting Documents');
create type public.document_status as enum ('Pending Verification', 'Verified', 'Rejected', 'Resubmission Required');

create sequence public.customer_code_seq start 1001;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text not null,
  role public.app_role not null default 'Employee',
  account_status public.account_status not null default 'Active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.employees (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete set null,
  employee_code text unique,
  full_name text not null,
  email text not null unique,
  mobile_number text,
  department text,
  designation text,
  role public.app_role not null default 'Employee',
  account_status public.account_status not null default 'Active',
  joining_date date,
  manager_id uuid references public.employees(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  customer_code text not null unique default ('CUST-' || nextval('public.customer_code_seq')),
  full_name text not null,
  mobile_number text not null,
  email text,
  date_of_birth date,
  gender text,
  address text,
  city text,
  state text,
  pin_code text,
  employment_type public.employment_type,
  company_name text,
  monthly_income numeric(12,2),
  finance_requirement text,
  lead_source public.lead_source,
  assigned_employee_id uuid references public.employees(id) on delete set null,
  customer_status public.customer_status not null default 'New',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint customers_mobile_check check (mobile_number ~ '^[0-9 +()-]{7,20}$'),
  constraint customers_email_check check (email is null or email ~* '^[^@]+@[^@]+\.[^@]+$'),
  constraint customers_income_check check (monthly_income is null or monthly_income >= 0)
);

create unique index customers_unique_mobile on public.customers(mobile_number);
create index customers_assigned_employee_idx on public.customers(assigned_employee_id);
create index customers_status_idx on public.customers(customer_status);
create index customers_created_idx on public.customers(created_at desc);
create index customers_search_idx on public.customers using gin (
  to_tsvector('simple', coalesce(full_name,'') || ' ' || coalesce(email,'') || ' ' || mobile_number)
);

create table public.finance_applications (
  id uuid primary key default gen_random_uuid(),
  application_code text unique,
  customer_id uuid not null references public.customers(id) on delete restrict,
  finance_type text not null,
  requested_amount numeric(14,2) not null check (requested_amount > 0),
  application_date date not null default current_date,
  assigned_employee_id uuid references public.employees(id) on delete set null,
  application_status public.application_status not null default 'New',
  remarks text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index applications_customer_idx on public.finance_applications(customer_id);
create index applications_employee_idx on public.finance_applications(assigned_employee_id);
create index applications_status_idx on public.finance_applications(application_status);
create index applications_date_idx on public.finance_applications(application_date desc);

create table public.follow_ups (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete restrict,
  application_id uuid references public.finance_applications(id) on delete set null,
  assigned_employee_id uuid references public.employees(id) on delete set null,
  follow_up_date date not null,
  follow_up_time time not null,
  follow_up_type public.followup_type not null,
  contact_method text not null,
  follow_up_notes text,
  follow_up_outcome public.followup_outcome,
  next_follow_up_date date,
  next_follow_up_time time,
  is_completed boolean not null default false,
  completed_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint followup_next_time_requires_date check (next_follow_up_time is null or next_follow_up_date is not null)
);

create index followups_customer_idx on public.follow_ups(customer_id);
create index followups_employee_idx on public.follow_ups(assigned_employee_id);
create index followups_schedule_idx on public.follow_ups(follow_up_date, follow_up_time);
create index followups_completed_idx on public.follow_ups(is_completed);

create table public.customer_documents (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete restrict,
  application_id uuid references public.finance_applications(id) on delete set null,
  document_type public.document_type not null,
  original_filename text not null,
  storage_path text not null unique,
  mime_type text not null,
  file_size bigint not null check (file_size > 0),
  uploaded_by uuid references auth.users(id) on delete set null,
  reviewer_user_id uuid references auth.users(id) on delete set null,
  upload_date timestamptz not null default now(),
  verification_status public.document_status not null default 'Pending Verification',
  verified_by uuid references auth.users(id) on delete set null,
  verification_date timestamptz,
  rejection_reason text,
  review_notes text,
  version integer not null default 1,
  is_current boolean not null default true,
  replaced_by uuid references public.customer_documents(id) on delete set null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint document_mime_check check (mime_type in ('application/pdf','image/jpeg','image/png')),
  constraint document_size_check check (file_size <= 10485760),
  constraint rejected_reason_check check (verification_status <> 'Rejected' or nullif(btrim(rejection_reason), '') is not null)
);

create index documents_customer_idx on public.customer_documents(customer_id);
create index documents_application_idx on public.customer_documents(application_id);
create index documents_status_idx on public.customer_documents(verification_status);
create index documents_reviewer_idx on public.customer_documents(reviewer_user_id) where deleted_at is null;

create table public.document_verification_history (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.customer_documents(id) on delete restrict,
  action text not null,
  previous_status public.document_status,
  new_status public.document_status not null,
  performed_by uuid references auth.users(id) on delete set null,
  rejection_reason text,
  review_notes text,
  created_at timestamptz not null default now()
);

create index document_history_document_idx on public.document_verification_history(document_id, created_at desc);

create table public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  entity_type text not null,
  entity_id uuid,
  action text not null,
  details jsonb,
  created_at timestamptz not null default now()
);

create index activity_logs_entity_idx on public.activity_logs(entity_type, entity_id, created_at desc);

create function public.finance_crm_set_updated_at()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger finance_crm_profiles_updated_at before update on public.profiles for each row execute function public.finance_crm_set_updated_at();
create trigger finance_crm_employees_updated_at before update on public.employees for each row execute function public.finance_crm_set_updated_at();
create trigger finance_crm_customers_updated_at before update on public.customers for each row execute function public.finance_crm_set_updated_at();
create trigger finance_crm_applications_updated_at before update on public.finance_applications for each row execute function public.finance_crm_set_updated_at();
create trigger finance_crm_followups_updated_at before update on public.follow_ups for each row execute function public.finance_crm_set_updated_at();
create trigger finance_crm_documents_updated_at before update on public.customer_documents for each row execute function public.finance_crm_set_updated_at();

create function public.finance_crm_current_role()
returns public.app_role language sql stable security definer set search_path = public, pg_temp as $$
  select p.role from public.profiles p where p.id = auth.uid()
$$;

create function public.finance_crm_protect_profile_role()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if current_setting('finance_crm.bootstrap_admin', true) = 'on' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.role := 'Employee';
    return new;
  end if;

  if new.role is distinct from old.role then
    if auth.uid() is null then
      new.role := 'Employee';
    elsif public.finance_crm_current_role() is distinct from 'Admin'
       or old.id = auth.uid() then
      raise exception 'Only an existing Admin may change another user role.';
    end if;
  end if;
  return new;
end;
$$;

create trigger finance_crm_protect_profile_role
  before insert or update of role on public.profiles
  for each row execute function public.finance_crm_protect_profile_role();

create function public.finance_crm_current_employee_id()
returns uuid language sql stable security definer set search_path = public, pg_temp as $$
  select e.id from public.employees e where e.auth_user_id = auth.uid()
$$;

create function public.finance_crm_customer_visible(p_customer_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when public.finance_crm_current_role() = 'Admin' then true
    when public.finance_crm_current_role() in ('Manager', 'Employee') then exists (
      select 1
      from public.customers c
      where c.id = p_customer_id
        and (
          c.assigned_employee_id = public.finance_crm_current_employee_id()
          or exists (
            select 1
            from public.employees team
            where team.id = c.assigned_employee_id
              and team.manager_id = public.finance_crm_current_employee_id()
          )
        )
    )
    else false
  end
$$;

create function public.finance_crm_is_document_reviewer(p_user_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.profiles p
    where p.id = p_user_id and p.role = 'Document Reviewer'
  )
$$;

create function public.finance_crm_can_access_document(p_document_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1
    from public.customer_documents d
    where d.id = p_document_id
      and (
        public.finance_crm_customer_visible(d.customer_id)
        or d.reviewer_user_id = auth.uid()
      )
  )
$$;

create function public.finance_crm_can_read_storage_path(p_path text)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1
    from public.customer_documents d
    where d.storage_path = p_path
      and d.deleted_at is null
      and (
        public.finance_crm_customer_visible(d.customer_id)
        or d.reviewer_user_id = auth.uid()
      )
  )
$$;

create function public.finance_crm_can_upload_customer_path(p_path text)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select public.finance_crm_current_role() in ('Admin','Manager','Employee')
    and exists (
      select 1
      from public.customers c
      where p_path like 'customers/' || c.id::text || '/%'
        and public.finance_crm_customer_visible(c.id)
    )
$$;

create function public.finance_crm_can_manage_storage_path(p_path text)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1
    from public.customer_documents d
    where d.storage_path = p_path
      and d.deleted_at is null
      and public.finance_crm_customer_visible(d.customer_id)
      and (
        public.finance_crm_current_role() in ('Admin','Manager')
        or (public.finance_crm_current_role() = 'Employee' and d.uploaded_by = auth.uid())
      )
  )
$$;

create function public.finance_crm_can_delete_storage_path(p_path text)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1
    from public.customer_documents d
    where d.storage_path = p_path
      and public.finance_crm_customer_visible(d.customer_id)
      and (
        public.finance_crm_current_role() in ('Admin','Manager')
        or (public.finance_crm_current_role() = 'Employee' and d.uploaded_by = auth.uid())
      )
  )
$$;

create function public.finance_crm_protect_document_update()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if public.finance_crm_current_role() = 'Document Reviewer' then
    if (to_jsonb(new) - array['verification_status','verified_by','verification_date','rejection_reason','review_notes','updated_at'])
       is distinct from
       (to_jsonb(old) - array['verification_status','verified_by','verification_date','rejection_reason','review_notes','updated_at']) then
      raise exception 'Document reviewers may only update verification fields.';
    end if;
    if new.verification_status is distinct from old.verification_status
       and new.verified_by is distinct from auth.uid() then
      raise exception 'The reviewer must be recorded as the verifier.';
    end if;
  elsif public.finance_crm_current_role() = 'Employee' and old.uploaded_by = auth.uid() then
    if (to_jsonb(new) - array['is_current','replaced_by','deleted_at','updated_at'])
       is distinct from
       (to_jsonb(old) - array['is_current','replaced_by','deleted_at','updated_at']) then
      raise exception 'Employees may only replace or retire documents they uploaded.';
    end if;
  end if;
  return new;
end;
$$;

create trigger finance_crm_protect_document_update
  before update on public.customer_documents
  for each row execute function public.finance_crm_protect_document_update();

create function public.finance_crm_record_verification()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    insert into public.document_verification_history (
      document_id, action, previous_status, new_status, performed_by, rejection_reason, review_notes
    ) values (
      new.id, 'Uploaded', null, new.verification_status, new.uploaded_by, new.rejection_reason, new.review_notes
    );
    return new;
  end if;

  if new.verification_status is distinct from old.verification_status
     or new.rejection_reason is distinct from old.rejection_reason
     or new.review_notes is distinct from old.review_notes then
    insert into public.document_verification_history (
      document_id, action, previous_status, new_status, performed_by, rejection_reason, review_notes
    ) values (
      new.id, 'Verification review', old.verification_status, new.verification_status,
      coalesce(new.verified_by, auth.uid()), new.rejection_reason, new.review_notes
    );
  end if;
  return new;
end;
$$;

create trigger finance_crm_document_created_history
  after insert on public.customer_documents
  for each row execute function public.finance_crm_record_verification();
create trigger finance_crm_document_verification_history
  after update on public.customer_documents
  for each row execute function public.finance_crm_record_verification();

create function public.finance_crm_handle_new_user()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.profiles(id, email, full_name, role)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(nullif(new.raw_user_meta_data->>'full_name', ''), 'New User'),
    'Employee'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger finance_crm_on_auth_user_created
  after insert on auth.users
  for each row execute function public.finance_crm_handle_new_user();

revoke all on function public.finance_crm_set_updated_at() from public, anon, authenticated;
revoke all on function public.finance_crm_protect_profile_role() from public, anon, authenticated;
revoke all on function public.finance_crm_protect_document_update() from public, anon, authenticated;
revoke all on function public.finance_crm_record_verification() from public, anon, authenticated;
revoke all on function public.finance_crm_handle_new_user() from public, anon, authenticated;

revoke all on function public.finance_crm_current_role() from public, anon;
revoke all on function public.finance_crm_current_employee_id() from public, anon;
revoke all on function public.finance_crm_customer_visible(uuid) from public, anon;
revoke all on function public.finance_crm_is_document_reviewer(uuid) from public, anon;
revoke all on function public.finance_crm_can_access_document(uuid) from public, anon;
revoke all on function public.finance_crm_can_read_storage_path(text) from public, anon;
revoke all on function public.finance_crm_can_upload_customer_path(text) from public, anon;
revoke all on function public.finance_crm_can_manage_storage_path(text) from public, anon;
revoke all on function public.finance_crm_can_delete_storage_path(text) from public, anon;

grant execute on function public.finance_crm_current_role() to authenticated;
grant execute on function public.finance_crm_current_employee_id() to authenticated;
grant execute on function public.finance_crm_customer_visible(uuid) to authenticated;
grant execute on function public.finance_crm_is_document_reviewer(uuid) to authenticated;
grant execute on function public.finance_crm_can_access_document(uuid) to authenticated;
grant execute on function public.finance_crm_can_read_storage_path(text) to authenticated;
grant execute on function public.finance_crm_can_upload_customer_path(text) to authenticated;
grant execute on function public.finance_crm_can_manage_storage_path(text) to authenticated;
grant execute on function public.finance_crm_can_delete_storage_path(text) to authenticated;

alter table public.profiles enable row level security;
alter table public.employees enable row level security;
alter table public.customers enable row level security;
alter table public.finance_applications enable row level security;
alter table public.follow_ups enable row level security;
alter table public.customer_documents enable row level security;
alter table public.document_verification_history enable row level security;
alter table public.activity_logs enable row level security;

create policy profiles_read on public.profiles for select to authenticated
  using (
    id = auth.uid()
    or public.finance_crm_current_role() = 'Admin'
    or (
      public.finance_crm_current_role() = 'Manager'
      and exists (
        select 1 from public.employees e
        where e.auth_user_id = profiles.id
          and e.manager_id = public.finance_crm_current_employee_id()
      )
    )
  );
create policy profiles_admin_update_others on public.profiles for update to authenticated
  using (public.finance_crm_current_role() = 'Admin' and id <> auth.uid())
  with check (public.finance_crm_current_role() = 'Admin' and id <> auth.uid());

create policy employees_read on public.employees for select to authenticated
  using (
    auth_user_id = auth.uid()
    or public.finance_crm_current_role() = 'Admin'
    or (
      public.finance_crm_current_role() = 'Manager'
      and (
        manager_id = public.finance_crm_current_employee_id()
        or id = public.finance_crm_current_employee_id()
      )
    )
  );
create policy employees_admin_insert on public.employees for insert to authenticated
  with check (public.finance_crm_current_role() = 'Admin');
create policy employees_admin_update on public.employees for update to authenticated
  using (public.finance_crm_current_role() = 'Admin')
  with check (public.finance_crm_current_role() = 'Admin');
create policy employees_admin_delete on public.employees for delete to authenticated
  using (public.finance_crm_current_role() = 'Admin');

create policy customers_read on public.customers for select to authenticated
  using (public.finance_crm_customer_visible(id));
create policy customers_insert on public.customers for insert to authenticated
  with check (
    public.finance_crm_current_role() = 'Admin'
    or (
      public.finance_crm_current_role() = 'Manager'
      and (
        assigned_employee_id = public.finance_crm_current_employee_id()
        or exists (
          select 1 from public.employees team
          where team.id = assigned_employee_id
            and team.manager_id = public.finance_crm_current_employee_id()
        )
      )
    )
    or (
      public.finance_crm_current_role() = 'Employee'
      and assigned_employee_id = public.finance_crm_current_employee_id()
    )
  );
create policy customers_update on public.customers for update to authenticated
  using (public.finance_crm_customer_visible(id))
  with check (public.finance_crm_customer_visible(id));
create policy customers_admin_delete on public.customers for delete to authenticated
  using (public.finance_crm_current_role() = 'Admin');

create policy applications_read on public.finance_applications for select to authenticated
  using (public.finance_crm_customer_visible(customer_id));
create policy applications_insert on public.finance_applications for insert to authenticated
  with check (
    public.finance_crm_current_role() in ('Admin','Manager','Employee')
    and public.finance_crm_customer_visible(customer_id)
  );
create policy applications_update on public.finance_applications for update to authenticated
  using (public.finance_crm_customer_visible(customer_id))
  with check (public.finance_crm_customer_visible(customer_id));
create policy applications_admin_delete on public.finance_applications for delete to authenticated
  using (public.finance_crm_current_role() = 'Admin');

create policy followups_read on public.follow_ups for select to authenticated
  using (public.finance_crm_customer_visible(customer_id));
create policy followups_insert on public.follow_ups for insert to authenticated
  with check (
    public.finance_crm_current_role() in ('Admin','Manager','Employee')
    and public.finance_crm_customer_visible(customer_id)
  );
create policy followups_update on public.follow_ups for update to authenticated
  using (public.finance_crm_customer_visible(customer_id))
  with check (public.finance_crm_customer_visible(customer_id));
create policy followups_admin_delete on public.follow_ups for delete to authenticated
  using (public.finance_crm_current_role() = 'Admin');

create policy documents_read on public.customer_documents for select to authenticated
  using (
    deleted_at is null
    and (
      public.finance_crm_customer_visible(customer_id)
      or reviewer_user_id = auth.uid()
    )
  );
create policy documents_insert on public.customer_documents for insert to authenticated
  with check (
    public.finance_crm_current_role() in ('Admin','Manager','Employee')
    and public.finance_crm_customer_visible(customer_id)
    and (
      reviewer_user_id is null
      or public.finance_crm_is_document_reviewer(reviewer_user_id)
    )
  );
create policy documents_update on public.customer_documents for update to authenticated
  using (
    deleted_at is null
    and (
      (
        public.finance_crm_customer_visible(customer_id)
        and (
          public.finance_crm_current_role() in ('Admin','Manager')
          or (public.finance_crm_current_role() = 'Employee' and uploaded_by = auth.uid())
        )
      )
      or reviewer_user_id = auth.uid()
    )
  )
  with check (
    (
      public.finance_crm_customer_visible(customer_id)
      and (
        public.finance_crm_current_role() in ('Admin','Manager')
        or (public.finance_crm_current_role() = 'Employee' and uploaded_by = auth.uid())
      )
    )
    or reviewer_user_id = auth.uid()
  );

create policy verification_history_read on public.document_verification_history for select to authenticated
  using (public.finance_crm_can_access_document(document_id));

create policy activity_read on public.activity_logs for select to authenticated
  using (public.finance_crm_current_role() in ('Admin','Manager'));
create policy activity_insert on public.activity_logs for insert to authenticated
  with check (actor_id = auth.uid());

do $storage_bucket_setup$
begin
  if not exists (select 1 from storage.buckets where id = 'customer-documents') then
    insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
    values ('customer-documents','customer-documents',false,10485760,array['application/pdf','image/jpeg','image/png']);
  end if;
end;
$storage_bucket_setup$;

create policy finance_crm_storage_select on storage.objects for select to authenticated
  using (bucket_id = 'customer-documents' and public.finance_crm_can_read_storage_path(name));
create policy finance_crm_storage_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'customer-documents' and public.finance_crm_can_upload_customer_path(name));
create policy finance_crm_storage_update on storage.objects for update to authenticated
  using (bucket_id = 'customer-documents' and public.finance_crm_can_manage_storage_path(name))
  with check (bucket_id = 'customer-documents' and public.finance_crm_can_manage_storage_path(name));
create policy finance_crm_storage_delete on storage.objects for delete to authenticated
  using (bucket_id = 'customer-documents' and public.finance_crm_can_delete_storage_path(name));

create policy finance_crm_storage_guard_select on storage.objects as restrictive for select to public
  using (bucket_id <> 'customer-documents' or public.finance_crm_can_read_storage_path(name));
create policy finance_crm_storage_guard_insert on storage.objects as restrictive for insert to public
  with check (bucket_id <> 'customer-documents' or public.finance_crm_can_upload_customer_path(name));
create policy finance_crm_storage_guard_update on storage.objects as restrictive for update to public
  using (bucket_id <> 'customer-documents' or public.finance_crm_can_manage_storage_path(name))
  with check (bucket_id <> 'customer-documents' or public.finance_crm_can_manage_storage_path(name));
create policy finance_crm_storage_guard_delete on storage.objects as restrictive for delete to public
  using (bucket_id <> 'customer-documents' or public.finance_crm_can_delete_storage_path(name));
