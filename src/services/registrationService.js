import { invokeLineFunction } from '~/services/edgeFunctionClient'
import { supabase } from '~/utils/supabase'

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

export async function listSeasonRegistrations(activityId, liffStore) {
  const { page } = await invokeLineFunction(liffStore, 'member-profile', { action: 'registration-roster', activityId, organizerOnly: true })
  return (page?.season_registrations ?? []).filter(registration => !registration.cancelled_at)
}

export const PARTICIPATION_COUNT_START_DATE = '2026-07-03'

export function listMyRecordSources(liffStore) {
  return invokeLineFunction(liffStore, 'member-profile', { action: 'my-registration-sources' })
}

export async function countPastParticipations(liffStore) {
  const data = await invokeLineFunction(liffStore, 'member-profile', { action: 'count-past-participations' })
  return Number(data?.count ?? 0)
}

let registrationChannelSequence = 0

export function subscribeToRegistrationChanges(activityId, onChange) {
  if (!activityId) return null

  // Supabase 會重用同名頻道，切換場次時舊頻道可能尚未退訂完成。
  return supabase.channel(`registrations-live-${activityId}-${++registrationChannelSequence}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'registration_roster_revisions', filter: `season_id=eq.${activityId}` }, onChange)
    .subscribe()
}

export function removeRegistrationSubscription(channel) {
  if (channel) supabase.removeChannel(channel)
}
