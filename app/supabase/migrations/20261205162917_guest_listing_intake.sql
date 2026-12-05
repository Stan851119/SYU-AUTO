-- Guest intake never writes through a visitor role. This quota is service-role-only.
create table private.guest_listing_quotas (
  scope text not null check (scope in ('global-hour', 'phone-day')),
  quota_key text not null,
  bucket timestamptz not null,
  requests integer not null check (requests > 0),
  primary key (scope, quota_key, bucket)
);

alter table private.guest_listing_quotas enable row level security;
revoke all on private.guest_listing_quotas from public, anon, authenticated;
grant select, insert, update on private.guest_listing_quotas to service_role;
create index guest_listing_quota_bucket_idx on private.guest_listing_quotas (bucket);

create function public.claim_guest_listing_quota(phone_hash text)
returns boolean language plpgsql security invoker set search_path = pg_catalog as $$
declare used integer;
begin
  if phone_hash is null or phone_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid quota key' using errcode = '22023';
  end if;
  -- Shared global row first gives a consistent lock order. If either cap rejects,
  -- roll back BOTH increments in this exception subtransaction.
  begin
    insert into private.guest_listing_quotas as q(scope, quota_key, bucket, requests)
    values ('global-hour', '-', date_trunc('hour', now(), 'UTC'), 1)
    on conflict (scope, quota_key, bucket) do update set requests=q.requests+1
    where q.requests<30 returning requests into used;
    if used is null then raise exception 'Guest quota reached' using errcode = 'MGL01'; end if;

    insert into private.guest_listing_quotas as q(scope, quota_key, bucket, requests)
    values ('phone-day', phone_hash, date_trunc('day', now(), 'UTC'), 1)
    on conflict (scope, quota_key, bucket) do update set requests=q.requests+1
    where q.requests<3 returning requests into used;
    if used is null then raise exception 'Guest quota reached' using errcode = 'MGL01'; end if;
    return true;
  exception when sqlstate 'MGL01' then return false;
  end;
end;
$$;
revoke all on function public.claim_guest_listing_quota(text) from public, anon, authenticated;
grant execute on function public.claim_guest_listing_quota(text) to service_role;

-- pg_cron is already required by the marketplace security controls migration.
select cron.schedule('mmc-guest-quota-cleanup', '25 1 * * *',
  $job$ delete from private.guest_listing_quotas where bucket < now() - interval '2 days'; $job$);
