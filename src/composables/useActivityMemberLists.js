import { computed } from 'vue'
import { pickupGuestPriorityCutoff, priorityPromotedParticipants, sortPickupParticipants } from '~/utils/pickupPriority'
import { normalizeSeasonPlan, seasonPlanCoversDateAtCutoff, seasonQuarterCutoff } from '~/utils/seasonPlan'

// 群外（臨打）朋友與沒有 LINE 頭像的成員，從動物頭像中挑一張。
// 以固定的 key 計算，同一個人在每個人的畫面、每次重新整理都是同一隻。
const fallbackAvatars = ['cat', 'koala', 'penguin', 'capybara', 'rabbit', 'shiba'].map(name => `${import.meta.env.BASE_URL}images/guest-avatars/${name}.webp`)

function fallbackAvatar(key) {
  let hash = 0
  for (const char of String(key ?? '')) hash = (hash * 31 + char.codePointAt(0)) >>> 0
  return fallbackAvatars[hash % fallbackAvatars.length]
}

function memberAvatar(reg) {
  // roster 的 user_id 對本人與其他人不同，改用名字才能讓大家看到同一隻。
  const fallbackImage = fallbackAvatar(reg.display_name)
  return { image: reg.picture_url || fallbackImage, fallbackImage }
}

function guestAvatar(reg, guest) {
  const fallbackImage = fallbackAvatar(guest.id ?? `${reg.id}-${guest.name}`)
  return { image: fallbackImage, fallbackImage }
}

function formatRegistrationTime(isoString) {
  if (!isoString) return ''
  const d = new Date(isoString)
  const month = d.getMonth() + 1
  const day = d.getDate()
  const h = String(d.getHours()).padStart(2, '0')
  const m = String(d.getMinutes()).padStart(2, '0')
  const s = String(d.getSeconds()).padStart(2, '0')
  return `${month}/${day} ${h}:${m}:${s}`
}

function registrationSelfEntry(reg, memberType, timestamp, memberGenders, options = {}) {
  return {
    name: reg.display_name,
    badge: reg.display_name.charAt(0),
    ...memberAvatar(reg),
    time: formatRegistrationTime(timestamp),
    _ts: timestamp,
    gender: memberGenders[reg.user_id] || null,
    _regId: reg.id,
    _memberType: memberType,
    _guestIndex: -1,
    paidCourt: reg.paid_court ?? false,
    paidAc: reg.paid_ac ?? false,
    ...options,
  }
}

function guestEntry(reg, guest) {
  const ts = guest.created_at || reg.created_at
  return {
    name: guest.name || '群外',
    badge: (guest.name || '群').charAt(0),
    ...guestAvatar(reg, guest),
    time: formatRegistrationTime(ts),
    addedBy: reg.display_name,
    _ts: ts,
    gender: guest.gender || null,
    _regId: reg.id,
    _memberType: 'guest',
    _guestId: guest.id,
    isGuest: true,
    paidCourt: guest.paid_court ?? false,
    paidAc: guest.paid_ac ?? false,
  }
}

function cancelledSelfEntry(reg) {
  return {
    name: reg.display_name,
    badge: reg.display_name.charAt(0),
    ...memberAvatar(reg),
    time: formatRegistrationTime(reg.cancelled_at),
    _ts: reg.cancelled_at,
  }
}

function cancelledGuestEntry(reg, guest) {
  return {
    name: guest.name || '群外',
    badge: (guest.name || '群').charAt(0),
    ...guestAvatar(reg, guest),
    time: formatRegistrationTime(guest.cancelled_at),
    addedBy: reg.display_name,
    _ts: guest.cancelled_at,
  }
}

export function useActivityMemberLists({ activityData, activityType, resolvedDate, registrations, cancelledRegistrations, seasonRegistrations, memberGenders }) {
  // 季打成員只出現在自己方案涵蓋的場次，例如一季的人不會出現在後三個月。
  const quarterCutoff = computed(() => seasonQuarterCutoff(activityData.value?.dates))
  const seasonRegistrationsForDate = computed(() =>
    seasonRegistrations.value.filter(registration => seasonPlanCoversDateAtCutoff(normalizeSeasonPlan(registration.season_plan), resolvedDate.value, quarterCutoff.value))
  )

  const memberList = computed(() => {
    const capacity = activityData.value?.single_capacity ?? Infinity
    const members = []

    if (activityType.value !== 'season') {
      const date = resolvedDate.value
      seasonRegistrationsForDate.value.forEach(reg => {
        if ((reg.leave_dates || []).includes(date)) return
        if (!reg.cancelled_at && reg.is_self_registration) {
          const rejoinedAt = reg.rejoin_times?.[date]
          const ts = rejoinedAt || reg.created_at
          members.push(registrationSelfEntry(reg, 'season_self', ts, memberGenders.value, { isSeason: true, isRejoined: !!rejoinedAt }))
        }
      })
    } else {
      registrations.value.forEach(reg => {
        if (!reg.cancelled_at && reg.is_self_registration) {
          members.push(registrationSelfEntry(reg, 'self', reg.created_at, memberGenders.value, { seasonPlan: reg.season_plan, _isSeasonSignup: true }))
        }
      })
      members.sort((a, b) => new Date(a._ts) - new Date(b._ts))
      return members.map(({ _ts, ...member }, index) => ({ ...member, status: index >= (activityData.value?.single_capacity ?? Infinity) ? '候補' : undefined }))
    }

    registrations.value.forEach(reg => {
      if (!reg.cancelled_at && reg.is_self_registration) {
        members.push(registrationSelfEntry(reg, 'self', reg.created_at, memberGenders.value))
      }

      ;(reg.guests || []).forEach(guest => {
        if (!guest.cancelled_at) members.push(guestEntry(reg, guest))
      })
    })

    // 開放報名後前 2 小時內，群內成員優先於群外朋友；之後依報名時間排序。
    // （2026-10-04 12:00 前就開放的場次維持舊規則：優先到星期二 23:59。）
    const cutoff = pickupGuestPriorityCutoff(resolvedDate.value, activityData.value?.pickup_open_days_before, activityData.value?.pickup_open_time)
    const promoted = priorityPromotedParticipants(members, cutoff)
    return sortPickupParticipants(members, cutoff).map((entry, index) => {
      const { _ts, isGuest, ...member } = entry
      return { ...member, isPriority: promoted.has(entry), status: index >= capacity ? '候補' : undefined }
    })
  })

  const cancelledMemberList = computed(() => {
    const members = []

    // 取消後重新報名會產生新的報名列，舊的取消列仍在；
    // 同一人目前已在名單上時不再列入已取消，多次取消也只留最近一筆。
    const activeUserIds = new Set(registrations.value.filter(reg => !reg.cancelled_at && reg.is_self_registration).map(reg => reg.user_id))
    const latestCancelledByUser = new Map()
    cancelledRegistrations.value.forEach(reg => {
      if (!reg.is_self_registration) return
      if (!reg.user_id) return members.push(cancelledSelfEntry(reg))
      if (activeUserIds.has(reg.user_id)) return
      const latest = latestCancelledByUser.get(reg.user_id)
      if (!latest || new Date(reg.cancelled_at) > new Date(latest.cancelled_at)) latestCancelledByUser.set(reg.user_id, reg)
    })
    latestCancelledByUser.forEach(reg => members.push(cancelledSelfEntry(reg)))
    ;[...registrations.value, ...seasonRegistrations.value].forEach(reg => {
      ;(reg.guests || [])
        .filter(guest => guest.cancelled_at)
        .forEach(guest => {
          members.push(cancelledGuestEntry(reg, guest))
        })
    })

    return members.sort((a, b) => new Date(b._ts || 0) - new Date(a._ts || 0)).map(({ _ts, ...member }) => member)
  })

  const leaveMemberList = computed(() => {
    if (activityType.value === 'season') return []
    const date = resolvedDate.value
    if (!date) return []
    return (
      seasonRegistrationsForDate.value
        // 已取消的季打報名仍保留當時的請假紀錄，不應再列入請假名單
        .filter(reg => !reg.cancelled_at && (reg.leave_dates || []).includes(date))
        .map(reg => ({
          name: reg.display_name,
          badge: reg.display_name.charAt(0),
          ...memberAvatar(reg),
          // 舊資料可能沒有請假送出時間，此時只顯示名字
          time: formatRegistrationTime(reg.leave_times?.[date]),
          _ts: reg.leave_times?.[date],
        }))
        .sort((a, b) => new Date(b._ts || 0) - new Date(a._ts || 0))
        .map(({ _ts, ...member }) => member)
    )
  })

  return {
    memberList,
    cancelledMemberList,
    leaveMemberList,
  }
}
