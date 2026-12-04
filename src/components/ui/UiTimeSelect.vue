<script setup>
import { computed, reactive, ref, watch } from 'vue'
import UiDialog from './UiDialog.vue'

defineOptions({ inheritAttrs: false })

const props = defineProps({
  modelValue: {
    type: String,
    default: '',
  },
  name: {
    type: String,
    default: undefined,
  },
  label: {
    type: String,
    required: true,
  },
  placeholder: {
    type: String,
    default: '',
  },
  invalid: Boolean,
  disabled: Boolean,
  hourOnly: Boolean,
  zIndex: {
    type: [Number, String],
    default: null,
  },
})

const emit = defineEmits(['update:modelValue', 'confirm'])

const hourColumn = { key: 'hour', label: '小時', count: 24 }
const minuteColumn = { key: 'minute', label: '分鐘', count: 60 }
const columns = computed(() => (props.hourOnly ? [hourColumn] : [hourColumn, minuteColumn]))
const isOpen = ref(false)
const draft = reactive({ hour: 6, minute: 0 })
const wheels = {}

function formatPart(value) {
  return String(value).padStart(2, '0')
}

const selectedTime = computed(() => `${formatPart(draft.hour)}:${formatPart(props.hourOnly ? 0 : draft.minute)}`)
const buttonText = computed(() => props.modelValue || props.placeholder || props.label)
const buttonLabel = computed(() => (buttonText.value === props.label ? props.label : `${props.label}，${buttonText.value}`))

function openPicker(event) {
  // Safari may leave focus on the page when a button is clicked.
  event.currentTarget.focus({ preventScroll: true })
  const validTime = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(props.modelValue)
  draft.hour = validTime ? Number(validTime[1]) : 6
  draft.minute = validTime ? Number(validTime[2]) : 0
  isOpen.value = true
}

watch(
  [isOpen, columns],
  ([open]) => {
    if (!open) return
    for (const { key } of columns.value) selectPart(key, draft[key])
  },
  { flush: 'post' }
)

watch(
  () => props.disabled,
  disabled => {
    if (disabled) closePicker()
  }
)

function closePicker() {
  isOpen.value = false
}

function confirmTime() {
  for (const column of columns.value) syncWheel(column)
  const value = selectedTime.value
  closePicker()
  emit('update:modelValue', value)
  emit('confirm', value)
}

function selectPart(key, value) {
  const wheel = wheels[key]
  if (!wheel?.firstElementChild) return
  draft[key] = value
  wheel.scrollTop = value * wheel.firstElementChild.offsetHeight
}

function syncWheel({ key, count }) {
  if (!isOpen.value) return
  const wheel = wheels[key]
  const rowHeight = wheel?.firstElementChild?.offsetHeight
  if (!rowHeight) return
  draft[key] = Math.min(count - 1, Math.max(0, Math.round(wheel.scrollTop / rowHeight)))
}

function handleWheelKey(event, column) {
  const { key, count } = column
  let value
  switch (event.key) {
    case 'ArrowUp':
      value = (draft[key] + 1) % count
      break
    case 'ArrowDown':
      value = (draft[key] + count - 1) % count
      break
    case 'Home':
      value = 0
      break
    case 'End':
      value = count - 1
      break
    default:
      return
  }
  event.preventDefault()
  selectPart(key, value)
}
</script>

<template>
  <button
    v-bind="$attrs"
    class="ui-time-select"
    type="button"
    :class="{ 'has-value': modelValue, 'is-invalid': invalid }"
    :aria-label="buttonLabel"
    :aria-invalid="invalid || undefined"
    aria-haspopup="dialog"
    :aria-expanded="isOpen"
    :disabled="disabled"
    @click="openPicker"
  >
    <span>{{ buttonText }}</span>
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M4 6l4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  </button>
  <input v-if="name" type="hidden" :name="name" :value="modelValue" :disabled="disabled" />
  <UiDialog
    :open="isOpen"
    :title="`選擇${label}`"
    :z-index="zIndex"
    overlay-class="ui-time-select-overlay sliding-sheet-overlay phone-container modal-frame"
    content-class="ui-time-select-sheet sliding-sheet"
    unmount-on-hide
    @close="closePicker"
  >
    <header class="time-select-header">
      <p class="time-select-title">{{ label }}</p>
      <p class="time-select-preview">{{ selectedTime }}</p>
    </header>

    <div class="time-select-columns">
      <div v-for="column in columns" :key="column.key" class="time-select-column">
        <p class="time-select-unit">{{ column.label }}</p>
        <div class="time-select-wheel-frame">
          <div
            :ref="el => (wheels[column.key] = el)"
            class="time-select-wheel"
            role="spinbutton"
            tabindex="0"
            :aria-label="column.label"
            :aria-valuemin="0"
            :aria-valuemax="column.count - 1"
            :aria-valuenow="draft[column.key]"
            @scroll.passive="syncWheel(column)"
            @keydown="handleWheelKey($event, column)"
          >
            <div
              v-for="number in column.count"
              :key="number"
              class="time-select-option"
              :class="{ 'is-selected': draft[column.key] === number - 1 }"
              aria-hidden="true"
              @click="selectPart(column.key, number - 1)"
            >
              {{ formatPart(number - 1) }}
            </div>
          </div>
        </div>
      </div>
    </div>

    <footer class="time-select-actions">
      <button class="time-select-cancel" type="button" @click="closePicker">取消</button>
      <button class="time-select-confirm" type="button" @click="confirmTime">完成</button>
    </footer>
  </UiDialog>
</template>

<style scoped>
.ui-time-select {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 2px;
  min-width: 0;
  min-height: 44px;
  padding: 8px;
  border: 1px solid var(--neutral-300);
  border-radius: 8px;
  background: var(--surface);
  color: var(--muted);
  text-align: left;
  font-size: 15px;
  font-variant-numeric: tabular-nums;
}

.ui-time-select > span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ui-time-select.has-value {
  color: var(--text);
}

.ui-time-select.has-value > span {
  flex-shrink: 0;
}

.ui-time-select svg {
  min-width: 0;
  width: 12px;
  height: 12px;
  color: var(--control-icon);
}

.ui-time-select:focus-visible,
.time-select-wheel:focus-visible {
  outline: 2px solid var(--primary-700);
  outline-offset: 2px;
}

.ui-time-select.is-invalid {
  border-color: var(--danger-500);
  box-shadow: var(--control-error-ring);
}

.ui-time-select:disabled {
  cursor: default;
  opacity: 0.55;
}

:global(.ui-time-select-overlay) {
  --motion-overlay: var(--motion-sheet);
  z-index: var(--layer-shared-dialog);
}

:global(.ui-time-select-overlay[data-state='closed']) {
  --motion-sheet: 0.2s;
}

:global(.ui-time-select-sheet[data-state='closed']) {
  transition-timing-function: cubic-bezier(0.4, 0, 1, 1);
}

:global(.ui-time-select-sheet) {
  max-height: 100%;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 16px 20px calc(16px + env(safe-area-inset-bottom));
  color: var(--text);
}

.time-select-header {
  display: grid;
  gap: 2px;
  text-align: center;
}

.time-select-title {
  color: var(--muted);
  font-size: 14px;
  font-weight: 600;
}

.time-select-preview {
  font-size: 32px;
  line-height: 1.25;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.time-select-columns {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  gap: 12px;
  margin-block: 12px 16px;
}

.time-select-unit {
  margin-bottom: 4px;
  color: var(--muted);
  font-size: 13px;
  text-align: center;
}

.time-select-wheel-frame {
  --time-option-height: 44px;
  position: relative;
}

.time-select-wheel-frame::before {
  content: '';
  position: absolute;
  inset-inline: 0;
  top: var(--time-option-height);
  height: var(--time-option-height);
  border-radius: 10px;
  background: var(--primary-100);
  pointer-events: none;
}

.time-select-wheel {
  position: relative;
  height: calc(3 * var(--time-option-height));
  overflow-y: auto;
  overscroll-behavior-y: contain;
  scroll-snap-type: y mandatory;
  scrollbar-width: none;
  border-radius: 10px;
}

.time-select-wheel::-webkit-scrollbar {
  display: none;
}

.time-select-wheel::before,
.time-select-wheel::after {
  content: '';
  display: block;
  height: var(--time-option-height);
}

.time-select-option {
  display: grid;
  place-items: center;
  height: var(--time-option-height);
  scroll-snap-align: center;
  color: var(--muted);
  cursor: pointer;
  user-select: none;
  font-size: 20px;
  font-variant-numeric: tabular-nums;
}

.time-select-option.is-selected {
  color: var(--text);
  font-weight: 600;
}

.time-select-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.time-select-actions button {
  min-height: 44px;
  border-radius: 10px;
  font-weight: 600;
}

.time-select-cancel {
  background: var(--neutral-100);
  color: var(--neutral-700);
}

.time-select-confirm {
  background: var(--primary-700);
  color: var(--neutral-0);
}

@media (prefers-reduced-motion: reduce) {
  :global(.ui-time-select-overlay[data-state]) {
    --motion-sheet: 0s;
  }
}
</style>
