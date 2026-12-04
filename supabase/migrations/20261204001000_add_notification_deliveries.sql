create table public.notification_deliveries (
  kind text not null,
  event_key text not null,
  retry_key uuid not null default gen_random_uuid(),
  payload jsonb,
  scheduled_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  next_attempt_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '15 minutes',
  attempts integer not null default 0,
  sent_at timestamptz,
  failed_at timestamptz,
  last_error text,
  primary key (kind, event_key)
);

alter table public.notification_deliveries enable row level security;
revoke all on public.notification_deliveries from public, anon, authenticated;
grant select, insert, update on public.notification_deliveries to service_role;

create function public.claim_notification_delivery(p_kind text)
returns setof public.notification_deliveries
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
begin
  update public.notification_deliveries
  set failed_at = now(), payload = null, last_error = coalesce(last_error, 'delivery_expired')
  where kind = p_kind and sent_at is null and failed_at is null
    and next_attempt_at <= now() and (expires_at <= now() or attempts >= 4);

  return query
  with candidate as (
    select event_key from public.notification_deliveries
    where kind = p_kind and sent_at is null and failed_at is null and next_attempt_at <= now()
      and expires_at > now() and attempts < 4
    order by next_attempt_at, event_key
    limit 1 for update skip locked
  )
  update public.notification_deliveries d
  set attempts = attempts + 1, next_attempt_at = now() + interval '2 minutes'
  from candidate c where d.kind = p_kind and d.event_key = c.event_key
  returning d.*;
end;
$$;

revoke all on function public.claim_notification_delivery(text) from public, anon, authenticated;
grant execute on function public.claim_notification_delivery(text) to service_role;

create function public.get_registration_open_delivery_candidates(p_window_start timestamptz, p_window_end timestamptz)
returns setof jsonb
language sql stable
set search_path = pg_catalog, pg_temp
as $$
  select to_jsonb(c) || jsonb_build_object('opens_at', (
    case c.notification_type
      when 'season' then s.season_open_date + s.season_open_time
      when 'late-season' then s.season_late_open_date + s.season_late_open_time
      else (c.activity_date - s.pickup_open_days_before) + s.pickup_open_time
    end
  ) at time zone 'Asia/Taipei')
  from public.list_registration_open_notification_candidates(p_window_start, p_window_end) c
  join public.seasons s on s.id = c.season_id;
$$;

revoke all on function public.get_registration_open_delivery_candidates(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.get_registration_open_delivery_candidates(timestamptz, timestamptz) to service_role;
