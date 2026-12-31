import { sendWebPush, type VapidConfig } from '../_shared/web-push.ts'
import type { RegistrationDatabaseClient } from './database.types.ts'
import type { PromotionMessage } from './leaveNotification.ts'

export async function fetchOrganizerUserIds(supabase: RegistrationDatabaseClient): Promise<string[]> {
  const { data, error } = await supabase.from('members').select('user_id').eq('role', 'organizer')
  if (error) throw error
  return (data || []).map(member => member.user_id)
}

// 把通知推到收件人已訂閱的每個瀏覽器。沒開通知的人不會有訂閱，直接略過。
// 同一個人可以有多則（例如主揪自己也被遞補）。
// 單一裝置失敗只記 log；推播服務回報已失效的訂閱會順手刪掉。
export async function sendPromotionPushes(supabase: RegistrationDatabaseClient, vapid: VapidConfig, messages: PromotionMessage[], url: string, send = sendWebPush): Promise<number> {
  if (!messages.length) return 0
  const { data: members, error: memberError } = await supabase
    .from('members')
    .select('id, user_id')
    .in('user_id', [...new Set(messages.map(message => message.userId))])
  if (memberError) throw memberError
  const messagesByMember = new Map((members || []).map(member => [member.id, messages.filter(message => message.userId === member.user_id)]))
  if (!messagesByMember.size) return 0

  const { data: subscriptions, error } = await supabase
    .from('push_subscriptions')
    .select('id, member_id, endpoint, p256dh, auth')
    .in('member_id', [...messagesByMember.keys()])
  if (error) throw error

  let sent = 0
  for (const subscription of subscriptions || []) {
    for (const message of messagesByMember.get(subscription.member_id) || []) {
      try {
        const result = await send(subscription, { title: message.title, body: message.body, url }, vapid)
        if (result.ok) {
          sent++
        } else if (result.gone) {
          await supabase.from('push_subscriptions').delete().eq('id', subscription.id)
          break
        } else {
          console.error('Promotion push rejected', result.status)
        }
      } catch (error) {
        console.error('Promotion push failed', error)
      }
    }
  }
  return sent
}
