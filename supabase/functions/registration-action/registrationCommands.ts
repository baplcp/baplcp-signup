import { fetchActivityDateId } from '../_shared/normalized-collection-data.ts'
import { addTaiwanDays, parseTaiwanDateTime } from '../_shared/taiwan-date.ts'
import type { parseSeasonLeaveInput } from '../_shared/input-validation.ts'
import { evaluateSeasonPlans } from '../_shared/season-plan-eligibility.ts'
import { normalizeSeasonPlan, SEASON_PLAN_HALF_YEAR, SEASON_PLAN_LATE_QUARTER, SEASON_PLAN_QUARTER, seasonPlanCoversDate } from '../_shared/season-plan.ts'
import { fetchLeaveSessionPage, isLeaveNotificationOpen, type LeaveNotification } from './leaveNotification.ts'
import type { RegistrationDatabaseClient } from './database.types.ts'
import {
  findActiveSeasonRegistrations,
  getActivityForRegistration,
  writeRegistrationWithRetry,
  type Registration,
} from './registrationRepository.ts'

export type RegistrationCommandContext = {
  supabase: RegistrationDatabaseClient
  memberId: string
  activityId: number
  submitTime: string
  now: Date
  isAdmin: boolean
  notifyLeave?: (event: LeaveNotification) => Promise<void>
}

export type RegistrationCommandResult = { ok: true } | { error: string; status: number }

function selfRegistrationPayload(activityId: string | number, activityDateId: number | null, memberId: string, seasonPlan?: string) {
  return { season_id: activityId, activity_date_id: activityDateId, member_id: memberId, ...(seasonPlan ? { season_plan: seasonPlan } : {}) }
}

function assertSeasonEnabled(activity: Registration) {
  if (!activity.season_enabled) throw new Error('season_disabled')
}

async function fetchActivityDates(supabase: any, activityId: string | number): Promise<string[]> {
  const { data, error } = await supabase.from('activity_dates').select('activity_date').eq('season_id', activityId)
  if (error) throw error
  return (data || []).map((row: { activity_date: string }) => row.activity_date)
}

function assertRegistrationWindow(activity: Registration, activityDate: string, now: Date, isAdmin = false) {
  if (activity.pickup_open_days_before != null && activity.pickup_open_time) {
    const openDate = addTaiwanDays(activityDate, -Number(activity.pickup_open_days_before))
    if (now < parseTaiwanDateTime(openDate, activity.pickup_open_time)) throw new Error('registration_not_open')
  }
  if (!isAdmin && activity.pickup_deadline_type === 'custom' && activity.pickup_close_days_before != null && activity.pickup_close_time) {
    const closeDate = addTaiwanDays(activityDate, -Number(activity.pickup_close_days_before))
    if (now >= parseTaiwanDateTime(closeDate, activity.pickup_close_time)) throw new Error('registration_closed')
  }
}

export async function updateSeasonLeave(context: RegistrationCommandContext, input: ReturnType<typeof parseSeasonLeaveInput>): Promise<RegistrationCommandResult> {
  const { supabase, memberId, activityId, now, isAdmin } = context
  const { activityDate, selfCount, guestCount, guests } = input
  const normalizedGuests = guests.slice(0, guestCount)
  const activity = await getActivityForRegistration(supabase, activityId)
  assertSeasonEnabled(activity)
  if (guestCount > 0) assertRegistrationWindow(activity, activityDate, now, isAdmin)
  const activityDateId = await fetchActivityDateId(supabase, activityId, activityDate)
  if (activityDateId === null) return { error: 'activity_date_not_found', status: 404 }
  const seasonRegistrations = await findActiveSeasonRegistrations(supabase, { activityId, memberId })
  if (!seasonRegistrations.length) return { error: 'season_registration_not_found', status: 404 }
  // 一季 + 後季的人有兩筆季打報名，請假要落在涵蓋這一場的那筆；
  // 方案沒涵蓋的場次不算季打出席，請假／回歸對它沒有意義，應改走一般臨打報名。
  const activityDates = await fetchActivityDates(supabase, activityId)
  const seasonRegistration = seasonRegistrations.find(registration => seasonPlanCoversDate(registration.season_plan, activityDate, activityDates))
  if (!seasonRegistration) return { error: 'season_plan_not_covering_date', status: 400 }
  // 只有會發請假提醒的時段才多讀一次請假前名單，用來找出被遞補的人。
  let before: unknown
  if (selfCount === 0 && context.notifyLeave && isLeaveNotificationOpen(activity, activityDate, now)) {
    try {
      before = await fetchLeaveSessionPage(supabase, activityId, activityDateId, activityDate)
    } catch (error) {
      console.error('Season leave promotion lookup failed', error)
    }
  }
  const { data: newlyOnLeave, error } = await supabase.rpc('save_season_leave_action_v1', {
    p_season_id: activityId,
    p_activity_date_id: activityDateId,
    p_member_id: memberId,
    p_registration_id: seasonRegistration.id,
    p_on_leave: selfCount === 0,
    p_guests: normalizedGuests,
  })
  if (error) throw error
  if (newlyOnLeave) await context.notifyLeave?.({ kind: 'season', activityDateId, activityDate, before })
  return { ok: true }
}

export async function directSeasonRegister(context: Omit<RegistrationCommandContext, 'isAdmin'>, body: Record<string, unknown>): Promise<RegistrationCommandResult> {
  const { supabase, memberId, activityId, now } = context
  const activity = await getActivityForRegistration(supabase, activityId)
  const seasonPlan = normalizeSeasonPlan(body?.seasonPlan)
  const [activityDates, activeRegistrations] = await Promise.all([fetchActivityDates(supabase, activityId), findActiveSeasonRegistrations(supabase, { activityId, memberId })])
  // 畫面不再提供已報方案，但在可報名期間容許同方案重送。
  const otherPlans = activeRegistrations.map(registration => normalizeSeasonPlan(registration.season_plan)).filter(plan => plan !== seasonPlan)
  const evaluation = evaluateSeasonPlans(activity, activityDates, otherPlans, now).find(plan => plan.plan === seasonPlan)
  if (evaluation?.reason) {
    const status = evaluation.reason === 'season_plan_overlap' ? 409 : evaluation.reason === 'registration_closed' || evaluation.reason === 'registration_not_open' ? 403 : 400
    return { error: evaluation.reason, status }
  }
  const findActiveSelf = async () => (await findActiveSeasonRegistrations(supabase, { activityId, memberId })).find(registration => normalizeSeasonPlan(registration.season_plan) === seasonPlan)
  await writeRegistrationWithRetry(supabase, {
    existing: activeRegistrations.find(registration => normalizeSeasonPlan(registration.season_plan) === seasonPlan),
    findAfterConflict: findActiveSelf,
    createPayload: () => selfRegistrationPayload(activityId, null, memberId, seasonPlan),
  })
  return { ok: true }
}

const SEASON_PLANS: readonly string[] = [SEASON_PLAN_QUARTER, SEASON_PLAN_LATE_QUARTER, SEASON_PLAN_HALF_YEAR]

// 有帶 seasonPlan 時只取消該方案；沒帶時沿用舊行為取消這個活動的全部季打報名。
export async function cancelSeasonRegistration(context: Omit<RegistrationCommandContext, 'isAdmin'>, body: Record<string, unknown> = {}): Promise<RegistrationCommandResult> {
  const { supabase, memberId, activityId } = context
  const requestedPlan = body?.seasonPlan
  if (requestedPlan != null && (typeof requestedPlan !== 'string' || !SEASON_PLANS.includes(requestedPlan))) return { error: 'invalid_season_plan', status: 400 }
  const { error } = await supabase.rpc('cancel_season_registration_action_v1', {
    p_season_id: activityId,
    p_member_id: memberId,
    p_plan: requestedPlan ?? null,
  })
  if (error) throw error
  return { ok: true }
}
