-- Safe demonstration data only. Run after creating at least one admin auth user/profile.
-- Replace employee IDs locally with IDs from your Supabase auth system before use.

insert into public.employees (id, full_name, email, mobile_number, department, designation, role, account_status, joining_date)
values
  ('00000000-0000-4000-8000-000000000101','Demo Manager','demo.manager@example.com','9000000101','Sales','Sales Manager','Manager','Active','2026-01-10'),
  ('00000000-0000-4000-8000-000000000102','Demo Employee','demo.employee@example.com','9000000102','Sales','Relationship Executive','Employee','Active','2026-02-15')
on conflict (email) do nothing;

insert into public.customers (id, full_name, mobile_number, email, city, state, employment_type, company_name, monthly_income, finance_requirement, lead_source, assigned_employee_id, customer_status)
values
  ('10000000-0000-4000-8000-000000000001','Sample Customer One','9000000201','customer.one@example.com','Mumbai','Maharashtra','Salaried','Example Company',75000,'Personal finance requirement','Website','00000000-0000-4000-8000-000000000102','New'),
  ('10000000-0000-4000-8000-000000000002','Sample Customer Two','9000000202','customer.two@example.com','Pune','Maharashtra','Self Employed','Example Services',120000,'Business finance requirement','Referral','00000000-0000-4000-8000-000000000102','Contacted')
on conflict (mobile_number) do nothing;

insert into public.finance_applications (customer_id, finance_type, requested_amount, assigned_employee_id, application_status)
values
  ('10000000-0000-4000-8000-000000000001','Personal Finance',500000,'00000000-0000-4000-8000-000000000102','New'),
  ('10000000-0000-4000-8000-000000000002','Business Finance',1500000,'00000000-0000-4000-8000-000000000102','Documents Pending');

insert into public.follow_ups (customer_id, assigned_employee_id, follow_up_date, follow_up_time, follow_up_type, contact_method, follow_up_notes)
values
  ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000102',current_date,'11:00','Phone Call','Phone','Demonstration follow-up for initial discussion'),
  ('10000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000102',current_date + 1,'15:30','Document Reminder','WhatsApp','Demonstration document reminder');
