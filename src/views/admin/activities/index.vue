<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import AccessibleDialog from '~/components/AccessibleDialog.vue'
import PageFeedback from '~/components/PageFeedback.vue'
import { useSwipeRows } from '~/composables/useSwipeRows'
import { deleteActivity, listManagedActivities } from '~/services/activityService'
import { useLiffStore } from '~/stores/liff'

const router = useRouter()
const liffStore = useLiffStore()
const isOrganizer = computed(() => liffStore.role === 'organizer')

const activities = ref([])
const isLoading = ref(true)
const loadError = ref(false)

async function loadActivities() {
  isLoading.value = true
  loadError.value = false
  try {
    await liffStore.initialize()
    if (!isOrganizer.value) {
      router.replace('/')
      return
    }

    activities.value = await listManagedActivities()
  } catch {
    loadError.value = true
  } finally {
    isLoading.value = false
  }
}

onMounted(loadActivities)

const { getOffset, closeRow, closeRows, rowStyle, onTouchStart, onTouchMove, onTouchEnd } = useSwipeRows()

function handleRowClick(act, index) {
  if (getOffset(index) !== 0) {
    closeRow(index)
    return
  }
  router.replace({ name: 'admin-activity-edit', params: { id: act.id } })
}

const deleteTarget = ref(null)
const isDeleting = ref(false)
const deleteError = ref(false)

function openDeleteConfirm(act, index) {
  closeRow(index)
  deleteError.value = false
  deleteTarget.value = act
}

function cancelDelete() {
  deleteError.value = false
  deleteTarget.value = null
}

async function confirmDelete() {
  const target = deleteTarget.value
  if (!target) return

  isDeleting.value = true
  deleteError.value = false
  try {
    await deleteActivity(liffStore, target.id)
    activities.value = activities.value.filter(a => a.id !== target.id)
    closeRows()
    deleteTarget.value = null
  } catch {
    deleteError.value = true
  } finally {
    isDeleting.value = false
  }
}
</script>

<template>
  <main class="manage-page">
    <div class="page-header">
      <h1 class="page-title">管理球局</h1>
    </div>

    <PageFeedback v-if="isLoading" kind="loading" message="載入中…" />

    <PageFeedback v-else-if="loadError" kind="error" message="無法載入球局資料，請確認網路後再試一次。" @retry="loadActivities" />

    <template v-else>
      <PageFeedback v-if="activities.length === 0" kind="empty" message="尚無球局資料" />

      <div v-else class="activity-list">
        <div v-for="(act, index) in activities" :key="act.id" class="swipe-row-container">
          <button class="swipe-delete-btn" type="button" @click="openDeleteConfirm(act, index)">刪除</button>
          <div
            class="activity-row"
            :style="rowStyle(index)"
            @touchstart="onTouchStart(index, $event)"
            @touchmove="onTouchMove(index, $event)"
            @touchend="onTouchEnd(index)"
            @click="handleRowClick(act, index)"
          >
            <span class="activity-title">{{ act.title || '（未命名球局）' }}</span>
            <span class="activity-count">{{ act.sessionCount }} 場</span>
            <svg class="row-arrow" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M9 6L15 12L9 18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </div>
        </div>
      </div>
    </template>

    <div class="fab-container phone-container">
      <button class="fab-create-btn" type="button" @click="router.push({ name: 'admin-activity-create' })">
        <svg class="fab-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 5V19M5 12H19" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
        </svg>
        建立新球局
      </button>
    </div>

    <AccessibleDialog
      :open="deleteTarget !== null"
      title="確定刪除此球局？"
      overlay-class="confirm-overlay shared-dialog-overlay phone-container modal-frame"
      content-class="confirm-dialog shared-dialog"
      :close-on-outside="!isDeleting"
      :close-on-escape="!isDeleting"
      @close="cancelDelete"
    >
      <h2 class="shared-dialog-title">確定刪除此球局？</h2>
      <p class="shared-dialog-copy">「{{ deleteTarget?.title || '（未命名球局）' }}」將被永久刪除，無法復原。</p>
      <p v-if="deleteError" class="delete-error" role="alert">刪除失敗，請確認網路後再試一次。</p>
      <button class="confirm-delete-btn shared-dialog-button" type="button" :disabled="isDeleting" @click="confirmDelete">
        {{ isDeleting ? '刪除中...' : '確認刪除' }}
      </button>
      <button class="confirm-cancel-btn shared-dialog-button" type="button" :disabled="isDeleting" @click="cancelDelete">取消</button>
    </AccessibleDialog>
  </main>
</template>

<style scoped>
.manage-page {
  background: var(--surface);
  height: 100%;
  padding: 31px var(--page-inline-space) 96px;
}

.page-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 24px;
}

.page-title {
  margin: 0;
  font-size: 24px;
  line-height: 1.36;
  letter-spacing: 0.48px;
  font-weight: 700;
  color: var(--text);
}

.activity-list {
  display: grid;
  gap: 0;
  border: 1px solid rgba(16, 24, 64, 0.08);
  border-radius: 12px;
  overflow: hidden;
}

.swipe-row-container {
  position: relative;
  overflow: hidden;
}

.swipe-row-container:not(:last-child) .activity-row {
  border-bottom: 1px solid rgba(16, 24, 64, 0.06);
}

.swipe-delete-btn {
  position: absolute;
  right: 0;
  top: 0;
  bottom: 0;
  width: 72px;
  background: #d14343;
  color: #fff;
  font-size: 14px;
  font-weight: 600;
  z-index: 1;
}

.activity-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px;
  color: var(--text);
  background: var(--surface);
  position: relative;
  z-index: 2;
  cursor: pointer;
}

:global(.confirm-overlay[data-accessible-dialog]) {
  position: fixed;
  z-index: var(--layer-floating);
  margin: auto;
}

.confirm-delete-btn {
  background: #d14343;
  width: 100%;
}

.confirm-delete-btn:disabled {
  background: #d8dae5;
  cursor: default;
}

.delete-error {
  margin: 0 0 12px;
  color: #d14343;
  font-size: 13px;
  line-height: 1.5;
}

.confirm-cancel-btn {
  width: 100%;
  margin-top: 4px;
  background: #f5f6fa;
  color: #474d66;
}

.confirm-cancel-btn:disabled {
  cursor: default;
  opacity: 0.65;
}

.activity-title {
  flex: 1;
  min-width: 0;
  font-size: 16px;
  line-height: 1.4;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.activity-count {
  font-size: 14px;
  line-height: 1.4;
  color: var(--muted-soft);
  white-space: nowrap;
  flex: 0 0 auto;
}

.row-arrow {
  width: 20px;
  height: 20px;
  color: var(--muted-soft);
  flex: 0 0 auto;
}

.fab-container {
  position: fixed;
  bottom: 0;
  left: 50%;
  transform: translateX(-50%);
  padding: 12px 16px 28px;
  background: var(--surface);
  border-top: 1px solid rgba(16, 24, 64, 0.08);
  z-index: 100;
}

.fab-create-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  padding: 14px 20px;
  background: var(--primary-700);
  color: #fff;
  font-size: 16px;
  font-weight: 600;
  border-radius: 12px;
  cursor: pointer;
}

.fab-icon {
  width: 20px;
  height: 20px;
  flex: 0 0 auto;
}

@media (min-width: 768px) {
  .fab-container {
    bottom: 24px;
    border-radius: 0 0 24px 24px;
  }
}
</style>
