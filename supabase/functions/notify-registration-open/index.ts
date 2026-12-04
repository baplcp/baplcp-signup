import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { rejectUnauthorizedCron } from '../_shared/function-utils.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { buildOpenLeaveReminder, listOpenedPickupSessions } from './openLeaveReminder.ts'
import { deliverNotifications, enqueueNotification, pushScheduledMessage } from '../_shared/scheduled-notifications.ts'

function formatTime(time: string | null): string {
  return time?.slice(0, 5) ?? ''
}

const NOTIFICATION_TYPE_LABELS = { season: '季打', 'late-season': '後季', pickup: '臨打' } as const

function buildRegistrationOpenFlexMessage(notification: Notification, registrationUrl: string): Record<string, unknown> {
  const typeLabel = NOTIFICATION_TYPE_LABELS[notification.type]
  const notifyTitle = notification.type === 'pickup' && notification.pickupLabel ? notification.pickupLabel : notification.title
  const date = notification.activityDate || '未提供日期'
  const time = notification.startTime && notification.endTime ? `${notification.startTime}~${notification.endTime}` : '未提供時間'
  const location = notification.location || '未提供地點'

  return {
    type: 'flex',
    altText: notifyTitle,
    contents: {
      type: 'bubble',
      hero: {
        type: 'image',
        url: 'https://baplcp.github.io/baplcp-signup/images/thumbnail.jpg',
        size: 'full',
        aspectRatio: '20:13',
        aspectMode: 'cover',
        action: {
          type: 'uri',
          uri: registrationUrl,
        },
      },
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'md',
        contents: [
          {
            type: 'text',
            text: `${typeLabel}報名將於 5 分鐘後開始`,
            weight: 'bold',
            color: '#5768ff',
            size: 'xs',
          },
          {
            type: 'text',
            text: notifyTitle,
            weight: 'bold',
            size: 'xl',
            wrap: true,
          },
          {
            type: 'separator',
            margin: 'md',
          },
          {
            type: 'box',
            layout: 'vertical',
            spacing: 'sm',
            contents: [
              {
                type: 'box',
                layout: 'baseline',
                spacing: 'sm',
                contents: [
                  { type: 'text', text: '📅日期', color: '#6b7280', size: 'sm', flex: 1 },
                  { type: 'text', text: date, color: '#111827', size: 'sm', wrap: true, flex: 4 },
                ],
              },
              {
                type: 'box',
                layout: 'baseline',
                spacing: 'sm',
                contents: [
                  { type: 'text', text: '🕐時間', color: '#6b7280', size: 'sm', flex: 1 },
                  { type: 'text', text: time, color: '#111827', size: 'sm', wrap: true, flex: 4 },
                ],
              },
              {
                type: 'box',
                layout: 'baseline',
                spacing: 'sm',
                contents: [
                  { type: 'text', text: '📍地點', color: '#6b7280', size: 'sm', flex: 1 },
                  { type: 'text', text: location, color: '#111827', size: 'sm', wrap: true, flex: 4 },
                ],
              },
            ],
          },
        ],
      },
      footer: {
        type: 'box',
        layout: 'vertical',
        contents: [
          {
            type: 'button',
            style: 'primary',
            color: '#5768ff',
            action: {
              type: 'uri',
              label: '立即前往',
              uri: registrationUrl,
            },
          },
        ],
      },
    },
  }
}

type Notification = {
  id: number
  activityDateId: number | null
  title: string
  pickupLabel: string | null
  location: string
  startTime: string
  endTime: string
  activityDate: string
  type: keyof typeof NOTIFICATION_TYPE_LABELS
  opensAt: string
}

type OpenCandidate = {
  season_id: number
  activity_date_id: number | null
  title: string
  pickup_label: string | null
  location: string | null
  start_time: string | null
  end_time: string | null
  activity_date: string | null
  notification_type: Notification['type']
  opens_at: string
}

serve(async req => {
  const rejected = rejectUnauthorizedCron(req)
  if (rejected) return rejected
  try {
    const lineToken = Deno.env.get('LINE_CHANNEL_ACCESS_TOKEN_MAIN')
    const lineGroupId = Deno.env.get('LINE_GROUP_ID_MAIN')
    const liffId = Deno.env.get('LIFF_ID')
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

    if (!lineToken || !lineGroupId || !liffId) {
      console.error('Missing LINE env vars: LINE_CHANNEL_ACCESS_TOKEN_MAIN, LINE_GROUP_ID_MAIN, or LIFF_ID')
      return new Response('Missing LINE config', { status: 500 })
    }

    const supabase = createClient(supabaseUrl, supabaseKey)
    const now = new Date()
    const windowStart = new Date(now.getTime() + 4 * 60 * 1000)
    const windowEnd = new Date(now.getTime() + 5 * 60 * 1000)
    const { data, error } = await supabase.rpc('get_registration_open_delivery_candidates', {
      p_window_start: windowStart.toISOString(),
      p_window_end: windowEnd.toISOString(),
    })
    if (error) throw error

    const candidates: OpenCandidate[] = data ?? []
    const notifications: Notification[] = candidates.map(notification => ({
      id: notification.season_id,
      activityDateId: notification.activity_date_id ?? null,
      title: notification.title,
      pickupLabel: notification.pickup_label ?? null,
      location: notification.location ?? '',
      startTime: formatTime(notification.start_time),
      endTime: formatTime(notification.end_time),
      activityDate: notification.activity_date ?? '',
      type: notification.notification_type in NOTIFICATION_TYPE_LABELS ? (notification.notification_type as keyof typeof NOTIFICATION_TYPE_LABELS) : 'pickup',
      opensAt: notification.opens_at,
    }))

    for (const n of notifications) {
      const activityPath = n.activityDateId ? `/activities/${n.id}/${n.activityDateId}` : `/activities/${n.id}`
      const registrationUrl = `https://liff.line.me/${liffId}#${activityPath}`
      const message = buildRegistrationOpenFlexMessage(n, registrationUrl)

      await enqueueNotification(supabase, 'registration-open', `${n.type}:${n.id}:${n.activityDateId ?? ''}:${n.opensAt}`, message, {
        scheduledAt: new Date(Date.parse(n.opensAt) - 5 * 60 * 1000).toISOString(),
        expiresAt: n.opensAt,
      })
    }

    const notified = await deliverNotifications(supabase, 'registration-open', job => pushScheduledMessage(lineToken, lineGroupId, job.payload, job.retry_key))
    let leaveNotified = 0
    const notifyToken = Deno.env.get('LINE_CHANNEL_ACCESS_TOKEN_SUB')
    const notifyGroupId = Deno.env.get('LINE_GROUP_ID_NOTIFY')
    try {
      const opened = await listOpenedPickupSessions(supabase, now)
      if (opened.length) {
        if (!notifyToken || !notifyGroupId) throw new Error('Missing LINE env vars: LINE_CHANNEL_ACCESS_TOKEN_SUB or LINE_GROUP_ID_NOTIFY')
        for (const opening of opened) {
          try {
            const { data: page, error: pageError } = await supabase.rpc('get_activity_page', {
              p_activity_id: opening.seasonId,
              p_activity_date_id: opening.activityDateId,
            })
            if (pageError) throw pageError
            const message = buildOpenLeaveReminder(opening, page)
            await enqueueNotification(supabase, 'open-leave-reminder', `${opening.seasonId}:${opening.activityDateId}`, message)
          } catch (error) {
            console.error(`Open leave reminder failed: activity ${opening.seasonId} (${opening.activityDate})`, error)
          }
        }
      }
    } catch (error) {
      console.error('Open leave reminder lookup failed', error)
    }
    if (notifyToken && notifyGroupId) {
      leaveNotified = await deliverNotifications(supabase, 'open-leave-reminder', job => pushScheduledMessage(notifyToken, notifyGroupId, job.payload, job.retry_key))
    }

    return new Response(JSON.stringify({ notified, leaveNotified }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  } catch (e) {
    console.error('notify-registration-open error', e)
    return new Response(JSON.stringify({ error: String(e) }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    })
  }
})
