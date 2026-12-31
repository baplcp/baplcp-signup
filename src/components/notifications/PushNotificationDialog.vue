<script setup>
import { computed, ref, watch } from 'vue'
import UiDialog from '~/components/ui/UiDialog.vue'
import { usePushNotifications } from '~/composables/usePushNotifications'

const props = defineProps({
  open: {
    type: Boolean,
    required: true,
  },
})

const emit = defineEmits(['close'])

const { status, busy, error, refresh, enable, disable } = usePushNotifications()

const COPY = {
  checking: '正在確認這台裝置的通知狀態…',
  off: '開啟後，當你或你帶的朋友從候補遞補成正取時，這台裝置會收到通知。',
  on: '當你或你帶的朋友從候補遞補成正取時，這台裝置會收到通知。',
  denied: '這台裝置已封鎖通知。請到手機或瀏覽器的設定裡允許 BAPLCP 的通知，再回來開啟。',
  unsupported: '這個瀏覽器不支援推播通知，請更新系統或改用其他瀏覽器。',
  unavailable: '通知功能尚未開放，請稍後再試。',
  'line-ios': 'LINE 裡收不到通知，請改用手機瀏覽器開啟報名系統。',
  'line-android': 'LINE 裡收不到通知，請改用手機瀏覽器開啟報名系統。',
  'ios-needs-install': 'iPhone 要先把報名系統加到主畫面，再從主畫面開啟才能收到通知。',
}

const copy = computed(() => COPY[status.value] ?? COPY.unsupported)
// 剛開啟成功的那一次只給「我知道了」，避免順手按到關閉通知；之後再打開才提供關閉通知。
const justEnabled = ref(false)
const canDisable = computed(() => status.value === 'on' && !justEnabled.value)
const hasPrimaryAction = computed(() => status.value === 'off' || canDisable.value)

async function handleEnable() {
  await enable()
  if (status.value === 'on') justEnabled.value = true
}

watch(
  () => props.open,
  open => {
    if (!open) return
    justEnabled.value = false
    refresh()
  }
)
</script>

<template>
  <UiDialog :open="open" title="推播通知" overlay-class="shared-dialog-overlay" content-class="shared-dialog push-dialog" @close="emit('close')">
    <span v-if="status === 'on'" class="push-dialog-check" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" width="28" height="28">
        <path d="M5 12.5L10 17.5L19 7.5" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
    </span>
    <h2 class="shared-dialog-title">{{ status === 'on' ? '通知已開啟' : '推播通知' }}</h2>
    <p class="shared-dialog-copy push-dialog-copy" aria-live="polite">{{ copy }}</p>
    <p v-if="error" class="push-dialog-error" role="alert">{{ error }}</p>
    <button v-if="status === 'off'" type="button" class="shared-dialog-button" :disabled="busy" @click="handleEnable">{{ busy ? '開啟中…' : '開啟通知' }}</button>
    <button v-if="canDisable" type="button" class="push-dialog-secondary" :disabled="busy" @click="disable">{{ busy ? '關閉中…' : '關閉這台裝置的通知' }}</button>
    <button type="button" class="push-dialog-close" :class="{ 'shared-dialog-button': !hasPrimaryAction }" @click="emit('close')">{{ justEnabled ? '我知道了' : '關閉' }}</button>
  </UiDialog>
</template>

<style scoped>
.push-dialog-check {
  display: grid;
  place-items: center;
  width: 56px;
  height: 56px;
  margin: 0 auto 16px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--success-500) 16%, transparent);
  color: var(--success-500);
}

.push-dialog-copy {
  margin-bottom: 16px;
}

.push-dialog-error {
  margin: 0 0 16px;
  color: var(--danger-500);
  font-size: 14px;
  line-height: 1.5;
}

.push-dialog-secondary,
.push-dialog-close:not(.shared-dialog-button) {
  width: 100%;
  min-height: 44px;
  border-radius: 10px;
  color: var(--neutral-700);
  font-size: 15px;
  font-weight: 500;
}

.push-dialog-secondary {
  border: 1px solid var(--neutral-300);
  background: var(--neutral-0);
}

.push-dialog-close:not(.shared-dialog-button) {
  margin-top: 8px;
  background: none;
}

button:disabled {
  opacity: 0.6;
}
</style>
