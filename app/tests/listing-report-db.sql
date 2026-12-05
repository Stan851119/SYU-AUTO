-- Run as postgres ONLY against isolated staging/local Supabase, after migrations.
-- All test listings, reports, changes to quota buckets and auth fixture roll back.
begin;

select set_config('mmc_test.seller', gen_random_uuid()::text, true);
select set_config('mmc_test.active', gen_random_uuid()::text, true);
select set_config('mmc_test.inactive', gen_random_uuid()::text, true);
select set_config('mmc_test.other', gen_random_uuid()::text, true);

insert into auth.users (id, email)
values (current_setting('mmc_test.seller')::uuid, current_setting('mmc_test.seller') || '@example.invalid');
insert into public.car_listings (id, seller_id, make, model, year, mileage_km, price_eur, fuel, gearbox, body, city, status)
select current_setting('mmc_test.' || fixture)::uuid, current_setting('mmc_test.seller')::uuid,
  'Test', 'Fixture', 2025, 100, 10000, 'Бензин', 'Ръчна', 'Седан', 'Бургас', status
from (values ('active', 'active'), ('inactive', 'pending'), ('other', 'active')) as test(fixture, status);

-- Reserve a deterministic UTC-hour starting point in the rollback-only fixture.
delete from private.listing_report_quotas where scope = 'global-hour' and bucket = date_trunc('hour', now(), 'UTC');
do $$
begin
  if has_table_privilege('anon', 'public.listing_reports', 'select, insert, update, delete')
    or has_table_privilege('authenticated', 'public.listing_reports', 'insert, delete, truncate')
    or has_function_privilege('anon', 'public.file_listing_report(uuid,text)', 'execute')
    or has_function_privilege('authenticated', 'public.file_listing_report(uuid,text)', 'execute') then
    raise exception 'Unexpected public/moderator grants';
  end if;
end $$;

set local role service_role;
do $$
declare active uuid := current_setting('mmc_test.active')::uuid;
declare inactive uuid := current_setting('mmc_test.inactive')::uuid;
declare other uuid := current_setting('mmc_test.other')::uuid;
begin
  if public.file_listing_report(inactive, 'sold') <> 'inactive'
      or public.file_listing_report(gen_random_uuid(), 'sold') <> 'inactive' then
    raise exception 'Inactive and missing listings must have the same generic response';
  end if;
  for i in 1..5 loop
    if public.file_listing_report(active, 'scam') <> 'accepted' then
      raise exception 'Expected a report under the listing cap';
    end if;
  end loop;
  if public.file_listing_report(active, 'sold') <> 'limited' then
    raise exception 'Expected the listing cap';
  end if;
  if (select requests from private.listing_report_quotas where scope = 'global-hour' and bucket = date_trunc('hour', now(), 'UTC')) <> 5 then
    raise exception 'Rejected listing quota must roll back the global increment';
  end if;
  update private.listing_report_quotas set requests = 60 where scope = 'global-hour' and bucket = date_trunc('hour', now(), 'UTC');
  if public.file_listing_report(other, 'sold') <> 'limited' then
    raise exception 'Expected the cross-listing global cap';
  end if;
end $$;

reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"user_metadata":{"role":"admin"},"app_metadata":{}}', true);
do $$
declare changed integer;
begin
  if exists (select 1 from public.listing_reports where listing_id = current_setting('mmc_test.active')::uuid) then
    raise exception 'An unprivileged user can read a report';
  end if;
  update public.listing_reports set status = 'dismissed' where listing_id = current_setting('mmc_test.active')::uuid;
  get diagnostics changed = row_count;
  if changed <> 0 then raise exception 'An unprivileged user can dismiss a report'; end if;
end $$;

select set_config('request.jwt.claims', '{"app_metadata":{"role":"admin"}}', true);
do $$
declare rid uuid;
declare changed integer;
begin
  select id into rid from public.listing_reports where listing_id = current_setting('mmc_test.active')::uuid limit 1;
  if rid is null then raise exception 'Admin cannot read reports'; end if;
  begin
    update public.listing_reports set reason = 'sold' where id = rid;
    raise exception 'Admin unexpectedly rewrote the report';
  exception when insufficient_privilege then null;
  end;
  update public.listing_reports set status = 'dismissed' where id = rid;
  get diagnostics changed = row_count;
  if changed <> 1 then raise exception 'Admin cannot dismiss a pending report'; end if;
  update public.listing_reports set status = 'pending' where id = rid;
  get diagnostics changed = row_count;
  if changed <> 0 then raise exception 'Admin unexpectedly reopened a dismissed report'; end if;
  if not exists (
    select 1 from public.car_listings where id = current_setting('mmc_test.active')::uuid and status = 'active'
  ) then raise exception 'Report intake or dismissal changed the listing status'; end if;
end $$;

rollback;
