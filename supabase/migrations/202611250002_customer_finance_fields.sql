do $customer_data_preflight$
declare
  invalid_customer_codes text;
  duplicate_customer_codes text;
  conflicting_index regclass;
begin
  if to_regclass('public.customers') is null then
    raise exception 'Migration 202611250001_init.sql must be applied before this customer-fields migration.';
  end if;

  if to_regclass('public.customer_documents') is null then
    raise exception 'Migration 202611250001_init.sql must be applied before this customer-fields migration.';
  end if;

  select string_agg(customer_code, ', ')
  into invalid_customer_codes
  from (
    select customer_code
    from public.customers
    where nullif(regexp_replace(mobile_number, '[^0-9]', '', 'g'), '') is null
    order by customer_code
    limit 10
  ) invalid_rows;

  if invalid_customer_codes is not null then
    raise exception 'Cannot enforce normalized mobile uniqueness: these customer IDs have no numeric digits: %. Review those records first; no rows were changed.',
      invalid_customer_codes;
  end if;

  select string_agg(customer_code, ', ')
  into duplicate_customer_codes
  from (
    select c.customer_code
    from public.customers c
    where regexp_replace(c.mobile_number, '[^0-9]', '', 'g') in (
      select regexp_replace(mobile_number, '[^0-9]', '', 'g')
      from public.customers
      group by regexp_replace(mobile_number, '[^0-9]', '', 'g')
      having count(*) > 1
    )
    order by c.customer_code
    limit 10
  ) duplicate_rows;

  if duplicate_customer_codes is not null then
    raise exception 'Cannot enforce normalized mobile uniqueness: duplicate customer IDs include %. Resolve duplicates without deleting customer records, then retry.',
      duplicate_customer_codes;
  end if;

  select to_regclass('public.customers_normalized_mobile_unique')
  into conflicting_index;
  if conflicting_index is not null then
    raise exception 'Index customers_normalized_mobile_unique already exists. Inspect it before applying this migration.';
  end if;
end;
$customer_data_preflight$;

alter table public.customers
  add column if not exists finance_type text,
  add column if not exists required_finance_amount numeric(14,2);

alter table public.customers
  add constraint customers_required_finance_amount_check
    check (required_finance_amount is null or required_finance_amount > 0);

create unique index customers_normalized_mobile_unique
  on public.customers (regexp_replace(mobile_number, '[^0-9]', '', 'g'));
