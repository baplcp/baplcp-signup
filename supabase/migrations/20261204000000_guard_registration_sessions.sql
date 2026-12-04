create function public.registration_session_has_ended(p_date date, p_end_time time, p_now timestamptz)
returns boolean
language sql stable
set search_path = pg_catalog, pg_temp
as $$
  select case when p_end_time is null then p_date < (p_now at time zone 'Asia/Taipei')::date
    else p_now > ((p_date + p_end_time) at time zone 'Asia/Taipei') + interval '1 hour' end;
$$;

create function public.assert_registration_session_open(p_season_id bigint, p_date date)
returns void
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
begin
  if exists (
    select 1 from public.seasons s
    where s.id = p_season_id and public.registration_session_has_ended(p_date, s.end_time, statement_timestamp())
  ) then
    raise exception 'registration_closed';
  end if;
end;
$$;

create function public.save_season_leave_action_v1(
  p_season_id bigint, p_activity_date_id bigint, p_member_id uuid,
  p_registration_id uuid, p_on_leave boolean, p_guests jsonb
)
returns boolean
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
declare
  session_date date;
  activity public.seasons%rowtype;
  member_role text;
  was_on_leave boolean;
  now_at timestamptz := statement_timestamp();
begin
  select role into strict member_role from public.members
    where id = p_member_id and approved_at is not null for update;
  select * into strict activity from public.seasons where id = p_season_id for update;
  select activity_date into strict session_date from public.activity_dates
    where id = p_activity_date_id and season_id = p_season_id;

  if not activity.season_enabled then raise exception 'season_disabled'; end if;
  if member_role <> 'organizer' then
    perform public.assert_registration_session_open(p_season_id, session_date);
  end if;

  if not exists (
    select 1 from public.registrations r
    where r.id = p_registration_id and r.season_id = p_season_id and r.member_id = p_member_id
      and r.activity_date_id is null and r.cancelled_at is null
      and public.season_plan_covers_date(r.season_plan, session_date, public.activity_season_quarter_cutoff(p_season_id))
  ) then
    raise exception 'season_registration_not_found';
  end if;

  select is_on_leave into was_on_leave from public.season_registration_date_statuses
    where registration_id = p_registration_id and activity_date_id = p_activity_date_id;

  if coalesce(was_on_leave, false) <> p_on_leave then
    perform public.set_season_registration_date_status_v3(p_registration_id, p_activity_date_id, p_on_leave, now_at);
  end if;
  perform public.write_registration_guests_v1(
    p_season_id, p_activity_date_id, p_member_id, p_guests,
    case when member_role = 'organizer' then null
      else public.pickup_guest_invitation_limit(session_date, activity.pickup_open_days_before, now_at)
    end
  );
  return p_on_leave and not coalesce(was_on_leave, false);
end;
$$;

alter function public.save_registration_action_v1(text, text, text, bigint, date, integer, integer, jsonb, timestamptz)
  rename to save_registration_action_unchecked_v1;

create function public.save_registration_action_v1(
  p_user_id text, p_display_name text, p_picture_url text, p_activity_id bigint, p_activity_date date,
  p_self_count integer, p_guest_count integer, p_guests jsonb, p_submit_time timestamptz
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  member_role text;
  latest_date date;
begin
  select role into member_role from public.members
    where user_id = p_user_id and approved_at is not null for update;
  if not found then raise exception 'member_approval_required'; end if;
  perform 1 from public.seasons where id = p_activity_id for update;
  if member_role <> 'organizer' then
    if p_activity_date is null then
      select max(activity_date) into latest_date from public.activity_dates where season_id = p_activity_id;
    end if;
    perform public.assert_registration_session_open(p_activity_id, coalesce(p_activity_date, latest_date));
  end if;
  perform public.save_registration_action_unchecked_v1(
    p_user_id, p_display_name, p_picture_url, p_activity_id, p_activity_date,
    p_self_count, p_guest_count, p_guests, p_submit_time
  );
end;
$$;

create function public.cancel_season_registration_action_v1(p_season_id bigint, p_member_id uuid, p_plan text)
returns void
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
declare
  member_role text;
  activity public.seasons%rowtype;
  target public.registrations%rowtype;
  final_date date;
begin
  select role into strict member_role from public.members where id = p_member_id and approved_at is not null for update;
  select * into strict activity from public.seasons where id = p_season_id for update;
  if not activity.season_enabled then raise exception 'season_disabled'; end if;
  for target in select * from public.registrations
    where season_id = p_season_id and member_id = p_member_id and activity_date_id is null and cancelled_at is null
      and (p_plan is null or coalesce(season_plan, 'quarter') = p_plan)
  loop
    if member_role <> 'organizer' then
      select max(d.activity_date) into final_date from public.activity_dates d
        where d.season_id = p_season_id
          and public.season_plan_covers_date(target.season_plan, d.activity_date, public.activity_season_quarter_cutoff(p_season_id));
      perform public.assert_registration_session_open(p_season_id, final_date);
    end if;
    perform public.write_registration_v3(target.id, jsonb_build_object('cancelled_at', statement_timestamp()));
  end loop;
end;
$$;

revoke all on function public.cancel_season_registration_action_v1(bigint, uuid, text) from public, anon, authenticated;
grant execute on function public.cancel_season_registration_action_v1(bigint, uuid, text) to service_role;
revoke all on function public.assert_registration_session_open(bigint, date) from public, anon, authenticated;
revoke all on function public.save_season_leave_action_v1(bigint, bigint, uuid, uuid, boolean, jsonb) from public, anon, authenticated;
revoke all on function public.save_registration_action_unchecked_v1(text, text, text, bigint, date, integer, integer, jsonb, timestamptz) from public, anon, authenticated, service_role;
revoke all on function public.save_registration_action_v1(text, text, text, bigint, date, integer, integer, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.assert_registration_session_open(bigint, date) to service_role;
grant execute on function public.save_season_leave_action_v1(bigint, bigint, uuid, uuid, boolean, jsonb) to service_role;
grant execute on function public.save_registration_action_v1(text, text, text, bigint, date, integer, integer, jsonb, timestamptz) to service_role;
