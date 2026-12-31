import type { PromotedParticipant } from '../_shared/activity-vacancy.ts'
import { addTaiwanDays, parseTaiwanDateTime } from '../_shared/taiwan-date.ts'

// before 是請假寫入前的場次名單，用來比對誰從候補遞補成正取；沒有就只發群組提醒。
export type LeaveNotification = { kind: 'season' | 'pickup'; activityDateId: number; activityDate: string; before?: any }

export function isLeaveNotificationOpen(activity: any, activityDate: string, now: Date): boolean {
  if (activity.pickup_open_days_before == null || !activity.pickup_open_time) return false
  const openDate = addTaiwanDays(activityDate, -Number(activity.pickup_open_days_before))
  const openTime = parseTaiwanDateTime(openDate, activity.pickup_open_time)
  return now.getTime() >= openTime.getTime() + 2 * 60 * 60 * 1000
}

export async function isNextUpcomingActivityDate(supabase: any, activityDate: string, now: Date): Promise<boolean> {
  const { data, error } = await supabase.rpc('list_activities', {
    p_segment: 'upcoming',
    p_limit: 1,
    p_now: now.toISOString(),
    p_cursor_activity_date: null,
    p_cursor_created_at: null,
    p_cursor_activity_date_id: null,
  })
  if (error) throw error
  return data?.[0]?.activity_date === activityDate
}

export async function fetchLeaveSessionPage(supabase: any, activityId: string | number, activityDateId: number, activityDate: string) {
  const { data, error } = await supabase.rpc('get_activity_page', { p_activity_id: activityId, p_activity_date_id: activityDateId })
  if (error) throw error
  if (!data?.activity || data.activity.selected_activity_date_id !== activityDateId || data.activity.selected_activity_date !== activityDate) throw new Error('activity_date_not_found')
  return data
}

export function hasActivePickupSelf(page: any, userId: string): boolean {
  return page.pickup_registrations.some((registration: any) => registration.user_id === userId && registration.is_self_registration && !registration.cancelled_at)
}

export async function sendLeaveNotification(
  token: string,
  groupId: string,
  displayName: string,
  kind: LeaveNotification['kind'],
  activityTitle: string,
  activityDate: string,
  vacancy: number,
  replacementNames: string[]
): Promise<void> {
  const response = await fetch('https://api.line.me/v2/bot/message/push', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      to: groupId,
      messages: [
        {
          type: 'text',
          text: `【${kind === 'season' ? '季打' : '臨打'}請假提醒】\n${displayName} 已請假\n球局：${activityTitle}\n日期：${activityDate}\n已補位：${vacancy === 0 ? replacementNames.at(-1) || '無' : '無'}\n目前缺 ${vacancy} 人`,
        },
      ],
    }),
  })
  if (!response.ok) throw new Error(`LINE push failed: ${await response.text()}`)
}

export type PromotionMessage = { userId: string; title: string; body: string }

// 每位收件人一則通知：自己遞補、帶的朋友遞補都合併在同一則。請假的人自己不通知。
export function promotionMessages(promoted: PromotedParticipant[], leaverUserId: string, activityTitle: string, activityDate: string): PromotionMessage[] {
  const linesByUser = new Map<string, string[]>()
  for (const participant of promoted) {
    if (participant.userId === leaverUserId) continue
    const lines = linesByUser.get(participant.userId) || []
    lines.push(participant.isGuest ? `你帶的朋友 ${participant.name} 已從候補遞補為正取` : '你已從候補遞補為正取')
    linesByUser.set(participant.userId, lines)
  }
  return [...linesByUser].map(([userId, lines]) => ({ userId, title: '遞補成功通知', body: `${lines.join('\n')}\n${activityTitle}　${activityDate}` }))
}
