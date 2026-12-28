<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import UiFeedback from '~/components/ui/UiFeedback.vue'
import UiSegmentedControl from '~/components/ui/UiSegmentedControl.vue'
import { getActivity } from '~/services/activityService'
import { listSeasonRegistrations } from '~/services/registrationService'
import { useLiffStore } from '~/stores/liff'
import { normalizeSeasonPlan, seasonFeePerSession, seasonPlanCoversDateAtCutoff, seasonQuarterCutoff } from '~/utils/seasonPlan'
import { formatTaiwanMonthDay } from '~/utils/taiwanDate'

const route = useRoute()
const liffStore = useLiffStore()
const activityId = Number(route.params.id)

const activity = ref(null)
const registrations = ref([])
const isLoading = ref(true)
const loadError = ref(false)
const selectedQuarterIndex = ref(0)
const failedAvatarIds = ref(new Set())

const QUARTER_DEFS = [
  { label: '1~3 月', months: [1, 2, 3] },
  { label: '4~6 月', months: [4, 5, 6] },
  { label: '7~9 月', months: [7, 8, 9] },
  { label: '10~12 月', months: [10, 11, 12] },
]

const activeQuarters = computed(() => {
  if (!activity.value?.dates) return []
  const months = new Set(activity.value.dates.map(d => Number(d.split('-')[1])))
  return QUARTER_DEFS.filter(q => q.months.some(m => months.has(m)))
})

const quarterOptions = computed(() => activeQuarters.value.map(({ label }, index) => ({ label, value: index })))
const selectedMonths = computed(() => activeQuarters.value[selectedQuarterIndex.value]?.months ?? [])
const quarterCutoff = computed(() => seasonQuarterCutoff(activity.value?.dates))

const membersWithLeave = computed(() => {
  if (!activity.value) return []

  const months = selectedMonths.value
  const cutoff = quarterCutoff.value
  const members = []

  for (const registration of registrations.value) {
    if (!Array.isArray(registration.leave_dates)) continue

    const plan = normalizeSeasonPlan(registration.season_plan)
    // 退費只計入所選季度內、且由該成員方案涵蓋的請假日期。
    const leaveDates = registration.leave_dates.filter(date => {
      const month = Number(date.split('-')[1])
      return months.includes(month) && seasonPlanCoversDateAtCutoff(plan, date, cutoff)
    })
    if (!leaveDates.length) continue

    const fee = seasonFeePerSession(plan, activity.value)
    const formattedDates = leaveDates.sort().map(formatTaiwanMonthDay)
    members.push({
      userId: registration.user_id,
      displayName: registration.display_name || '—',
      image: registration.picture_url || null,
      leaveCount: leaveDates.length,
      refundAmount: leaveDates.length * (fee ?? 0),
      formattedDates,
    })
  }
  return members.sort((a, b) => b.refundAmount - a.refundAmount)
})

const totalRefund = computed(() => membersWithLeave.value.reduce((sum, m) => sum + m.refundAmount, 0))

function avatarChar(name) {
  return name ? name.charAt(0) : '?'
}

function hasAvatarImage(member) {
  return Boolean(member.image) && !failedAvatarIds.value.has(member.userId)
}

function onAvatarError(member) {
  failedAvatarIds.value.add(member.userId)
}

async function loadRefundDetail() {
  isLoading.value = true
  loadError.value = false
  try {
    const [act, regs] = await Promise.all([getActivity(activityId), listSeasonRegistrations(activityId, liffStore)])
    activity.value = act
    registrations.value = regs
  } catch {
    loadError.value = true
  } finally {
    isLoading.value = false
  }
}

onMounted(loadRefundDetail)
</script>

<template>
  <main class="refund-detail-page">
    <div class="page-header">
      <h1 class="page-title">{{ activity?.title || '季打退費' }}</h1>
    </div>

    <template v-if="!isLoading && !loadError">
      <UiSegmentedControl v-if="quarterOptions.length > 1" v-model="selectedQuarterIndex" :items="quarterOptions" variant="filled" aria-label="退款季度" />

      <div class="summary-bar">
        <div class="stat-label">應退總額</div>
        <div class="stat-value">${{ totalRefund.toLocaleString() }}</div>
      </div>

      <div v-if="membersWithLeave.length > 0" class="member-list">
        <div v-for="m in membersWithLeave" :key="m.userId" class="member-row">
          <div class="m-avatar">
            <img v-if="hasAvatarImage(m)" :src="m.image" alt="" @error="onAvatarError(m)" />
            <template v-else>{{ avatarChar(m.displayName) }}</template>
          </div>
          <div class="m-info">
            <div class="m-name">{{ m.displayName }}</div>
            <div class="m-dates">
              <span v-if="m.formattedDates.length > 0">請假：{{ m.formattedDates.join('、') }}</span>
            </div>
          </div>
          <div class="m-right">
            <div class="leave-count">{{ m.leaveCount }} 次</div>
            <div class="refund-amt">${{ m.refundAmount.toLocaleString() }}</div>
          </div>
        </div>
      </div>
      <UiFeedback v-else kind="empty" message="本季目前沒有成員請假" />
    </template>

    <UiFeedback v-if="isLoading" kind="loading" message="載入中…" />
    <UiFeedback v-else-if="loadError" kind="error" message="無法載入退費資料，請確認網路後再試一次。" @retry="loadRefundDetail" />
  </main>
</template>

<style scoped>
.refund-detail-page {
  background: var(--surface);
  min-height: 100%;
  padding: 31px var(--page-inline-space) 40px;
}

.page-header {
  margin-bottom: 20px;
}

.page-title {
  margin: 0;
  font-size: 24px;
  line-height: 1.36;
  letter-spacing: 0.48px;
  font-weight: 700;
  color: var(--text);
}

.summary-bar {
  background: rgba(248, 222, 183, 0.18);
  border: 1px solid rgba(217, 141, 53, 0.2);
  border-radius: 12px;
  padding: 14px 16px;
  margin-bottom: 24px;
}

.stat-label {
  font-size: 13px;
  color: #c79051;
  margin-bottom: 4px;
}

.stat-value {
  font-size: 26px;
  font-weight: 700;
  color: #c79051;
  letter-spacing: 0.5px;
}

.member-list {
  display: grid;
  gap: 0;
}

.member-row {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 14px 0;
  border-bottom: 1px solid var(--border-subtle, rgba(16, 24, 64, 0.06));
}

.member-row:last-child {
  border-bottom: none;
}

.m-avatar {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: #a8b1f4;
  color: #fff;
  display: grid;
  place-items: center;
  font-size: 14px;
  font-weight: 500;
  flex-shrink: 0;
  overflow: hidden;
}

.m-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.m-info {
  flex: 1;
  min-width: 0;
}

.m-name {
  font-size: 14px;
  font-weight: 500;
  color: var(--text);
  margin-bottom: 4px;
}

.m-dates {
  font-size: 12px;
  color: var(--muted-soft, #8f95b2);
  line-height: 1.6;
  word-break: break-all;
}

.m-right {
  text-align: right;
  flex-shrink: 0;
}

.leave-count {
  font-size: 12px;
  color: var(--muted-soft, #8f95b2);
  margin-bottom: 2px;
}

.refund-amt {
  font-size: 15px;
  font-weight: 600;
  color: #c79051;
}
</style>
