import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { corsHeaders, getAuthenticatedProfile, jsonResponse, readJsonBody } from '../_shared/function-utils.ts'
import { LOCAL_DEV_LOGIN } from '../_shared/local-dev-project.ts'
import { readVapidConfig } from '../_shared/web-push.ts'
import { confirmedPickupNames, promotedParticipants, sessionVacancy } from '../_shared/activity-vacancy.ts'
import { handleRegistrationAction } from './actionHandlers.ts'
import type { RegistrationDatabase } from './database.types.ts'
import { errorMessage } from './errorMessage.ts'
import { fetchLeaveSessionPage, isLeaveNotificationOpen, isNextUpcomingActivityDate, organizerLeaveMessages, promotionMessages, sendLeaveNotification } from './leaveNotification.ts'
import { fetchOrganizerUserIds, sendPromotionPushes } from './promotionPush.ts'

serve(async req => {
  const origin = req.headers.get('origin') ?? ''

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(origin) })
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'method_not_allowed' }, 405, origin)
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!supabaseUrl || !supabaseKey) return jsonResponse({ error: 'server_misconfigured' }, 500, origin)

    const body = await readJsonBody(req)
    const lineAccessToken = req.headers.get('x-line-access-token')
    if (!lineAccessToken) return jsonResponse({ error: 'missing_line_token' }, 401, origin)
    const profile = await getAuthenticatedProfile(lineAccessToken, supabaseUrl, supabaseKey)
    const rawId = body.activityId
    const activityId = typeof rawId === 'number' || (typeof rawId === 'string' && /^\d+$/.test(rawId)) ? Number(rawId) : NaN
    if (!Number.isSafeInteger(activityId) || activityId <= 0) return jsonResponse({ error: 'invalid_activity_id' }, 400, origin)
    const supabase = createClient<RegistrationDatabase>(supabaseUrl, supabaseKey)

    if (!String(body?.action ?? '').startsWith('admin-')) {
      const { data: member, error: memberError } = await supabase.from('members').select('approved_at').eq('user_id', profile.userId).maybeSingle()
      if (memberError) throw memberError
      if (!member?.approved_at) return jsonResponse({ error: 'member_approval_required' }, 403, origin)
    }

    const result = await handleRegistrationAction(
      {
        supabase,
        profile,
        activityId,
        submitTime: new Date().toISOString(),
        now: new Date(),
        notifyLeave: async event => {
          if (lineAccessToken === LOCAL_DEV_LOGIN) return
          try {
            const now = new Date()
            if (!(await isNextUpcomingActivityDate(supabase, event.activityDate, now))) return
            const page = await fetchLeaveSessionPage(supabase, activityId, event.activityDateId, event.activityDate)
            if (!isLeaveNotificationOpen(page.activity, event.activityDate, now)) return
            // 先送 Web Push：被遞補的人收到遞補通知，主揪收到名單異動。自己處理失敗，不擋後面的群組提醒。
            try {
              const vapid = readVapidConfig(name => Deno.env.get(name))
              if (!vapid) {
                console.error('Web push missing VAPID_PUBLIC_KEY or VAPID_PRIVATE_KEY')
              } else {
                const promoted = event.before ? promotedParticipants(event.before, page) : []
                const organizers = await fetchOrganizerUserIds(supabase)
                const messages = [...promotionMessages(promoted, event.activityDate), ...organizerLeaveMessages(organizers, profile.displayName, promoted, sessionVacancy(page), event.activityDate)]
                await sendPromotionPushes(supabase, vapid, messages, `#/activities/${activityId}/${event.activityDateId}`)
              }
            } catch (error) {
              console.error('Web push failed', error)
            }
            const token = Deno.env.get('LINE_CHANNEL_ACCESS_TOKEN_SUB')
            const groupId = Deno.env.get('LINE_GROUP_ID_NOTIFY')
            if (!token || !groupId) {
              console.error('Leave notification missing LINE_CHANNEL_ACCESS_TOKEN_SUB or LINE_GROUP_ID_NOTIFY')
              return
            }
            await sendLeaveNotification(token, groupId, profile.displayName, event.kind, page.activity.title, event.activityDate, sessionVacancy(page), confirmedPickupNames(page))
          } catch (error) {
            // The leave has already been saved; a LINE failure must not make the client retry it.
            console.error('Leave notification failed', error)
          }
        },
      },
      body?.action,
      body
    )
    return jsonResponse(result.body, result.status, origin)
  } catch (e) {
    const message = errorMessage(e)
    if (message === 'payload_too_large') return jsonResponse({ error: message }, 413, origin)
    if (message === 'server_misconfigured') return jsonResponse({ error: message }, 500, origin)
    const status = ['missing_line_token', 'invalid_line_token', 'invalid_line_profile'].includes(message)
      ? 401
      : message === 'forbidden'
        ? 403
        : message === 'registration_not_open' || message === 'registration_closed'
          ? 403
          : message.includes('capacity_exceeded') || message.includes('duplicate key')
            ? 409
            : 400
    console.error('registration-action error', message)
    return jsonResponse({ error: message }, status, origin)
  }
})
