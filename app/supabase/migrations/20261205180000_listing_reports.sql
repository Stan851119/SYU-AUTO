-- Anonymous reports contain no contact information, message, token, or reporter identifier.
create table public.listing_reports (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.car_listings(id) on delete cascade,
  reason text not null check (reason in ('scam', 'wrong_info', 'sold')),
  status text not null default 'pending' check (status in ('pending', 'dismissed')),
  created_at timestamptz not null default now()
);
create index listing_reports_listing_idx on public.listing_reports (listing_id);
create index listing_reports_pending_idx on public.listing_reports (created_at, id) where status = 'pending';

alter table public.listing_reports enable row level security;
revoke all on public.listing_reports from public, anon, authenticated, service_role;
grant select on public.listing_reports to authenticated;
grant update (status) on public.listing_reports to authenticated;
grant insert (listing_id, reason) on public.listing_reports to service_role;

create policy "Admins can read listing reports" on public.listing_reports
  for select to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');

-- Column privileges and RLS together allow only a pending -> dismissed transition.
create policy "Admins can dismiss pending listing reports" on public.listing_reports
  for update to authenticated
  using (status = 'pending' and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin')
  with check (status = 'dismissed' and ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');

create table private.listing_report_quotas (
  scope text not null check (scope in ('global-hour', 'listing-hour')),
  quota_key text not null,
  bucket timestamptz not null,
  requests integer not null check (requests > 0),
  primary key (scope, quota_key, bucket)
);
create index listing_report_quota_bucket_idx on private.listing_report_quotas (bucket);
alter table private.listing_report_quotas enable row level security;
revoke all on private.listing_report_quotas from public, anon, authenticated, service_role;
grant select, insert, update on private.listing_report_quotas to service_role;

create function public.file_listing_report(target_listing uuid, report_reason text)
returns text language plpgsql security invoker set search_path = pg_catalog as $$
declare
  used integer;
  report_hour timestamptz := date_trunc('hour', now(), 'UTC');
begin
  if target_listing is null or report_reason is null or report_reason not in ('scam', 'wrong_info', 'sold') then
    raise exception 'Invalid report' using errcode = '22023';
  end if;

  -- Hold a shared lock across the INSERT so archival cannot race the active-status check.
  perform 1 from public.car_listings l where l.id = target_listing and l.status = 'active' for share;
  if not found then return 'inactive'; end if;

  begin
    -- Lock quota buckets in consistent order; an exceeded cap rolls back both increments.
    insert into private.listing_report_quotas as q(scope, quota_key, bucket, requests)
    values ('global-hour', '-', report_hour, 1)
    on conflict (scope, quota_key, bucket) do update set requests = q.requests + 1
    where q.requests < 60 returning requests into used;
    if used is null then raise exception 'Report quota reached' using errcode = 'MLR01'; end if;

    insert into private.listing_report_quotas as q(scope, quota_key, bucket, requests)
    values ('listing-hour', target_listing::text, report_hour, 1)
    on conflict (scope, quota_key, bucket) do update set requests = q.requests + 1
    where q.requests < 5 returning requests into used;
    if used is null then raise exception 'Report quota reached' using errcode = 'MLR01'; end if;

    insert into public.listing_reports (listing_id, reason) values (target_listing, report_reason);
    return 'accepted';
  exception when sqlstate 'MLR01' then return 'limited';
  end;
end;
$$;
revoke all on function public.file_listing_report(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.file_listing_report(uuid, text) to service_role;

-- pg_cron is already required by the marketplace security controls migration.
select cron.schedule('mmc-listing-report-quota-cleanup', '35 1 * * *',
  $job$ delete from private.listing_report_quotas where bucket < now() - interval '2 days'; $job$);
