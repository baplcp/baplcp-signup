import assert from 'node:assert/strict'
import test from 'node:test'
import { confirmedPickupNames, promotedParticipants, sessionVacancy } from '../_shared/activity-vacancy.ts'
import {
  fetchLeaveSessionPage,
  hasActivePickupSelf,
  isLeaveNotificationOpen,
  isNextUpcomingActivityDate,
  organizerLeaveMessages,
  promotionMessages,
  sendLeaveNotification,
} from './leaveNotification.ts'
import { sendPromotionPushes } from './promotionPush.ts'

test('leave reminders start two hours after pickup registration opens in Taiwan time', () => {
  const activity = { pickup_open_days_before: 7, pickup_open_time: '20:00:00' }
  const activityDate = '2026-11-08'

  assert.equal(isLeaveNotificationOpen(activity, activityDate, new Date('2026-11-01T13:59:59.000Z')), false)
  assert.equal(isLeaveNotificationOpen(activity, activityDate, new Date('2026-11-01T14:00:00.000Z')), true)
  assert.equal(isLeaveNotificationOpen({ pickup_open_days_before: null, pickup_open_time: null }, activityDate, new Date('2026-11-01T14:00:00.000Z')), false)
})

test('leave reminder threshold can cross into the next Taiwan day', () => {
  const activity = { pickup_open_days_before: 1, pickup_open_time: '23:30' }
  assert.equal(isLeaveNotificationOpen(activity, '2026-11-08', new Date('2026-11-07T17:29:59.000Z')), false)
  assert.equal(isLeaveNotificationOpen(activity, '2026-11-08', new Date('2026-11-07T17:30:00.000Z')), true)
})

test('only the nearest upcoming activity date qualifies for a leave reminder', async () => {
  const now = new Date('2026-10-27T08:00:00.000Z')
  const supabase = {
    rpc: async (name, args) => {
      assert.equal(name, 'list_activities')
      assert.deepEqual(args, {
        p_segment: 'upcoming',
        p_limit: 1,
        p_now: now.toISOString(),
        p_cursor_activity_date: null,
        p_cursor_created_at: null,
        p_cursor_activity_date_id: null,
      })
      return { data: [{ season_id: 7, activity_date_id: 42, activity_date: '2026-11-08' }], error: null }
    },
  }

  assert.equal(await isNextUpcomingActivityDate(supabase, '2026-11-08', now), true)
  assert.equal(await isNextUpcomingActivityDate(supabase, '2026-11-15', now), false)
})

test('no leave reminder qualifies when there is no upcoming session', async () => {
  const supabase = { rpc: async () => ({ data: [], error: null }) }
  assert.equal(await isNextUpcomingActivityDate(supabase, '2026-11-08', new Date('2026-10-27T08:00:00.000Z')), false)
})

test('sends only the latest confirmed replacement in a season leave reminder', async () => {
  const originalFetch = globalThis.fetch
  let request
  globalThis.fetch = async (url, options) => {
    request = { url, options }
    return { ok: true }
  }

  try {
    await sendLeaveNotification('sub-token', 'notify-group', '小明', 'season', '週五排球', '2026-10-30', 0, ['小華', '阿美'])
    assert.equal(request.url, 'https://api.line.me/v2/bot/message/push')
    assert.equal(request.options.headers.Authorization, 'Bearer sub-token')
    assert.deepEqual(JSON.parse(request.options.body), {
      to: 'notify-group',
      messages: [{ type: 'text', text: '【季打請假提醒】\n小明 已請假\n球局：週五排球\n日期：2026-10-30\n已補位：阿美\n目前缺 0 人' }],
    })
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('reports a failed LINE push', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => ({ ok: false, text: async () => 'invalid group' })

  try {
    await assert.rejects(sendLeaveNotification('sub-token', 'notify-group', '小明', 'pickup', '週五排球', '2026-10-30', 2, []), /LINE push failed: invalid group/)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('counts only active people on the selected date, including guest-only signups', () => {
  const page = {
    activity: { single_capacity: 6, selected_activity_date: '2026-10-30', dates: ['2026-07-03', '2026-10-30'] },
    pickup_registrations: [
      { user_id: 'member-1', is_self_registration: true, cancelled_at: null, guests: [{ cancelled_at: null }, { cancelled_at: '2026-10-28' }] },
      { user_id: 'member-2', is_self_registration: true, cancelled_at: '2026-10-28', guests: [] },
      { user_id: 'guest-owner', is_self_registration: false, cancelled_at: null, guests: [{ cancelled_at: null }] },
    ],
    season_registrations: [
      { season_plan: 'quarter', is_self_registration: true, cancelled_at: null, leave_dates: [] },
      { season_plan: 'late-quarter', is_self_registration: true, cancelled_at: null, leave_dates: [] },
      { season_plan: 'half-year', is_self_registration: true, cancelled_at: null, leave_dates: ['2026-10-30'] },
    ],
  }

  assert.equal(hasActivePickupSelf(page, 'member-1'), true)
  assert.equal(hasActivePickupSelf(page, 'member-2'), false)
  assert.equal(hasActivePickupSelf(page, 'guest-owner'), false)
  assert.equal(sessionVacancy(page), 2)
})

test('lists only confirmed pickup participants after a leave', () => {
  const page = {
    activity: { single_capacity: 2, selected_activity_date: '2026-11-08', dates: ['2026-11-08'] },
    season_registrations: [{ display_name: '季打在場', season_plan: 'half-year', is_self_registration: true, cancelled_at: null, leave_dates: [], created_at: '2026-08-01T00:00:00Z' }],
    pickup_registrations: [
      { display_name: '已請假', is_self_registration: true, cancelled_at: '2026-11-07T00:00:00Z', created_at: '2026-11-06T00:00:00Z', guests: [] },
      { display_name: '小華', is_self_registration: true, cancelled_at: null, created_at: '2026-11-07T01:00:00Z', guests: [{ name: '阿美', created_at: '2026-11-07T02:00:00Z', cancelled_at: null }] },
    ],
  }
  assert.deepEqual(confirmedPickupNames(page), ['小華'])
})

test('reads the requested session for the post-leave vacancy', async () => {
  const page = { activity: { selected_activity_date_id: 42, selected_activity_date: '2026-10-30' } }
  const supabase = {
    rpc: async (name, args) => {
      assert.equal(name, 'get_activity_page')
      assert.deepEqual(args, { p_activity_id: 7, p_activity_date_id: 42 })
      return { data: page, error: null }
    },
  }

  assert.equal(await fetchLeaveSessionPage(supabase, 7, 42, '2026-10-30'), page)
  await assert.rejects(fetchLeaveSessionPage(supabase, 7, 42, '2026-10-31'), /activity_date_not_found/)
})

test('pickup leave message includes the current vacancy', async () => {
  const originalFetch = globalThis.fetch
  let message
  globalThis.fetch = async (_url, options) => {
    message = JSON.parse(options.body).messages[0].text
    return { ok: true }
  }

  try {
    await sendLeaveNotification('sub-token', 'notify-group', '小華', 'pickup', '週五排球', '2026-10-30', 2, [])
    assert.equal(message, '【臨打請假提醒】\n小華 已請假\n球局：週五排球\n日期：2026-10-30\n已補位：無\n目前缺 2 人')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('shows no new replacement when a leave creates a vacancy despite earlier replacements', async () => {
  const originalFetch = globalThis.fetch
  let message
  globalThis.fetch = async (_url, options) => {
    message = JSON.parse(options.body).messages[0].text
    return { ok: true }
  }

  try {
    await sendLeaveNotification('sub-token', 'notify-group', '請假者', 'season', '週五排球', '2026-10-30', 5, ['AA', 'BB', 'CC'])
    assert.equal(message, '【季打請假提醒】\n請假者 已請假\n球局：週五排球\n日期：2026-10-30\n已補位：無\n目前缺 5 人')
  } finally {
    globalThis.fetch = originalFetch
  }
})

const LINE_ID = letter => `U${letter.repeat(32)}`

function waitlistPage(overrides = {}) {
  const pickup = (id, userId, createdAt, extra = {}) => ({ id, user_id: userId, display_name: id, is_self_registration: true, cancelled_at: null, created_at: createdAt, guests: [], ...extra })
  return {
    activity: { single_capacity: 2, selected_activity_date: '2026-11-08', dates: ['2026-11-08'] },
    season_registrations: [
      {
        id: 's1',
        user_id: LINE_ID('a'),
        display_name: '季打',
        season_plan: 'half-year',
        is_self_registration: true,
        cancelled_at: null,
        leave_dates: overrides.seasonOnLeave ? ['2026-11-08'] : [],
        created_at: '2026-08-01T00:00:00Z',
      },
    ],
    pickup_registrations: [
      pickup('p1', LINE_ID('b'), '2026-11-07T01:00:00Z', overrides.p1),
      pickup('p2', LINE_ID('c'), '2026-11-07T02:00:00Z', { guests: [{ id: 'g1', name: '阿美', created_at: '2026-11-07T03:00:00Z', cancelled_at: null }] }),
      ...(overrides.extra || []),
    ],
  }
}

test('finds only the waitlisted people who became confirmed after a leave', () => {
  const before = waitlistPage()
  assert.deepEqual(promotedParticipants(before, waitlistPage({ seasonOnLeave: true })), [{ userId: LINE_ID('c'), name: 'p2', isGuest: false }])
  // 兩個名額同時空出來時，候補的本人和他帶的朋友都遞補。
  assert.deepEqual(promotedParticipants(before, waitlistPage({ seasonOnLeave: true, p1: { cancelled_at: '2026-11-07T05:00:00Z' } })), [
    { userId: LINE_ID('c'), name: 'p2', isGuest: false },
    { userId: LINE_ID('c'), name: '阿美', isGuest: true },
  ])
})

test('a leave from the waitlist or a later signup is not a promotion', () => {
  const before = waitlistPage()
  const waitlistLeave = waitlistPage()
  waitlistLeave.pickup_registrations[1].cancelled_at = '2026-11-07T05:00:00Z'
  assert.deepEqual(promotedParticipants(before, waitlistLeave), [])

  const smallBefore = waitlistPage()
  smallBefore.pickup_registrations.pop()
  const newcomer = { id: 'p9', user_id: LINE_ID('d'), display_name: 'p9', is_self_registration: true, cancelled_at: null, created_at: '2026-11-07T06:00:00Z', guests: [] }
  const after = waitlistPage({ seasonOnLeave: true, extra: [newcomer] })
  after.pickup_registrations.splice(1, 1)
  assert.deepEqual(promotedParticipants(smallBefore, after), [])
})

test('builds one promotion message per recipient with the weekday of the session', () => {
  const messages = promotionMessages(
    [
      { userId: LINE_ID('b'), name: 'p1', isGuest: false },
      { userId: LINE_ID('c'), name: 'p2', isGuest: false },
      { userId: LINE_ID('c'), name: '阿美', isGuest: true },
      // 請假的人自己帶的朋友遞補上來，也會通知他。
      { userId: LINE_ID('a'), name: '尼豪', isGuest: true },
      { userId: LINE_ID('a'), name: '小胖', isGuest: true },
    ],
    '2027-01-03'
  )
  assert.deepEqual(messages, [
    { userId: LINE_ID('b'), title: '你週日補上囉！', body: '你已從候補補上，記得來打球唷 🏐' },
    { userId: LINE_ID('c'), title: '你和朋友「阿美」週日補上囉！', body: '你和你報名的群外朋友都已補上，記得通知他一起來打球唷 🏐' },
    { userId: LINE_ID('a'), title: '你的朋友「尼豪」、「小胖」週日補上囉！', body: '你報名的群外朋友已補上，記得通知他來打球唷 🏐' },
  ])
  assert.equal(promotionMessages([{ userId: LINE_ID('b'), name: 'p1', isGuest: false }], '2026-11-06')[0].title, '你週五補上囉！')
})

test('organizers get one roster change summary per leave', () => {
  const promoted = [
    { userId: LINE_ID('c'), name: 'p2', isGuest: false },
    { userId: LINE_ID('c'), name: '阿美', isGuest: true },
  ]
  assert.deepEqual(organizerLeaveMessages([LINE_ID('x'), LINE_ID('y'), LINE_ID('x')], '小明', promoted, 0, '2027-01-03'), [
    { userId: LINE_ID('x'), title: '週日臨打名單異動', body: '小明 請假 / p2、阿美 補上 / 目前缺 0 人' },
    { userId: LINE_ID('y'), title: '週日臨打名單異動', body: '小明 請假 / p2、阿美 補上 / 目前缺 0 人' },
  ])
  assert.deepEqual(organizerLeaveMessages([LINE_ID('x')], '小明', [], 2, '2026-11-06'), [{ userId: LINE_ID('x'), title: '週五臨打名單異動', body: '小明 請假 / 無人補上 / 目前缺 2 人' }])
  assert.deepEqual(organizerLeaveMessages([], '小明', promoted, 0, '2027-01-03'), [])
})

function pushStore() {
  const deleted = []
  const rows = {
    members: [
      { id: 'm-c', user_id: LINE_ID('c') },
      { id: 'm-d', user_id: LINE_ID('d') },
    ],
    push_subscriptions: [
      { id: 's1', member_id: 'm-c', endpoint: 'https://fcm.googleapis.com/1', p256dh: 'k', auth: 'a' },
      { id: 's2', member_id: 'm-c', endpoint: 'https://fcm.googleapis.com/2', p256dh: 'k', auth: 'a' },
      { id: 's3', member_id: 'm-d', endpoint: 'https://fcm.googleapis.com/3', p256dh: 'k', auth: 'a' },
    ],
  }
  const supabase = {
    from(table) {
      return {
        select() {
          return this
        },
        in(field, values) {
          return Promise.resolve({ data: rows[table].filter(row => values.includes(row[field])), error: null })
        },
        delete() {
          return { eq: (_field, id) => (deleted.push(id), Promise.resolve({ error: null })) }
        },
      }
    },
  }
  return { supabase, deleted }
}

test('pushes to every device of the promoted member and drops expired subscriptions', async () => {
  const { supabase, deleted } = pushStore()
  const originalError = console.error
  console.error = () => {}
  const calls = []
  const send = async (subscription, payload, vapid) => {
    calls.push({ id: subscription.id, payload, vapid })
    if (subscription.id === 's2') return { ok: false, gone: true, status: 410 }
    return { ok: true, gone: false, status: 201 }
  }

  try {
    const messages = [
      { userId: LINE_ID('c'), title: '遞補成功通知', body: '內容' },
      { userId: LINE_ID('d'), title: '名單異動', body: '給主揪' },
      { userId: LINE_ID('d'), title: '遞補成功通知', body: '主揪也被遞補' },
    ]
    const sent = await sendPromotionPushes(supabase, 'vapid', messages, '#/activities/7/42', send)
    assert.equal(sent, 3)
    assert.deepEqual(calls, [
      { id: 's1', payload: { title: '遞補成功通知', body: '內容', url: '#/activities/7/42' }, vapid: 'vapid' },
      { id: 's2', payload: { title: '遞補成功通知', body: '內容', url: '#/activities/7/42' }, vapid: 'vapid' },
      { id: 's3', payload: { title: '名單異動', body: '給主揪', url: '#/activities/7/42' }, vapid: 'vapid' },
      { id: 's3', payload: { title: '遞補成功通知', body: '主揪也被遞補', url: '#/activities/7/42' }, vapid: 'vapid' },
    ])
    assert.deepEqual(deleted, ['s2'])
    assert.equal(await sendPromotionPushes(supabase, 'vapid', [], '#/', send), 0)
  } finally {
    console.error = originalError
  }
})
