import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'

type Message = Record<string, unknown>
type Delivery = {
  event_key: string
  retry_key: string
  attempts: number
  payload: Message
}

export async function enqueueNotification(supabase: SupabaseClient, kind: string, eventKey: string, payload: Message, timing?: { scheduledAt: string; expiresAt: string }) {
  const times = timing ? { scheduled_at: timing.scheduledAt, expires_at: timing.expiresAt } : {}
  const { error } = await supabase
    .from('notification_deliveries')
    .upsert({ kind, event_key: eventKey, payload, ...times }, { onConflict: 'kind,event_key', ignoreDuplicates: true })
  if (error) throw error
}

export class LinePushError extends Error {
  constructor(public status: number, public responseBody: string) {
    super(`line_push_${status}`)
  }
}

export async function pushScheduledMessage(token: string, groupId: string, message: Message, retryKey: string) {
  const response = await fetch('https://api.line.me/v2/bot/message/push', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'X-Line-Retry-Key': retryKey },
    body: JSON.stringify({ to: groupId, messages: [message] }),
    signal: AbortSignal.timeout(8000),
  })
  if (response.ok || (response.status === 409 && response.headers.has('x-line-accepted-request-id'))) return
  throw new LinePushError(response.status, response.status === 400 ? await response.text() : '')
}

export async function deliverNotifications(supabase: SupabaseClient, kind: string, send: (job: Delivery) => Promise<void>) {
  let sent = 0
  for (let count = 0; count < 10; count++) {
    const { data, error } = await supabase.rpc('claim_notification_delivery', { p_kind: kind }).maybeSingle<Delivery>()
    if (error) throw error
    if (!data) break

    let patch: Record<string, unknown>
    try {
      await send(data)
      patch = { sent_at: new Date().toISOString(), payload: null, last_error: null }
      sent++
    } catch (error) {
      const status = error instanceof LinePushError ? error.status : null
      const terminal = status !== null && status >= 400 && status < 500 && status !== 429
      const lastError = status === null ? 'delivery_unconfirmed' : `line_push_${status}`
      console.error('Scheduled LINE push failed', { kind, eventKey: data.event_key, attempt: data.attempts, lastError })
      patch = terminal ? { failed_at: new Date().toISOString(), payload: null, last_error: lastError } : { last_error: lastError }
    }
    const { error: updateError } = await supabase.from('notification_deliveries').update(patch)
      .eq('kind', kind).eq('event_key', data.event_key).eq('attempts', data.attempts)
    if (updateError) throw updateError
  }
  return sent
}
