import { invokeLineFunction } from '~/services/edgeFunctionClient'
import { fetchActivityDates, fetchActivityDatesByIds } from '~/services/activityDateService'
import { supabase } from '~/utils/supabase'
import { isRelevantRegistrationChange } from '~/utils/registrationRealtime'

const REGISTRATION_FIELDS =
  'id, season_id, activity_date_id, member_id, cancelled_at, created_at, paid_court, paid_ac, season_plan, member:members!registrations_member_id_fkey(user_id, display_name, picture_url, gender)'

async function fetchRegistrationDateStates(registrationIds) {
  if (!registrationIds.length) return new Map()

  const { data: states, error } = await supabase
    .from('season_registration_date_statuses')
    .select('registration_id, activity_date_id, is_on_leave, leave_submitted_at, rejoined_at')
    .in('registration_id', registrationIds)
  if (error) throw error

  const activityDates = await fetchActivityDatesByIds((states || []).map(state => state.activity_date_id))
  const datesById = new Map(activityDates.map(activityDate => [activityDate.id, activityDate.activity_date]))

  return (states || []).reduce((statesByRegistrationId, state) => {
    const activityDate = datesById.get(state.activity_date_id)
    if (!activityDate) return statesByRegistrationId

    const registrationState = statesByRegistrationId.get(state.registration_id) || {
      leave_dates: [],
      leave_times: {},
      rejoin_times: {},
    }
    if (state.is_on_leave) registrationState.leave_dates.push(activityDate)
    if (state.leave_submitted_at) registrationState.leave_times[activityDate] = state.leave_submitted_at
    if (state.rejoined_at) registrationState.rejoin_times[activityDate] = state.rejoined_at
    statesByRegistrationId.set(state.registration_id, registrationState)
    return statesByRegistrationId
  }, new Map())
}

function withMemberProfile(registration) {
  const member = Array.isArray(registration.member) ? registration.member[0] : registration.member
  return {
    ...registration,
    user_id: member?.user_id || null,
    display_name: member?.display_name || null,
    picture_url: member?.picture_url || null,
    member_gender: member?.gender || null,
  }
}

export async function invokeRegistrationAction(liffStore, body) {
  try {
    await invokeLineFunction(liffStore, 'registration-action', body)
  } catch (error) {
    const response = error?.context
    if (response?.clone) {
      let result
      try {
        result = await response.clone().json()
      } catch {}
      if (typeof result?.error === 'string') throw new Error(result.error, { cause: error })
    }
    throw error
  }
}

async function fetchSeasonRegistrations(activityId, { includeCancelled = false, includeDateStates = false } = {}) {
  const seasonRegistrations = supabase.from('registrations').select(REGISTRATION_FIELDS).eq('season_id', activityId).is('activity_date_id', null)
  const query = includeCancelled ? seasonRegistrations : seasonRegistrations.is('cancelled_at', null)

  const { data, error } = await query.order('created_at', { ascending: true })
  if (error) throw error
  const registrations = data || []
  const statesByRegistrationId = includeDateStates ? await fetchRegistrationDateStates(registrations.map(registration => registration.id)) : new Map()

  return registrations.map(registration => ({
    ...withMemberProfile(registration),
    activity_date: null,
    ...(includeDateStates ? { guests: [] } : {}),
    is_self_registration: true,
    ...(statesByRegistrationId.get(registration.id) || { leave_dates: [], leave_times: {}, rejoin_times: {} }),
  }))
}

export function listSeasonRegistrations(activityId) {
  return fetchSeasonRegistrations(activityId, { includeDateStates: true })
}

// 季打頁同時顯示已取消名單，且不需要任何單場請假或群外資料。
export function listSeasonPageRegistrations(activityId) {
  return fetchSeasonRegistrations(activityId, { includeCancelled: true })
}

export const PARTICIPATION_COUNT_START_DATE = '2026-07-03'

const MY_RECORD_ACTIVITY_FIELDS = 'id, title, end_time, ac_enabled, ac_fee, season_fee_per_session, season_half_year_fee_per_session'

// 我的紀錄：一次取回會員自己的報名、所屬活動、活動日期與季打請假狀態，出席與退費由 composable 計算。
export async function listMyRecordSources(userId) {
  const empty = { registrations: [], activities: [], seasonActivityDates: [], pickupActivityDates: [], leaveDates: [] }
  if (!userId) return empty

  const { data: member, error: memberError } = await supabase.from('members').select('id').eq('user_id', userId).maybeSingle()
  if (memberError) throw memberError
  if (!member) return empty

  const { data: registrations, error: registrationError } = await supabase
    .from('registrations')
    .select('id, season_id, activity_date_id, paid_court, paid_ac, season_plan, created_at')
    .eq('member_id', member.id)
    .is('cancelled_at', null)
  if (registrationError) throw registrationError
  if (!registrations?.length) return empty

  const activityIds = [...new Set(registrations.map(registration => registration.season_id))]
  const seasonRegistrations = registrations.filter(registration => !registration.activity_date_id)
  const seasonRegistrationIds = seasonRegistrations.map(registration => registration.id)

  const [activitiesResult, seasonActivityDates, pickupActivityDates, leaveStatesResult] = await Promise.all([
    supabase.from('seasons').select(MY_RECORD_ACTIVITY_FIELDS).in('id', activityIds),
    fetchActivityDates(seasonRegistrations.map(registration => registration.season_id)),
    fetchActivityDatesByIds(registrations.map(registration => registration.activity_date_id)),
    seasonRegistrationIds.length
      ? supabase.from('season_registration_date_statuses').select('registration_id, activity_date_id').in('registration_id', seasonRegistrationIds).eq('is_on_leave', true)
      : Promise.resolve({ data: [], error: null }),
  ])
  if (activitiesResult.error) throw activitiesResult.error
  if (leaveStatesResult.error) throw leaveStatesResult.error

  // 退役日期仍保留請假紀錄，與主揪退費頁一致，因此另外依 id 取回日期。
  const leaveStates = leaveStatesResult.data || []
  const leaveActivityDates = await fetchActivityDatesByIds(leaveStates.map(state => state.activity_date_id))
  const leaveDatesById = new Map(leaveActivityDates.map(activityDate => [activityDate.id, activityDate.activity_date]))

  return {
    registrations,
    activities: activitiesResult.data || [],
    seasonActivityDates,
    pickupActivityDates,
    leaveDates: leaveStates.map(state => ({ registrationId: state.registration_id, activityDate: leaveDatesById.get(state.activity_date_id) })).filter(leave => leave.activityDate),
  }
}

export async function countPastParticipations(liffStore) {
  const data = await invokeLineFunction(liffStore, 'member-profile', { action: 'count-past-participations' })
  return Number(data?.count ?? 0)
}

let registrationChannelSequence = 0

export function subscribeToRegistrationChanges(activityId, onChange, { includeGuests = true, seasonOnly = false, selectedDateId = null } = {}) {
  if (!activityId) return null

  // Supabase 會重用同名頻道，切換場次時舊頻道可能尚未退訂完成。
  const channel = supabase.channel(`registrations-live-${activityId}-${++registrationChannelSequence}`)
  channel.on('postgres_changes', { event: '*', schema: 'public', table: 'registrations', filter: `season_id=eq.${activityId}` }, change => {
    if (isRelevantRegistrationChange(change, { selectedDateId, seasonOnly })) onChange(change)
  })
  if (includeGuests) {
    channel.on('postgres_changes', { event: '*', schema: 'public', table: 'registration_guests', filter: `season_id=eq.${activityId}` }, change => {
      if (isRelevantRegistrationChange(change, { selectedDateId, guest: true })) onChange(change)
    })
  }
  return channel.subscribe()
}

export function removeRegistrationSubscription(channel) {
  if (channel) supabase.removeChannel(channel)
}
