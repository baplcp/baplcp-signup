create or replace function public.get_registration_roster(p_activity_id bigint, p_activity_date_id bigint, p_season_page boolean, p_viewer text)
returns jsonb
language sql stable
set search_path = pg_catalog, pg_temp
as $$
  with page as (
    select public.get_activity_page(p_activity_id, p_activity_date_id) as data
  ), context as (
    select data, (data -> 'activity' ->> 'id')::bigint as season_id,
      data -> 'activity' ->> 'selected_activity_date' as selected_date,
      -- member-profile supplies a verified LINE viewer. Public calls pass null.
      (p_season_page or p_viewer is null) and public.registration_session_has_ended(
        case when p_season_page then (
          select max(d.activity_date) from public.activity_dates d where d.season_id = (data -> 'activity' ->> 'id')::bigint
        ) else (data -> 'activity' ->> 'selected_activity_date')::date end,
        (data -> 'activity' ->> 'end_time')::time,
        statement_timestamp()
      ) as restrict_to_self
    from page where data is not null
  )
  select jsonb_build_object(
    'activity', data -> 'activity',
    'pickup_registrations', case when p_season_page then '[]'::jsonb else coalesce((
      select jsonb_agg(public.registration_roster_entry(entry, season_id, selected_date, p_viewer) order by ord)
      from jsonb_array_elements(data -> 'pickup_registrations') with ordinality as entries(entry, ord)
      where not coalesce(restrict_to_self, false) or entry ->> 'user_id' = p_viewer
    ), '[]'::jsonb) end,
    'season_registrations', coalesce((
      select jsonb_agg(public.registration_roster_entry(entry, season_id, case when not p_season_page then selected_date end, p_viewer) order by ord)
      from jsonb_array_elements(data -> 'season_registrations') with ordinality as entries(entry, ord)
      where not coalesce(restrict_to_self, false) or entry ->> 'user_id' = p_viewer
    ), '[]'::jsonb)
  ) from context;
$$;
