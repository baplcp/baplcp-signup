import { supabase } from '~/utils/supabase'
import { invokeLineFunction } from '~/services/edgeFunctionClient'
import { fetchActivityDates, groupActivityDates } from '~/services/activityDateService'

const ACTIVITY_FORM_FIELDS =
  'id, created_at, title, location, start_time, end_time, season_fee_per_session, pickup_fee_per_session, ac_fee, single_capacity, season_enabled, season_include_ac, season_total_fee, season_capacity, season_open_date, season_open_time, season_deadline_type, season_close_date, season_close_time, season_late_enabled, season_late_total_fee, season_late_open_date, season_late_open_time, season_late_deadline_type, season_late_close_date, season_late_close_time, pickup_open_days_before, pickup_open_time, pickup_deadline_type, pickup_close_days_before, pickup_close_time, game_type, ac_enabled, ac_fee_per_session, pickup_label, reminder_enabled, reminder_days_before, reminder_time, season_half_year_total_fee, season_half_year_fee_per_session'

async function invokeActivityAdmin(liffStore, body) {
  const data = await invokeLineFunction(liffStore, 'activity-admin', body)
  return data?.data ?? data
}

export async function createActivity(liffStore, payload) {
  return invokeActivityAdmin(liffStore, { action: 'create', payload })
}

export async function updateActivity(liffStore, id, payload) {
  return invokeActivityAdmin(liffStore, { action: 'update', id, payload })
}

export async function deleteActivity(liffStore, id) {
  return invokeActivityAdmin(liffStore, { action: 'delete', id })
}

export async function getActivity(id) {
  const { data, error } = await supabase
    .from('seasons')
    .select(`${ACTIVITY_FORM_FIELDS}, activity_dates(id, activity_date)`)
    .eq('id', id)
    .order('activity_date', { referencedTable: 'activity_dates' })
    .maybeSingle()

  if (error) throw error
  if (!data) throw new Error('activity_not_found')

  const { activity_dates: activityDates, ...activity } = data
  return {
    ...activity,
    activityDates: activityDates || [],
    dates: (activityDates || []).map(activityDate => activityDate.activity_date),
  }
}

function withSessionCount({ activity_dates: activityDates, ...activity }) {
  return { ...activity, sessionCount: activityDates?.[0]?.count ?? 0 }
}

export async function listManagedActivities() {
  const { data, error } = await supabase.from('seasons').select('id, title, activity_dates(count)').order('created_at', { ascending: false })

  if (error) throw error

  return (data || []).map(withSessionCount)
}

export async function listGroupActivitySessions(segment, { limit, cursor, now }) {
  const { data, error } = await supabase.rpc('list_activities', {
    p_segment: segment,
    p_limit: limit,
    p_now: now.toISOString(),
    p_cursor_activity_date: cursor?.activity_date ?? null,
    p_cursor_created_at: cursor?.activity_created_at ?? null,
    p_cursor_activity_date_id: cursor?.activity_date_id ?? null,
  })
  if (error) throw error
  return data || []
}

export async function getLatestActivitySession(now = new Date()) {
  const [session] = await listGroupActivitySessions('upcoming', { limit: 1, now })
  return session ?? null
}

export async function listSeasonActivities() {
  const { data, error } = await supabase
    .from('seasons')
    .select('id, title, season_open_date, season_open_time, season_close_date, season_close_time, season_deadline_type, activity_dates(count)')
    .eq('season_enabled', true)
    .order('created_at', { ascending: false })

  if (error) throw error

  return (data || []).map(withSessionCount)
}

export async function listSeasonActivitiesForRefund() {
  const { data, error } = await supabase.from('seasons').select('id, title, season_fee_per_session').eq('season_enabled', true).order('created_at', { ascending: false })
  if (error) throw error

  const activities = data || []
  const datesByActivityId = groupActivityDates(await fetchActivityDates(activities.map(activity => activity.id)))
  return activities.map(activity => ({ ...activity, dates: datesByActivityId.get(activity.id) || [] }))
}

export async function getActivityPage(activityId, activityDateId = null, liffStore, seasonPage = false) {
  const hasActivityId = activityId !== null && activityId !== undefined && activityId !== ''
  const parsedActivityId = Number(activityId)
  if (hasActivityId && !Number.isSafeInteger(parsedActivityId)) return null

  const hasActivityDateId = activityDateId !== null && activityDateId !== undefined && activityDateId !== ''
  const parsedActivityDateId = Number(activityDateId)
  const id = hasActivityId ? parsedActivityId : null
  const dateId = hasActivityDateId && Number.isSafeInteger(parsedActivityDateId) ? parsedActivityDateId : null
  if (liffStore && await liffStore.getLineAccessToken()) {
    const { page } = await invokeLineFunction(liffStore, 'member-profile', { action: 'registration-roster', activityId: id, activityDateId: dateId, seasonPage })
    return page || null
  }
  const { data, error } = await supabase.rpc('get_public_registration_roster', {
    p_activity_id: id,
    p_activity_date_id: dateId,
    p_season_page: seasonPage,
  })
  if (error) throw error

  return data || null
}

export async function getSeasonSignupPage(activityId, liffStore) {
  const parsedActivityId = Number(activityId)
  if (!Number.isSafeInteger(parsedActivityId)) return null

  const page = await getActivityPage(parsedActivityId, null, liffStore, true)
  return page ? { activity: page.activity, season_registrations: page.season_registrations } : null
}
