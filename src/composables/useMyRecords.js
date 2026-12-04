import { computed, ref } from 'vue'
import { listMyRecordSources, PARTICIPATION_COUNT_START_DATE } from '~/services/registrationService'
import { useLiffStore } from '~/stores/liff'
import { normalizeSeasonPlan, seasonPlanCoversDateAtCutoff, seasonQuarterCutoff, seasonFeePerSession } from '~/utils/seasonPlan'
import { formatTaiwanMonthDay, getTaiwanDateString, getTaiwanWeekday, parseTaiwanDateTime } from '~/utils/taiwanDate'

const WEEKDAY_LABELS = ['日', '一', '二', '三', '四', '五', '六']
const QUARTER_LABELS = ['1~3 月', '4~6 月', '7~9 月', '10~12 月']

function formatDateWithWeekday(dateString) {
  return `${formatTaiwanMonthDay(dateString)}（${WEEKDAY_LABELS[getTaiwanWeekday(dateString)]}）`
}

function quarterIndexOf(dateString) {
  return Math.floor((Number(dateString.split('-')[1]) - 1) / 3)
}

// 與首頁累積次數的 count_past_participations 相同：日期已過，或當天且已過結束時間才算出席。
function isPastSession(dateString, endTime, now, today) {
  if (dateString < today) return true
  if (dateString > today || !endTime) return false
  return now > parseTaiwanDateTime(dateString, endTime)
}

function isPickupUnpaid(registration, activity) {
  const acRequired = Boolean(activity?.ac_enabled) && Number(activity?.ac_fee) > 0
  return !registration.paid_court || (acRequired && !registration.paid_ac)
}

export function useMyRecords() {
  const liffStore = useLiffStore()
  const sources = ref(null)
  const isLoading = ref(true)
  const loadError = ref(false)

  const activitiesById = computed(() => new Map((sources.value?.activities || []).map(activity => [activity.id, activity])))
  const pickupDatesById = computed(() => new Map((sources.value?.pickupActivityDates || []).map(activityDate => [activityDate.id, activityDate])))
  const schedulesBySeasonId = computed(() => {
    const schedules = new Map()
    for (const activityDate of sources.value?.seasonActivityDates ?? []) {
      const schedule = schedules.get(activityDate.season_id) || { sessions: [], dates: [] }
      schedule.sessions.push(activityDate)
      schedule.dates.push(activityDate.activity_date)
      schedules.set(activityDate.season_id, schedule)
    }
    for (const schedule of schedules.values()) {
      schedule.cutoff = seasonQuarterCutoff(schedule.dates)
    }
    return schedules
  })
  const leaveDatesByRegistrationId = computed(() => {
    const leaveDatesById = new Map()
    for (const { registrationId, activityDate } of sources.value?.leaveDates ?? []) {
      const dates = leaveDatesById.get(registrationId) || new Set()
      dates.add(activityDate)
      leaveDatesById.set(registrationId, dates)
    }
    return leaveDatesById
  })
  const seasonRegistrations = computed(() => (sources.value?.registrations || []).filter(registration => !registration.activity_date_id))

  const attendanceRecords = computed(() => {
    if (!sources.value) return []
    const now = new Date()
    const records = []
    const today = getTaiwanDateString(now)

    sources.value.registrations.forEach(registration => {
      const activity = activitiesById.value.get(registration.season_id)

      if (registration.activity_date_id) {
        const activityDate = pickupDatesById.value.get(registration.activity_date_id)
        if (!activityDate || activityDate.activity_date < PARTICIPATION_COUNT_START_DATE || !isPastSession(activityDate.activity_date, activity?.end_time, now, today)) return
        records.push({
          key: `pickup:${registration.id}`,
          date: activityDate.activity_date,
          activityId: registration.season_id,
          activityDateId: activityDate.id,
          unpaid: isPickupUnpaid(registration, activity),
        })
        return
      }

      // 季打的繳費勾選是整季共用且預設未繳，無法代表單場狀態，因此季打場次不標示尚未繳費。
      const schedule = schedulesBySeasonId.value.get(registration.season_id)
      if (!schedule) return
      const plan = normalizeSeasonPlan(registration.season_plan)
      const leaveDates = leaveDatesByRegistrationId.value.get(registration.id)
      schedule.sessions.forEach(activityDate => {
        const date = activityDate.activity_date
        if (date < PARTICIPATION_COUNT_START_DATE || !isPastSession(date, activity?.end_time, now, today)) return
        if (!seasonPlanCoversDateAtCutoff(plan, date, schedule.cutoff) || leaveDates?.has(date)) return
        records.push({
          key: `season:${registration.id}:${activityDate.id}`,
          date,
          activityId: registration.season_id,
          activityDateId: activityDate.id,
          unpaid: false,
        })
      })
    })

    return records
      .sort((a, b) => b.date.localeCompare(a.date) || b.activityDateId - a.activityDateId)
      .map(record => ({
        ...record,
        label: formatDateWithWeekday(record.date),
        to: { name: 'activity', params: { id: record.activityId, activityDateId: record.activityDateId }, query: { type: 'ended' } },
      }))
  })

  const refundGroups = computed(() => {
    if (!sources.value) return []

    return seasonRegistrations.value
      .map(registration => {
        const activity = activitiesById.value.get(registration.season_id)
        const schedule = schedulesBySeasonId.value.get(registration.season_id)
        const plan = normalizeSeasonPlan(registration.season_plan)
        const feePerSession = Number(seasonFeePerSession(plan, activity)) || 0
        // 只退方案涵蓋的場次，例如一季方案不會有後三個月的退費。
        const leaveDates = [...(leaveDatesByRegistrationId.value.get(registration.id) || [])].filter(date => seasonPlanCoversDateAtCutoff(plan, date, schedule?.cutoff)).sort()

        const quarters = leaveDates.reduce((grouped, date) => {
          const year = date.slice(0, 4)
          const quarterIndex = quarterIndexOf(date)
          const key = `${year}-${quarterIndex}`
          const quarter = grouped.get(key) || { key, label: QUARTER_LABELS[quarterIndex], dates: [] }
          quarter.dates.push(date)
          grouped.set(key, quarter)
          return grouped
        }, new Map())

        return {
          registrationId: registration.id,
          title: activity?.title || '季打',
          firstDate: schedule?.dates[0] || '',
          quarters: [...quarters.values()].map(quarter => ({
            key: `${registration.id}:${quarter.key}`,
            label: quarter.label,
            leaveCount: quarter.dates.length,
            refundAmount: quarter.dates.length * feePerSession,
            formattedDates: quarter.dates.map(formatTaiwanMonthDay),
          })),
        }
      })
      .sort((a, b) => b.firstDate.localeCompare(a.firstDate))
  })

  const hasSeasonRegistration = computed(() => seasonRegistrations.value.length > 0)
  const isLoginRequired = computed(() => liffStore.initialized && !liffStore.userId)

  async function loadMyRecords() {
    isLoading.value = true
    loadError.value = false
    try {
      await liffStore.initialize()
      sources.value = await listMyRecordSources(liffStore.userId)
    } catch (error) {
      console.warn('Unable to load my records', error)
      loadError.value = true
    } finally {
      isLoading.value = false
    }
  }

  return {
    attendanceRecords,
    refundGroups,
    hasSeasonRegistration,
    isLoginRequired,
    isLoading,
    loadError,
    loadMyRecords,
  }
}
