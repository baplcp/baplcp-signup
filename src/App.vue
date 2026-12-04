<script setup>
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import Layout from '~/components/Layout.vue'
import AccessibleDialog from '~/components/AccessibleDialog.vue'
import { keptAlivePageNames } from '~/composables/useSeasonsListCache'
import { useLiffStore } from '~/stores/liff'

const liffStore = useLiffStore()
const router = useRouter()
const isDevEnvironment = import.meta.env.DEV || import.meta.env.BASE_URL.includes('/dev/')

// LINE OAuth 登入後還原原本的頁面（外部瀏覽器 OAuth 回調用）
watch(
  () => liffStore.pendingRedirect,
  path => {
    if (!path) return
    liffStore.pendingRedirect = null
    router.replace(path)
  },
  { immediate: true }
)

const selectedGender = ref('')
const saving = ref(false)

const showGenderPrompt = computed(() => liffStore.initialized && liffStore.memberProfileInitialized && !liffStore.memberProfileError && !!liffStore.userId && liffStore.gender === null)

// 每次 prompt 出現時重置選擇
watch(showGenderPrompt, val => {
  if (val) selectedGender.value = ''
})

async function confirmGender() {
  if (!selectedGender.value || saving.value) return
  saving.value = true
  await liffStore.updateGender(selectedGender.value)
  saving.value = false
}
</script>

<template>
  <span v-if="isDevEnvironment" class="environment-badge" title="開發環境">DEV</span>

  <Layout>
    <RouterView v-slot="{ Component }">
      <KeepAlive :include="keptAlivePageNames">
        <component :is="Component" />
      </KeepAlive>
    </RouterView>
  </Layout>

  <AccessibleDialog
    :open="showGenderPrompt"
    title="請設定你的性別"
    overlay-class="gender-prompt-overlay shared-dialog-overlay"
    content-class="shared-dialog gender-prompt-dialog"
    :close-on-outside="false"
    :close-on-escape="false"
  >
    <h2 class="shared-dialog-title">請設定你的性別</h2>
    <p class="shared-dialog-copy">性別資訊僅用於統計男女比。送出後需等待管理員審核，核准後才能加入。</p>
    <div class="gender-options">
      <button
        v-for="opt in [
          { value: 'female', label: '女' },
          { value: 'male', label: '男' },
        ]"
        :key="opt.value"
        class="gender-option-btn"
        :class="{ 'is-selected': selectedGender === opt.value }"
        type="button"
        @click="selectedGender = opt.value"
      >
        {{ opt.label }}
      </button>
    </div>
    <button class="shared-dialog-button gender-confirm-btn" type="button" :disabled="!selectedGender || saving" @click="confirmGender">確認</button>
  </AccessibleDialog>
</template>

<style scoped>
.environment-badge {
  position: fixed;
  bottom: 8px;
  left: 8px;
  z-index: var(--layer-development);
  padding: 3px 6px;
  border: 1px solid rgba(199, 144, 81, 0.45);
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.92);
  color: #9a622e;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.08em;
  line-height: 1.2;
  pointer-events: none;
}

:global(.gender-prompt-overlay[data-accessible-dialog]) {
  z-index: var(--layer-profile-dialog);
}

:global([data-accessible-dialog] > .gender-prompt-dialog) {
  display: flex;
  flex-direction: column;
  align-items: center;
}

.gender-options {
  display: flex;
  justify-content: center;
  gap: 10px;
  margin-bottom: 20px;
}

.gender-option-btn {
  min-width: 72px;
  min-height: 44px;
  border-radius: 999px;
  border: 1.5px solid var(--neutral-300);
  background: var(--neutral-0);
  color: var(--neutral-700);
  font-size: 16px;
  font-weight: 500;
  transition:
    border-color 0.18s ease,
    background 0.18s ease,
    color 0.18s ease;
}

.gender-option-btn.is-selected {
  border-color: var(--primary-700);
  background: #eef1ff;
  color: var(--primary-700);
}

.gender-confirm-btn:disabled {
  background: var(--neutral-300);
  cursor: default;
}
</style>
