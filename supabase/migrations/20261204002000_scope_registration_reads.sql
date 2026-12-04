-- These existing functions return activity metadata and occupancy counts only.
alter function public.list_activities(text, integer, timestamptz, date, timestamptz, bigint) security definer;
alter function public.list_activities(text, integer, timestamptz, date, timestamptz, bigint) set search_path = pg_catalog, pg_temp;

create function public.registration_roster_entry(p_entry jsonb, p_season bigint, p_date text, p_viewer text)
returns jsonb
language sql stable
set search_path = pg_catalog, pg_temp
as $$
  select jsonb_build_object(
    'id', p_entry -> 'id',
    'is_self_registration', p_entry -> 'is_self_registration',
    'season_id', p_season,
    'activity_date_id', p_entry -> 'activity_date_id',
    'activity_date', p_entry -> 'activity_date',
    'user_id', case when p_entry ->> 'user_id' = p_viewer then p_viewer
      else 'roster-' || md5(p_season::text || ':' || m.id::text) end,
    'display_name', p_entry -> 'display_name',
    'picture_url', p_entry -> 'picture_url',
    'member_gender', p_entry -> 'member_gender',
    'created_at', p_entry -> 'created_at',
    'cancelled_at', p_entry -> 'cancelled_at',
    'season_plan', p_entry -> 'season_plan',
    'paid_court', case when p_entry ->> 'user_id' = p_viewer then p_entry -> 'paid_court' end,
    'paid_ac', case when p_entry ->> 'user_id' = p_viewer then p_entry -> 'paid_ac' end,
    'leave_dates', case when (p_entry -> 'leave_dates') ? p_date then jsonb_build_array(p_date) else '[]'::jsonb end,
    'leave_times', case when (p_entry -> 'leave_times') ? p_date then jsonb_build_object(p_date, p_entry -> 'leave_times' -> p_date) else '{}'::jsonb end,
    'rejoin_times', case when (p_entry -> 'rejoin_times') ? p_date then jsonb_build_object(p_date, p_entry -> 'rejoin_times' -> p_date) else '{}'::jsonb end,
    'guests', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', guest -> 'id', 'name', guest -> 'name', 'gender', guest -> 'gender',
        'created_at', guest -> 'created_at', 'cancelled_at', guest -> 'cancelled_at',
        'paid_court', case when p_entry ->> 'user_id' = p_viewer then guest -> 'paid_court' end,
        'paid_ac', case when p_entry ->> 'user_id' = p_viewer then guest -> 'paid_ac' end
      ) order by ord)
      from jsonb_array_elements(coalesce(p_entry -> 'guests', '[]'::jsonb)) with ordinality as guests(guest, ord)
    ), '[]'::jsonb)
  ) from public.members m where m.user_id = p_entry ->> 'user_id';
$$;

create function public.get_registration_roster(p_activity_id bigint, p_activity_date_id bigint, p_season_page boolean, p_viewer text)
returns jsonb
language sql stable
set search_path = pg_catalog, pg_temp
as $$
  with page as (
    select public.get_activity_page(p_activity_id, p_activity_date_id) as data
  ), context as (
    select data, (data -> 'activity' ->> 'id')::bigint as season_id,
      data -> 'activity' ->> 'selected_activity_date' as selected_date,
      public.registration_session_has_ended(
        case when p_season_page then (
          select max(d.activity_date) from public.activity_dates d where d.season_id = (data -> 'activity' ->> 'id')::bigint
        ) else (data -> 'activity' ->> 'selected_activity_date')::date end,
        (data -> 'activity' ->> 'end_time')::time,
        statement_timestamp()
      ) as session_ended
    from page where data is not null
  )
  select jsonb_build_object(
    'activity', data -> 'activity',
    'pickup_registrations', case when p_season_page then '[]'::jsonb else coalesce((
      select jsonb_agg(public.registration_roster_entry(entry, season_id, selected_date, p_viewer) order by ord)
      from jsonb_array_elements(data -> 'pickup_registrations') with ordinality as entries(entry, ord)
      where not coalesce(session_ended, false) or entry ->> 'user_id' = p_viewer
    ), '[]'::jsonb) end,
    'season_registrations', coalesce((
      select jsonb_agg(public.registration_roster_entry(entry, season_id, case when not p_season_page then selected_date end, p_viewer) order by ord)
      from jsonb_array_elements(data -> 'season_registrations') with ordinality as entries(entry, ord)
      where not coalesce(session_ended, false) or entry ->> 'user_id' = p_viewer
    ), '[]'::jsonb)
  ) from context;
$$;

create function public.get_public_registration_roster(p_activity_id bigint, p_activity_date_id bigint, p_season_page boolean)
returns jsonb
language sql stable security definer
set search_path = pg_catalog, pg_temp
as $$
  select public.get_registration_roster(p_activity_id, p_activity_date_id, p_season_page, null);
$$;

create function public.get_my_registration_sources(p_user_id text)
returns jsonb
language sql stable
set search_path = pg_catalog, pg_temp
as $$
  with own as (
    select r.id, r.season_id, r.activity_date_id, r.paid_court, r.paid_ac, r.season_plan, r.created_at
    from public.registrations r join public.members m on m.id = r.member_id
    where m.user_id = p_user_id and r.cancelled_at is null
  ), seasons as (
    select s.id, s.title, s.end_time, s.ac_enabled, s.ac_fee, s.season_fee_per_session, s.season_half_year_fee_per_session
    from public.seasons s where s.id in (select season_id from own)
  )
  select jsonb_build_object(
    'registrations', coalesce((select jsonb_agg(own) from own), '[]'::jsonb),
    'activities', coalesce((select jsonb_agg(seasons) from seasons), '[]'::jsonb),
    'seasonActivityDates', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'season_id', d.season_id, 'activity_date', d.activity_date) order by d.activity_date)
      from public.activity_dates d where d.season_id in (select season_id from own where activity_date_id is null)), '[]'::jsonb),
    'pickupActivityDates', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'season_id', d.season_id, 'activity_date', d.activity_date))
      from public.activity_dates d where d.id in (select activity_date_id from own)), '[]'::jsonb),
    'leaveDates', coalesce((select jsonb_agg(jsonb_build_object('registrationId', st.registration_id, 'activityDate', d.activity_date))
      from public.season_registration_date_statuses st join public.activity_dates d on d.id = st.activity_date_id
      where st.is_on_leave and st.registration_id in (select id from own where activity_date_id is null)), '[]'::jsonb)
  );
$$;

revoke select on public.members, public.registrations, public.registration_guests, public.season_registration_date_statuses from public, anon, authenticated;
revoke execute on function public.get_activity_page(bigint, bigint), public.get_activity_registration(uuid) from public, anon, authenticated;
grant execute on function public.get_activity_page(bigint, bigint), public.get_activity_registration(uuid) to service_role;
revoke execute on function public.registration_roster_entry(jsonb, bigint, text, text), public.get_registration_roster(bigint, bigint, boolean, text),
  public.get_my_registration_sources(text), public.get_public_registration_roster(bigint, bigint, boolean) from public, anon, authenticated;
grant execute on function public.registration_roster_entry(jsonb, bigint, text, text), public.get_registration_roster(bigint, bigint, boolean, text),
  public.get_my_registration_sources(text) to service_role;
grant execute on function public.get_public_registration_roster(bigint, bigint, boolean) to anon, authenticated;

-- Public Realtime clients receive a season-level invalidation without row data.
create table public.registration_roster_revisions (
  season_id bigint primary key references public.seasons(id) on delete cascade,
  revision bigint not null default 1
);
alter table public.registration_roster_revisions enable row level security;
create policy "public roster revision" on public.registration_roster_revisions for select to anon, authenticated using (true);
revoke all on public.registration_roster_revisions from public, anon, authenticated;
grant select on public.registration_roster_revisions to anon, authenticated;
alter publication supabase_realtime add table public.registration_roster_revisions;

create function public.bump_registration_roster_revision()
returns trigger
language plpgsql security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  season bigint;
begin
  if tg_table_name = 'season_registration_date_statuses' then
    select season_id into season from public.registrations
      where id = case when tg_op = 'DELETE' then old.registration_id else new.registration_id end;
  else
    season := case when tg_op = 'DELETE' then old.season_id else new.season_id end;
  end if;
  insert into public.registration_roster_revisions as revisions (season_id)
  select id from public.seasons where id = season
  on conflict (season_id) do update set revision = revisions.revision + 1;
  return null;
end;
$$;

revoke execute on function public.bump_registration_roster_revision() from public, anon, authenticated;
create trigger registration_roster_changed after insert or update or delete on public.registrations
  for each row execute function public.bump_registration_roster_revision();
create trigger guest_roster_changed after insert or update or delete on public.registration_guests
  for each row execute function public.bump_registration_roster_revision();
create trigger leave_roster_changed after insert or update or delete on public.season_registration_date_statuses
  for each row execute function public.bump_registration_roster_revision();
