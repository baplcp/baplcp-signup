<script setup>
import { computed } from 'vue'
import { INPUT_LIMITS } from '~/config/inputLimits'
import { parseDaysBefore } from '~/utils/activityForm'
import { addTaiwanDays, getTaiwanDateString, getTaiwanWeekday, parseTaiwanDate } from '~/utils/taiwanDate'
import UiChoiceCard from '~/components/ui/UiChoiceCard.vue'
import UiInput from '~/components/ui/UiInput.vue'
import UiTimeSelect from '~/components/ui/UiTimeSelect.vue'

const props = defineProps({
  form: {
    type: Object,
    required: true,
  },
  selectedDates: {
    type: Array,
    default: () => [],
  },
  dayBeforeOptions: {
    type: Array,
    required: true,
  },
  isError: {
    type: Function,
    required: true,
  },
})

const emit = defineEmits(['clear-error', 'set-choice'])

function isChoiceActive(field, value) {
  return props.form[field] === value
}

function isChoiceCondensed(field) {
  return props.form[field] === 'unlimited'
}

function confirmPickupCloseTime() {
  emit('set-choice', 'deadlineType', 'custom')
  emit('clear-error', 'pickupCloseTime')
}

function confirmReminderTime() {
  emit('set-choice', 'reminderEnabled', 'enabled')
  emit('clear-error', 'reminderTime')
}

const WEEKDAY_LABELS = ['日', '一', '二', '三', '四', '五', '六']
const sortedDates = computed(() => [...props.selectedDates].sort())

function calcNextDateHint(daysBefore, timeStr) {
  if (daysBefore === null || !timeStr || !props.selectedDates.length) return null

  const today = parseTaiwanDate(getTaiwanDateString())

  for (const dateStr of sortedDates.value) {
    const targetDate = addTaiwanDays(dateStr, -daysBefore)
    const target = parseTaiwanDate(targetDate)
    if (target >= today) {
      return `${target.getUTCMonth() + 1}月${target.getUTCDate()}日（週${WEEKDAY_LABELS[getTaiwanWeekday(targetDate)]}）${timeStr}`
    }
  }
  return null
}

const nextPickupOpenHint = computed(() => calcNextDateHint(parseDaysBefore(props.form.pickupOpenDate), props.form.pickupOpenTime))

const nextReminderHint = computed(() => {
  if (props.form.reminderEnabled !== 'enabled') return null
  return calcNextDateHint(parseDaysBefore(props.form.reminderDaysBefore), props.form.reminderTime)
})
</script>

<template>
  <section class="section" aria-labelledby="pickup-title">
    <h2 id="pickup-title" class="section-title">臨打報名</h2>

    <label class="field">
      <span class="field-label">通知標題</span>
      <UiInput
        v-model="form.pickupLabel"
        name="pickupLabel"
        type="text"
        autocomplete="off"
        placeholder="例：週日臨打報名"
        :maxlength="INPUT_LIMITS.pickupLabel"
        :invalid="isError('pickupLabel')"
        aria-describedby="pickup-label-limit"
        @input="emit('clear-error', 'pickupLabel')"
      />
      <p v-if="isError('pickupLabel')" id="pickup-label-limit" class="field-error" role="alert">通知標題最多 {{ INPUT_LIMITS.pickupLabel }} 字</p>
      <p v-else id="pickup-label-limit" class="field-limit">最多 {{ INPUT_LIMITS.pickupLabel }} 字</p>
    </label>

    <div class="field">
      <p class="field-label">開放時間</p>
      <div class="time-row is-rule">
        <span class="inline-text">每次活動</span>
        <span class="select-wrap">
          <select
            v-model="form.pickupOpenDate"
            name="pickupOpenDate"
            :class="{ 'is-placeholder': form.pickupOpenDate === '', 'is-error': isError('pickupOpenDate') }"
            @change="emit('clear-error', 'pickupOpenDate')"
          >
            <option value="">幾天前</option>
            <option v-for="option in dayBeforeOptions" :key="`pickup-open-date-${option}`" :value="option">{{ option }}</option>
          </select>
        </span>
        <span class="inline-text">的</span>
        <UiTimeSelect
          v-model="form.pickupOpenTime"
          name="pickupOpenTime"
          label="臨打開放時間"
          placeholder="幾點"
          :invalid="isError('pickupOpenTime')"
          @confirm="emit('clear-error', 'pickupOpenTime')"
        />
      </div>
      <p v-if="nextPickupOpenHint" class="next-hint">下次將於 {{ nextPickupOpenHint }} 開放</p>
    </div>

    <div class="field">
      <p class="field-label"><strong>截止時間</strong></p>
      <div class="choice-stack">
        <UiChoiceCard
          :active="isChoiceActive('deadlineType', 'unlimited')"
          :condensed="isChoiceCondensed('deadlineType')"
          title="不限時間"
          copy="活動開始前皆可報名"
          @select="emit('set-choice', 'deadlineType', 'unlimited')"
        />
        <UiChoiceCard :active="isChoiceActive('deadlineType', 'custom')" :condensed="isChoiceCondensed('deadlineType')" title="設定截止時間" @select="emit('set-choice', 'deadlineType', 'custom')">
          <span class="choice-rule">
            <span>每次活動</span>
            <span class="select-wrap" @click.stop="emit('set-choice', 'deadlineType', 'custom')">
              <select
                v-model="form.pickupCloseDate"
                name="pickupCloseDate"
                :class="{ 'is-placeholder': form.pickupCloseDate === '', 'is-error': isError('pickupCloseDate') }"
                @change="emit('clear-error', 'pickupCloseDate')"
              >
                <option value="">幾天前</option>
                <option v-for="option in dayBeforeOptions" :key="`pickup-close-date-${option}`" :value="option">{{ option }}</option>
              </select>
            </span>
            <span>的</span>
            <UiTimeSelect v-model="form.pickupCloseTime" name="pickupCloseTime" label="臨打截止時間" placeholder="幾點" :invalid="isError('pickupCloseTime')" @confirm="confirmPickupCloseTime" />
          </span>
        </UiChoiceCard>
      </div>
      <input v-model="form.deadlineType" name="deadlineType" type="hidden" />
    </div>

    <div class="field">
      <p class="field-label">活動前提醒</p>
      <div class="choice-stack">
        <UiChoiceCard
          :active="isChoiceActive('reminderEnabled', 'disabled')"
          :condensed="form.reminderEnabled === 'disabled'"
          title="不提醒"
          copy="活動前不發送報名成功提醒"
          @select="emit('set-choice', 'reminderEnabled', 'disabled')"
        />
        <UiChoiceCard :active="isChoiceActive('reminderEnabled', 'enabled')" :condensed="false" title="發送提醒" @select="emit('set-choice', 'reminderEnabled', 'enabled')">
          <span class="choice-rule">
            <span>每次活動</span>
            <span class="select-wrap" @click.stop="emit('set-choice', 'reminderEnabled', 'enabled')">
              <select
                v-model="form.reminderDaysBefore"
                name="reminderDaysBefore"
                :class="{ 'is-placeholder': form.reminderDaysBefore === '', 'is-error': isError('reminderDaysBefore') }"
                @change="emit('clear-error', 'reminderDaysBefore')"
              >
                <option value="">幾天前</option>
                <option value="前 0 天">當天（前 0 天）</option>
                <option v-for="option in dayBeforeOptions" :key="`reminder-date-${option}`" :value="option">{{ option }}</option>
              </select>
            </span>
            <span>的</span>
            <UiTimeSelect v-model="form.reminderTime" name="reminderTime" label="活動前提醒時間" placeholder="幾點" hour-only :invalid="isError('reminderTime')" @confirm="confirmReminderTime" />
            <span>發送</span>
          </span>
          <p v-if="nextReminderHint" class="next-hint next-hint--in-card">下次將於 {{ nextReminderHint }} 發送</p>
        </UiChoiceCard>
      </div>
    </div>
  </section>
</template>

<style scoped>
.time-row.is-rule {
  grid-template-columns: auto minmax(0, 1fr) auto minmax(0, 1fr);
}

.select-wrap {
  display: block;
  min-width: 0;
  position: relative;
}

.choice-stack {
  display: grid;
  gap: 12px;
}

.choice-rule {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: center;
  gap: 8px;
  margin-top: 4px;
  color: var(--text);
  font-size: 14px;
  line-height: 1.35;
}

.time-row.is-rule select,
.choice-rule select {
  font-size: 15px;
}

.next-hint {
  margin: 2px 0 0;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.4;
}

.next-hint--in-card {
  margin-top: 6px;
}
</style>
