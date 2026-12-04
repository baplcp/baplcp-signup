<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import UiDialog from './UiDialog.vue'
import { addTaiwanDays, formatTaiwanDate, formatTaiwanMonthDay, getTaiwanDateString, getTaiwanWeekday, parseTaiwanDate } from '~/utils/taiwanDate'

defineOptions({ inheritAttrs: false })

const props = defineProps({
  label: { type: String, required: true },
  name: String,
  invalid: Boolean,
  disabled: Boolean,
})

// Single dates use YYYY-MM-DD or an empty string, and multiple dates use an array of date strings.
const model = defineModel({ type: [String, Array], required: true })
const emit = defineEmits(['select'])

const weekdays = ['日', '一', '二', '三', '四', '五', '六']
const arrowOffsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }
const monthSwipeThreshold = 48
const isOpen = ref(false)
const today = ref(getTaiwanDateString())
const activeDay = ref(today.value)
const grid = ref(null)
const monthTransition = ref('month-slide-next')
let swipeStart = null

const multiple = computed(() => Array.isArray(model.value))
const selectedDates = computed(() => (multiple.value ? model.value : model.value ? [model.value] : []))
const summary = computed(() => selectedDates.value.map(formatTaiwanMonthDay).join('、'))
const month = computed(() => activeDay.value.slice(0, 7))
const monthLabel = computed(() => `${month.value.slice(0, 4)} 年 ${Number(month.value.slice(5))} 月`)
const selected = computed(() => new Set(selectedDates.value))
const days = computed(() => {
  const firstDay = `${month.value}-01`
  const firstWeekday = getTaiwanWeekday(firstDay)

  return Array.from({ length: 42 }, (_, index) => {
    const value = addTaiwanDays(firstDay, index - firstWeekday)
    const [year, monthNumber, dayNumber] = value.split('-').map(Number)
    return {
      value,
      number: dayNumber,
      inMonth: value.startsWith(month.value),
      label: `${year} 年 ${monthNumber} 月 ${dayNumber} 日，星期${weekdays[index % 7]}`,
    }
  })
})

watch(month, (nextMonth, previousMonth) => {
  monthTransition.value = nextMonth > previousMonth ? 'month-slide-next' : 'month-slide-previous'
})

watch(
  () => props.disabled,
  disabled => {
    if (disabled) closePicker()
  }
)

function openPicker(event) {
  // Safari may leave focus on the page when a button is clicked.
  event.currentTarget.focus({ preventScroll: true })
  today.value = getTaiwanDateString()
  activeDay.value = [...selectedDates.value].sort()[0] || today.value
  isOpen.value = true
}

function closePicker() {
  isOpen.value = false
  swipeStart = null
}

function changeMonth(offset) {
  const nextMonth = parseTaiwanDate(`${month.value}-01`)
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + offset)
  const firstDay = formatTaiwanDate(nextMonth)
  if (grid.value?.contains(document.activeElement)) focusDay(firstDay)
  else activeDay.value = firstDay
}

function startMonthSwipe(event) {
  swipeStart = event.touches.length === 1 ? event.touches[0] : null
}

function endMonthSwipe(event) {
  const start = swipeStart
  swipeStart = null
  const end = event.changedTouches[0]
  if (!start || !end || end.identifier !== start.identifier || event.touches.length) return

  const horizontalDistance = end.clientX - start.clientX
  const verticalDistance = end.clientY - start.clientY
  if (Math.abs(horizontalDistance) < monthSwipeThreshold || Math.abs(horizontalDistance) < Math.abs(verticalDistance) * 1.25) return

  // A swipe that starts on a date should never also activate its button.
  event.preventDefault()
  changeMonth(horizontalDistance < 0 ? 1 : -1)
}

function focusDay(value) {
  activeDay.value = value
  nextTick(() => {
    if (isOpen.value && activeDay.value === value) grid.value?.querySelector(`.date-grid:not([inert]) [data-date="${value}"]`)?.focus()
  })
}

function selectDay(value) {
  if (!isOpen.value) return

  if (multiple.value) {
    const dates = selectedDates.value
    model.value = selected.value.has(value) ? dates.filter(date => date !== value) : [...dates, value].sort()
    focusDay(value)
  } else {
    model.value = value
    closePicker()
  }
  emit('select', value)
}

function handleDayKey(event, value) {
  const offset = arrowOffsets[event.key]
  if (!offset || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return

  event.preventDefault()
  focusDay(addTaiwanDays(value, offset))
}
</script>

<template>
  <button
    v-bind="$attrs"
    type="button"
    class="date-trigger"
    :class="{ 'has-value': summary, 'is-invalid': invalid, 'is-multiple': multiple }"
    :disabled="disabled"
    :aria-label="`${label}，${summary || '請選擇日期'}${multiple && summary ? `，共 ${selectedDates.length} 個日期` : ''}`"
    :aria-invalid="invalid || undefined"
    aria-haspopup="dialog"
    :aria-expanded="isOpen"
    @click="openPicker"
  >
    <span class="date-summary">{{ summary || '請選擇日期' }}</span>
    <span v-if="multiple && selectedDates.length" class="date-count" aria-hidden="true">{{ selectedDates.length }} 個</span>
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="3.5" y="5.5" width="17" height="15" rx="2" />
      <path d="M7.5 3.5v4m9-4v4m-13 3h17m-13 5h2m5 0h2" />
    </svg>
  </button>
  <input v-if="name" type="hidden" :name="name" :value="selectedDates.join(',')" :disabled="disabled" />

  <UiDialog
    :open="isOpen"
    :title="label"
    overlay-class="ui-date-picker-overlay sliding-sheet-overlay phone-container modal-frame"
    content-class="ui-date-picker-sheet sliding-sheet"
    unmount-on-hide
    @close="closePicker"
  >
    <div class="date-picker-header">
      <p class="date-picker-title">{{ label }}</p>
      <button class="date-today" type="button" @click="activeDay = today">回到今天</button>
      <button class="date-close" type="button" aria-label="關閉日曆" @click="closePicker">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
          <path d="m6 6 12 12M18 6 6 18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
        </svg>
      </button>
    </div>

    <div class="date-month-nav">
      <button class="date-nav" type="button" aria-label="上一個月" @click="changeMonth(-1)">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
          <path d="m14 6-6 6 6 6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
      <p class="date-month" aria-live="polite">{{ monthLabel }}</p>
      <button class="date-nav" type="button" aria-label="下一個月" @click="changeMonth(1)">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
          <path d="m10 6 6 6-6 6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
    </div>

    <div class="date-weekdays" aria-hidden="true">
      <span v-for="weekday in weekdays" :key="weekday">{{ weekday }}</span>
    </div>
    <div ref="grid" class="date-grid-frame" role="group" aria-label="日曆日期" @touchstart.passive="startMonthSwipe" @touchend="endMonthSwipe" @touchcancel="swipeStart = null">
      <Transition :name="monthTransition" @before-leave="leavingGrid => (leavingGrid.inert = true)">
        <div :key="month" class="date-grid">
          <button
            v-for="day in days"
            :key="day.value"
            class="date-day"
            :class="{ 'is-outside-month': !day.inMonth, 'is-today': day.value === today, 'is-selected': selected.has(day.value) }"
            type="button"
            :data-date="day.value"
            :tabindex="day.value === activeDay ? 0 : -1"
            :aria-label="day.label"
            :aria-current="day.value === today ? 'date' : undefined"
            :aria-pressed="selected.has(day.value)"
            @click="selectDay(day.value)"
            @keydown="handleDayKey($event, day.value)"
          >
            {{ day.number }}
          </button>
        </div>
      </Transition>
    </div>

    <p v-if="multiple" class="date-selection" aria-live="polite">已選 {{ selectedDates.length }} 個日期</p>
  </UiDialog>
</template>

<style scoped>
.date-trigger {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  min-height: 44px;
  padding: 8px 10px;
  border: 1px solid var(--neutral-300);
  border-radius: 8px;
  background: var(--surface);
  color: var(--muted);
  font-size: 15px;
  text-align: left;
}

.date-trigger.has-value {
  color: var(--text);
}

.date-trigger.is-invalid {
  border-color: var(--danger-500);
  box-shadow: var(--control-error-ring);
}

.date-trigger:disabled {
  cursor: default;
  opacity: 0.55;
}

.date-summary {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.date-trigger.is-multiple .date-summary {
  white-space: normal;
  overflow-wrap: anywhere;
}

.date-count {
  flex: none;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--primary-100);
  color: var(--text);
  font-size: 12px;
  font-weight: 600;
}

.date-trigger svg {
  flex: none;
  color: var(--control-icon);
}

:global(.ui-date-picker-overlay) {
  --motion-overlay: var(--motion-sheet);
  z-index: var(--layer-shared-dialog);
}

:global(.ui-date-picker-overlay[data-state='closed']) {
  --motion-sheet: 0.2s;
}

:global(.ui-date-picker-sheet) {
  max-height: 100%;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 16px 16px calc(16px + env(safe-area-inset-bottom));
  color: var(--text);
}

:global(.ui-date-picker-sheet[data-state='closed']) {
  transition-timing-function: cubic-bezier(0.4, 0, 1, 1);
}

.date-picker-header,
.date-month-nav {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.date-picker-title,
.date-month {
  font-size: 17px;
  font-weight: 600;
}

.date-picker-title {
  margin-inline-end: auto;
}

.date-today {
  min-height: 44px;
  padding-inline: 8px;
  border-radius: 8px;
  color: var(--primary-700);
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
}

.date-month-nav {
  margin-block: 4px 8px;
  padding: 2px 4px;
  border-radius: 12px;
  background: var(--primary-100);
}

.date-nav,
.date-close {
  display: grid;
  place-items: center;
  width: 44px;
  min-height: 44px;
  border-radius: 8px;
  color: var(--primary-700);
}

.date-close {
  color: var(--control-icon);
}

.date-weekdays,
.date-grid {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 3px;
}

.date-weekdays {
  margin-bottom: 4px;
  color: var(--muted);
  font-size: 13px;
  text-align: center;
}

.date-grid-frame {
  position: relative;
  overflow: hidden;
  overflow: clip;
  touch-action: pan-y pinch-zoom;
}

.month-slide-next-leave-active,
.month-slide-previous-leave-active {
  position: absolute;
  inset: 0;
}

@media (prefers-reduced-motion: no-preference) {
  .month-slide-next-enter-active,
  .month-slide-next-leave-active,
  .month-slide-previous-enter-active,
  .month-slide-previous-leave-active {
    transition: transform 0.22s cubic-bezier(0.25, 0.65, 0.35, 1);
  }

  .month-slide-next-enter-from,
  .month-slide-previous-leave-to {
    transform: translateX(100%);
  }

  .month-slide-previous-enter-from,
  .month-slide-next-leave-to {
    transform: translateX(-100%);
  }
}

.date-day {
  min-height: 44px;
  border-radius: 9px;
  font-size: 15px;
  font-variant-numeric: tabular-nums;
}

.date-day.is-outside-month {
  color: var(--muted);
}

.date-day.is-today {
  box-shadow: inset 0 0 0 1px var(--primary-700);
  font-weight: 600;
}

.date-day.is-selected {
  background: var(--primary-700);
  color: var(--neutral-0);
  font-weight: 600;
}

.date-day.is-today.is-selected {
  box-shadow: inset 0 0 0 2px var(--primary-300);
}

.date-day:focus-visible {
  outline-offset: -3px;
}

.date-day.is-selected:focus-visible {
  outline-color: var(--neutral-0);
}

@media (hover: hover) {
  .date-day:not(.is-selected):hover,
  .date-today:hover,
  .date-close:hover {
    background: var(--primary-100);
  }

  .date-nav:hover svg {
    filter: brightness(0.85);
  }
}

.date-selection {
  margin-top: 10px;
  color: var(--muted);
  font-size: 13px;
  text-align: center;
}

@media (prefers-reduced-motion: reduce) {
  :global(.ui-date-picker-overlay[data-state]) {
    --motion-sheet: 0s;
  }
}
</style>
