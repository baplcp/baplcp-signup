import { pickupGuestPriorityCutoff, sortPickupParticipants } from './pickup-priority.ts'
import { seasonPlanCoversDate } from './season-plan.ts'

export function sessionVacancy(page: any): number {
  const { activity } = page
  const date = activity.selected_activity_date
  const pickupCount = (page.pickup_registrations || []).reduce(
    (count: number, registration: any) =>
      count + (registration.is_self_registration && !registration.cancelled_at ? 1 : 0) + (registration.guests || []).filter((guest: any) => !guest.cancelled_at).length,
    0
  )
  const seasonCount = (page.season_registrations || []).filter(
    (registration: any) =>
      !registration.cancelled_at && registration.is_self_registration && seasonPlanCoversDate(registration.season_plan, date, activity.dates) && !(registration.leave_dates || []).includes(date)
  ).length
  return Math.max(0, activity.single_capacity - pickupCount - seasonCount)
}

type SessionParticipant = { key: string; userId: string | null; name: string; ts: string; isGuest: boolean; isPickup: boolean }

// 依名單順序排好的全部有效參與者；前 single_capacity 位是正取，其餘是候補。
function sortedParticipants(page: any): SessionParticipant[] {
  const { activity } = page
  const date = activity.selected_activity_date
  const participants: SessionParticipant[] = [
    ...(page.season_registrations || [])
      .filter(
        (registration: any) =>
          !registration.cancelled_at && registration.is_self_registration && seasonPlanCoversDate(registration.season_plan, date, activity.dates) && !(registration.leave_dates || []).includes(date)
      )
      .map((registration: any) => ({
        key: `season:${registration.id}`,
        userId: registration.user_id ?? null,
        name: registration.display_name || '未提供姓名',
        ts: registration.rejoin_times?.[date] || registration.created_at,
        isGuest: false,
        isPickup: false,
      })),
    ...(page.pickup_registrations || []).flatMap((registration: any) => [
      ...(registration.is_self_registration && !registration.cancelled_at
        ? [{ key: `self:${registration.id}`, userId: registration.user_id ?? null, name: registration.display_name || '未提供姓名', ts: registration.created_at, isGuest: false, isPickup: true }]
        : []),
      ...(registration.guests || [])
        .filter((guest: any) => !guest.cancelled_at)
        .map((guest: any) => ({
          key: `guest:${guest.id}`,
          userId: registration.user_id ?? null,
          name: guest.name || '群外',
          ts: guest.created_at || registration.created_at,
          isGuest: true,
          isPickup: true,
        })),
    ]),
  ]
  const cutoff = pickupGuestPriorityCutoff(date, activity.pickup_open_days_before, activity.pickup_open_time)
  return sortPickupParticipants(participants, cutoff)
}

export function confirmedPickupNames(page: any): string[] {
  return sortedParticipants(page)
    .slice(0, page.activity.single_capacity)
    .filter(participant => participant.isPickup)
    .map(participant => participant.name)
}

export type PromotedParticipant = { userId: string; name: string; isGuest: boolean }

// 請假前在候補、請假後變成正取的人。請假後才新報名的人不在 before 裡，不算遞補。
export function promotedParticipants(before: any, after: any): PromotedParticipant[] {
  const beforeAll = sortedParticipants(before)
  const wasConfirmed = new Set(beforeAll.slice(0, before.activity.single_capacity).map(participant => participant.key))
  const wasWaiting = new Set(beforeAll.map(participant => participant.key).filter(key => !wasConfirmed.has(key)))
  return sortedParticipants(after)
    .slice(0, after.activity.single_capacity)
    .filter(participant => wasWaiting.has(participant.key) && participant.userId)
    .map(participant => ({ userId: participant.userId as string, name: participant.name, isGuest: participant.isGuest }))
}
