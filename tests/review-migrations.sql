\set ON_ERROR_STOP on
begin;

-- Minimal Supabase contract for these migrations. Historical migrations depend
-- on tables that predate the repository; never run this fixture on app data.
create role anon;
create role authenticated;
create role service_role bypassrls;
create publication supabase_realtime;
create table public.seasons (
  id bigint primary key, end_time time, season_enabled boolean,
  season_open_date date, season_open_time time, season_late_open_date date,
  season_late_open_time time, pickup_open_days_before integer, pickup_open_time time,
  title text, ac_enabled boolean, ac_fee numeric, season_fee_per_session numeric, season_half_year_fee_per_session numeric
);
create table public.members (id uuid primary key, user_id text, role text, approved_at timestamptz);
create table public.activity_dates (id bigint primary key, season_id bigint, activity_date date);
create table public.registrations (
  id uuid primary key, season_id bigint, activity_date_id bigint, member_id uuid,
  cancelled_at timestamptz, created_at timestamptz, season_plan text, paid_court boolean, paid_ac boolean
);
create table public.registration_guests (id uuid primary key, season_id bigint);
create table public.season_registration_date_statuses (
  registration_id uuid, activity_date_id bigint, is_on_leave boolean, leave_submitted_at timestamptz, rejoined_at timestamptz
);
grant all on all tables in schema public to service_role;
grant select on all tables in schema public to anon, authenticated;

create function public.list_activities(text, integer, timestamptz, date, timestamptz, bigint)
returns bigint language sql as $$ select count(*) from public.registrations $$;
create function public.get_activity_registration(uuid) returns jsonb language sql as $$ select '{}'::jsonb $$;
create function public.get_activity_page(bigint, bigint) returns jsonb language sql as $$
  select jsonb_set('{"activity":{"id":1,"selected_activity_date":"2099-01-01"},"pickup_registrations":[],"season_registrations":[
    {"user_id":"line-test-user","display_name":"Player","paid_court":true,"leave_dates":["2099-01-01","2099-01-02"],"guests":[]}
  ]}'::jsonb, '{activity,selected_activity_date}', to_jsonb(case when $2 = 2 then '2020-01-01' else '2099-01-01' end))
$$;
create function public.list_registration_open_notification_candidates(timestamptz, timestamptz)
returns table(season_id bigint, activity_date date, notification_type text)
language sql as $$ select 1::bigint, date '2099-01-01', 'pickup'::text $$;
create function public.season_plan_covers_date(text, date, date) returns boolean language sql as $$ select true $$;
create function public.activity_season_quarter_cutoff(bigint) returns date language sql as $$ select date '2099-04-01' $$;
create function public.pickup_guest_invitation_limit(date, integer, timestamptz) returns integer language sql as $$ select 2 $$;
create function public.set_season_registration_date_status_v3(uuid, bigint, boolean, timestamptz)
returns void language sql as $$ insert into public.season_registration_date_statuses values ($1, $2, $3, $4, null) $$;
create function public.write_registration_guests_v1(bigint, bigint, uuid, jsonb, integer)
returns void language plpgsql as $$ begin
  if jsonb_array_length($4) > $5 then raise exception 'guest_limit'; end if;
end $$;
create function public.save_registration_action_v1(text, text, text, bigint, date, integer, integer, jsonb, timestamptz)
returns void language plpgsql as $$ begin end $$;
create function public.write_registration_v3(uuid, jsonb)
returns uuid language sql as $$
  update public.registrations set cancelled_at = ($2 ->> 'cancelled_at')::timestamptz where id = $1 returning id
$$;

\ir ../supabase/migrations/20261204000000_guard_registration_sessions.sql
\ir ../supabase/migrations/20261204001000_add_notification_deliveries.sql
\ir ../supabase/migrations/20261204002000_scope_registration_reads.sql

insert into public.seasons (id, end_time, season_enabled, pickup_open_days_before, pickup_open_time)
values (1, '12:00', true, 1, '12:00');
insert into public.members values ('00000000-0000-0000-0000-000000000001', 'line-test-user', 'member', now());
insert into public.activity_dates values (1, 1, '2099-01-01');
insert into public.registrations values (
  '00000000-0000-0000-0000-000000000002', 1, null, '00000000-0000-0000-0000-000000000001', null, now(), 'quarter', true, false
);

set local role anon;
do $$
declare
  entry jsonb;
begin
  if has_table_privilege(current_user, 'public.members', 'select')
    or has_table_privilege(current_user, 'public.registrations', 'select')
    or has_table_privilege(current_user, 'public.registration_guests', 'select')
    or has_table_privilege(current_user, 'public.season_registration_date_statuses', 'select')
    or has_function_privilege(current_user, 'public.get_activity_page(bigint,bigint)', 'execute')
    or has_function_privilege(current_user, 'public.get_my_registration_sources(text)', 'execute') then
    raise exception 'private registration data is exposed';
  end if;
  entry := public.get_public_registration_roster(1, 1, false) #> '{season_registrations,0}';
  if entry ->> 'user_id' is null or entry ->> 'user_id' = 'line-test-user' or entry ->> 'paid_court' is not null
    or entry -> 'leave_dates' <> '["2099-01-01"]'::jsonb then
    raise exception 'invalid public roster entry: %', entry;
  end if;
  if public.get_public_registration_roster(1, 2, false) -> 'season_registrations' <> '[]'::jsonb then
    raise exception 'ended public roster is exposed';
  end if;
  if (select revision from public.registration_roster_revisions where season_id = 1) <> 1 then
    raise exception 'missing public revision';
  end if;
end $$;
reset role;

set local role service_role;
do $$
declare
  member_id uuid := '00000000-0000-0000-0000-000000000001';
  registration_id uuid := '00000000-0000-0000-0000-000000000002';
  result boolean;
begin
  if public.get_my_registration_sources('line-test-user') #>> '{registrations,0,paid_court}' is distinct from 'true'
    or public.get_my_registration_sources('another-user') -> 'registrations' <> '[]'::jsonb then
    raise exception 'invalid scoped record';
  end if;
  if public.get_registration_roster(1, 2, false, 'line-test-user') #>> '{season_registrations,0,paid_court}' is distinct from 'true' then
    raise exception 'member lost access to own ended registration';
  end if;
  if public.registration_session_has_ended('2026-12-04', '13:00', '2026-12-04 14:00:00+08')
    or not public.registration_session_has_ended('2026-12-04', '13:00', '2026-12-04 14:00:01+08') then
    raise exception 'incorrect Taiwan session end boundary';
  end if;
  begin
    perform public.save_registration_action_v1('line-test-user', 'Player', null, 1, '2020-01-01', 0, 0, '[]', now());
    raise exception 'ended signup accepted';
  exception when raise_exception then
    if sqlerrm <> 'registration_closed' then raise; end if;
  end;
  begin
    perform public.save_season_leave_action_v1(1, 1, member_id, registration_id, true, '[{},{},{}]');
    raise exception 'oversized guest change accepted';
  exception when raise_exception then
    if sqlerrm <> 'guest_limit' then raise; end if;
  end;
  if exists (select 1 from public.season_registration_date_statuses) then
    raise exception 'leave change failed to roll back';
  end if;
  result := public.save_season_leave_action_v1(1, 1, member_id, registration_id, true, '[]');
  if result is distinct from true or public.save_season_leave_action_v1(1, 1, member_id, registration_id, true, '[]') is distinct from false then
    raise exception 'a repeated leave must enqueue at most one notice';
  end if;
  insert into public.notification_deliveries(kind, event_key, payload) values ('test', 'session', '{}');
  insert into public.notification_deliveries(kind, event_key, payload) values ('test', 'session', '{}') on conflict do nothing;
  if (select count(*) from public.claim_notification_delivery('test')) <> 1 then raise exception 'not claimed'; end if;
  if exists (select 1 from public.claim_notification_delivery('test')) then raise exception 'claimed during lease'; end if;
end $$;
reset role;
rollback;
