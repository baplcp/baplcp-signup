<script setup>
import { nextTick, onMounted, onUnmounted, ref } from 'vue'

defineProps({
  date: {
    type: String,
    default: '',
  },
  weekday: {
    type: String,
    default: '',
  },
  time: {
    type: String,
    required: true,
  },
  location: {
    type: String,
    required: true,
  },
  statusLabel: {
    type: String,
    required: true,
  },
  statusValue: {
    type: String,
    required: true,
  },
  statusTone: {
    type: String,
    default: 'default',
  },
  feeAmount: {
    type: [Number, String],
    required: true,
  },
  feeState: {
    type: String,
    default: '',
  },
  feeAriaLabel: {
    type: String,
    required: true,
  },
  feeStateTone: {
    type: String,
    default: 'default',
  },
  isLoading: {
    type: Boolean,
    default: false,
  },
  shadowTone: {
    type: String,
    default: 'primary',
  },
  vacancyLabel: {
    type: String,
    default: '',
  },
  vacancyValue: {
    type: [Number, String],
    default: '',
  },
  vacancyTone: {
    type: String,
    default: 'teal',
  },
  sessionCount: {
    type: Number,
    default: 0,
  },
  isAdmin: {
    type: Boolean,
    default: false,
  },
  acEnabled: {
    type: Boolean,
    default: false,
  },
})

const emit = defineEmits(['update:acEnabled', 'view-dates'])

const showDropdown = ref(false)
const acToggleRef = ref(null)
const dropdownStyle = ref({})
const moneyIcon = import.meta.env.BASE_URL + 'images/money-icon.png'
const airconditionerIcon = import.meta.env.BASE_URL + 'images/airconditioner-icon.png'

function updateDropdownPosition() {
  if (!acToggleRef.value) return
  const rect = acToggleRef.value.getBoundingClientRect()
  dropdownStyle.value = {
    position: 'fixed',
    top: `${rect.bottom + 6}px`,
    left: `${rect.left}px`,
    zIndex: 'var(--layer-floating)',
  }
}

async function toggleDropdown() {
  if (showDropdown.value) {
    showDropdown.value = false
    return
  }
  showDropdown.value = true
  await nextTick()
  updateDropdownPosition()
}

function selectAc(value) {
  emit('update:acEnabled', value)
  showDropdown.value = false
}

function handleDocumentClick(e) {
  if (acToggleRef.value && !acToggleRef.value.contains(e.target)) {
    showDropdown.value = false
  }
}

onMounted(() => document.addEventListener('click', handleDocumentClick))
onUnmounted(() => document.removeEventListener('click', handleDocumentClick))
</script>

<template>
  <section class="summary-card activity-summary-card" :class="`summary-card--${shadowTone}`" aria-label="活動摘要">
    <div class="summary-main activity-summary-main">
      <div v-if="vacancyLabel" class="summary-vacancy" :class="`summary-vacancy--${vacancyTone}`">
        <p class="summary-vacancy-label">{{ vacancyLabel }}</p>
        <p v-if="isLoading" class="summary-vacancy-value" aria-hidden="true">
          <span class="summary-skel summary-skel-vacancy-value"></span>
        </p>
        <p v-else class="summary-vacancy-value">{{ vacancyValue }}</p>
      </div>
      <div class="summary-info activity-summary-info">
        <p class="summary-time activity-summary-time">
          <template v-if="date">
            <span class="summary-date activity-summary-date"
              >{{ date }}<span class="summary-weekday activity-summary-weekday">（{{ weekday }}）</span></span
            >
            <span class="summary-separator activity-summary-separator">|</span>
          </template>
          <span>{{ time }}</span>
        </p>
        <p class="summary-location activity-summary-location">{{ location }}</p>
        <div v-if="sessionCount > 0" class="summary-session-row">
          <span class="summary-session-count">共 {{ sessionCount }} 次</span>
          <button class="summary-view-dates-btn" type="button" @click="emit('view-dates')">查看所有日期</button>
        </div>
      </div>
    </div>
    <div class="summary-status activity-summary-status">
      <p class="summary-status-text activity-summary-status-text">
        {{ statusLabel }}：<template v-if="isLoading"><span class="summary-skel summary-skel-status" aria-hidden="true"></span></template>
        <span v-else class="summary-status-value" :class="`summary-status-value--${statusTone}`">{{ statusValue }}</span>
      </p>
      <div class="summary-fee activity-summary-fee" :aria-label="feeAriaLabel">
        <div v-if="isAdmin" class="ac-control" @click.stop="toggleDropdown">
          <img class="summary-fee-money activity-summary-fee-money" :src="moneyIcon" alt="" aria-hidden="true" />
          <img v-if="acEnabled" class="summary-fee-air activity-summary-fee-air" :src="airconditionerIcon" alt="" aria-hidden="true" />
          <button ref="acToggleRef" class="ac-toggle-btn" type="button" :aria-label="acEnabled ? '已開冷氣，點擊更改' : '未開冷氣，點擊更改'" aria-haspopup="menu" :aria-expanded="showDropdown">
            <svg class="ac-chevron" :class="{ 'is-open': showDropdown }" viewBox="0 0 12 8" fill="none" aria-hidden="true">
              <path d="M1 1.5L6 6.5L11 1.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </button>
          <Teleport to="body">
            <div v-if="showDropdown" class="ac-dropdown" :style="dropdownStyle" role="menu">
              <button class="ac-option" :class="{ 'is-selected': acEnabled }" type="button" role="menuitem" @click="selectAc(true)">開冷氣</button>
              <button class="ac-option" :class="{ 'is-selected': !acEnabled }" type="button" role="menuitem" @click="selectAc(false)">沒開冷氣</button>
            </div>
          </Teleport>
        </div>
        <img v-else class="summary-fee-money activity-summary-fee-money" :src="moneyIcon" alt="" aria-hidden="true" />
        <img v-if="!isAdmin && acEnabled" class="summary-fee-air activity-summary-fee-air" :src="airconditionerIcon" alt="" aria-hidden="true" />
        <template v-if="isLoading">
          <span class="summary-skel summary-skel-fee" aria-hidden="true"></span>
        </template>
        <template v-else>
          <span class="summary-fee-amount activity-summary-fee-amount">${{ feeAmount }}</span>
          <span v-if="feeState" class="summary-fee-state activity-summary-fee-state" :class="`summary-fee-state--${feeStateTone}`">{{ feeState }}</span>
        </template>
      </div>
    </div>
  </section>
</template>

<style scoped>
.activity-summary-card {
  position: relative;
  z-index: 3;
  margin: -88px 16px 0;
  min-height: 107px;
  padding: 16px 16px 0;
  background: var(--surface);
  border-radius: 12px;
  overflow: hidden;
}

.activity-summary-main {
  display: flex;
  align-items: center;
  gap: 17px;
  padding-bottom: 16px;
}

.activity-summary-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 6px;
}

.activity-summary-time {
  margin: 0;
  display: flex;
  align-items: center;
  gap: 0;
  color: var(--neutral-700);
  font-size: 22px;
  line-height: 1.25;
  font-weight: 700;
  white-space: nowrap;
}

.activity-summary-date {
  letter-spacing: 0;
  font-kerning: normal;
  font-feature-settings: 'kern';
  margin-right: -2px;
}

.activity-summary-weekday {
  display: inline-block;
  font-size: 13px;
  transform: translateX(-4px);
}

.activity-summary-separator {
  display: inline-block;
  width: 1px;
  height: 18px;
  margin: 0 12px 0 2px;
  background: var(--neutral-300);
  color: var(--neutral-300);
  font-size: 0;
  line-height: 0;
  font-weight: 400;
}

.activity-summary-location {
  margin: 0;
  color: var(--neutral-700);
  font-size: 15px;
  line-height: 1.25;
  font-weight: 400;
  opacity: 0.85;
  white-space: nowrap;
}

.activity-summary-status {
  margin: 0 -16px;
  padding: 16px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  border-top: 1px solid var(--line);
}

.activity-summary-status-text {
  margin: 0;
  min-width: 0;
  color: var(--neutral-700);
  font-size: 15px;
  line-height: 1.4;
  font-weight: 400;
  white-space: nowrap;
}

.activity-summary-fee {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
  color: var(--neutral-700);
  white-space: nowrap;
}

.activity-summary-fee-money,
.activity-summary-fee-air {
  width: 22px;
  height: 22px;
  flex: 0 0 auto;
}

.activity-summary-fee-money {
  margin-right: -10px;
}

.activity-summary-fee-air {
  margin-right: -4px;
}

.activity-summary-fee-amount,
.activity-summary-fee-state {
  font-size: 15px;
  line-height: 1.25;
}

.activity-summary-fee-amount {
  margin-right: -4px;
  font-weight: 700;
  letter-spacing: 0;
}

.activity-summary-fee-state {
  font-weight: 400;
}

.summary-card--primary {
  box-shadow: var(--shadow-primary-card);
}

.theme-xmas .summary-card--primary {
  box-shadow: 2px 2px 28px rgba(190, 137, 66, 0.3);
}

.summary-card--muted {
  box-shadow: 2px 2px 28px rgba(143, 149, 178, 0.24);
}

.summary-vacancy {
  width: 70px;
  min-height: 70px;
  flex: 0 0 auto;
  border-radius: 9px;
  background: rgba(220, 245, 245, 0.7);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 8px 12px;
  text-align: center;
}

.summary-vacancy--orange {
  background: rgba(255, 230, 190, 0.75);
}

.summary-vacancy-label {
  margin: 0;
  font-size: 13px;
  line-height: 1.25;
  font-weight: 400;
  color: var(--neutral-700);
}

.summary-vacancy-value {
  margin: 0;
  font-size: 32px;
  line-height: 1.25;
  font-weight: 700;
  color: #17acba;
}

.summary-vacancy--orange .summary-vacancy-value {
  color: #c87416;
}

.summary-session-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 4px;
}

.summary-session-count {
  font-size: 13px;
  line-height: 1.35;
  color: var(--neutral-700);
}

.summary-view-dates-btn {
  font-size: 13px;
  line-height: 1.35;
  color: var(--secondary-500);
  font-weight: 500;
  background: none;
  border: none;
  padding: 0;
  cursor: pointer;
}

.summary-skel {
  display: inline-block;
  border-radius: 6px;
  background: linear-gradient(90deg, #eef0f6 25%, #e4e6ef 50%, #eef0f6 75%);
  background-size: 200% 100%;
  animation: skel-shimmer 1.4s ease infinite;
  vertical-align: middle;
}

.summary-skel-vacancy-value {
  width: 36px;
  height: 28px;
  border-radius: 6px;
}

.summary-skel-status {
  width: 60px;
  height: 14px;
  margin-left: 2px;
  border-radius: 5px;
}

.summary-skel-fee {
  width: 54px;
  height: 14px;
  border-radius: 5px;
}

@keyframes skel-shimmer {
  0% {
    background-position: 200% 0;
  }
  100% {
    background-position: -200% 0;
  }
}

.summary-status-value {
  font-weight: 400;
}

.summary-status-value--default {
  color: var(--muted-soft);
}

.summary-status-value--success {
  color: var(--success-500);
}

.summary-fee-state--success {
  color: var(--success-500);
}

.ac-control {
  display: flex;
  align-items: center;
  gap: 1px;
  margin-right: 4px;
  cursor: pointer;
}

.ac-control img {
  margin-right: 0;
}

.ac-toggle-btn {
  display: flex;
  align-items: center;
  padding: 4px 2px;
  color: var(--muted-soft);
}

.ac-chevron {
  width: 10px;
  height: 7px;
  transition: transform 0.2s ease;
  flex: 0 0 auto;
}

.ac-chevron.is-open {
  transform: rotate(180deg);
}
</style>

<style>
.ac-dropdown {
  min-width: 110px;
  background: var(--neutral-0);
  border: 1px solid #e6e8f0;
  border-radius: 8px;
  box-shadow: 0 4px 16px rgba(16, 24, 67, 0.14);
  overflow: hidden;
}

.ac-option {
  display: block;
  width: 100%;
  padding: 10px 16px;
  text-align: left;
  font-size: 14px;
  line-height: 1.4;
  color: var(--neutral-700);
  font-family: inherit;
  border: 0;
  background: none;
  cursor: pointer;
}

.ac-option + .ac-option {
  border-top: 1px solid var(--neutral-100);
}

.ac-option.is-selected {
  color: var(--primary-700);
  font-weight: 600;
  background: #eef1ff;
}

.ac-option:active {
  background: var(--neutral-100);
}
</style>
