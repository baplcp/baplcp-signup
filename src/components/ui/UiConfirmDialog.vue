<script setup>
import UiDialog from './UiDialog.vue'

defineProps({
  open: {
    type: Boolean,
    required: true,
  },
  title: {
    type: String,
    required: true,
  },
  copy: {
    type: String,
    required: true,
  },
  cancelText: {
    type: String,
    default: '取消',
  },
  confirmText: {
    type: String,
    required: true,
  },
  tone: {
    type: String,
    default: 'danger',
    validator: value => ['danger', 'warning'].includes(value),
  },
  zIndex: {
    type: [Number, String],
    default: null,
  },
  confirmButtonRef: {
    type: Object,
    default: null,
  },
})

const emit = defineEmits(['cancel', 'confirm'])
</script>

<template>
  <UiDialog :open="open" :title="title" overlay-class="confirm-dialog-overlay shared-dialog-overlay" content-class="confirm-dialog shared-dialog" :z-index="zIndex" @close="emit('cancel')">
    <h2 class="confirm-dialog-title shared-dialog-title" :class="`is-${tone}`">{{ title }}</h2>
    <p class="confirm-dialog-copy shared-dialog-copy">{{ copy }}</p>
    <div class="confirm-dialog-actions">
      <button type="button" class="confirm-dialog-cancel" @click="emit('cancel')">{{ cancelText }}</button>
      <button :ref="confirmButtonRef" type="button" class="confirm-dialog-confirm" :class="`is-${tone}`" @click="emit('confirm')">{{ confirmText }}</button>
    </div>
  </UiDialog>
</template>

<style>
.confirm-dialog-overlay {
  position: fixed;
  inset: 0;
}

/* 活動管理頁的刪除對話框也使用此面板樣式。 */
.confirm-dialog {
  position: absolute;
  left: 16px;
  right: 16px;
  top: 50%;
  transform: translateY(-50%);
  max-width: 340px;
  margin: auto;
  padding: 28px 24px 24px;
  border-radius: 16px;
  background: var(--neutral-0);
}
</style>

<style scoped>
.confirm-dialog-title.is-danger {
  color: var(--danger-500);
}

.confirm-dialog-title.is-warning {
  color: #c87416;
}

.confirm-dialog-copy {
  margin: 10px 0 0;
  color: var(--neutral-700);
  font-size: 14px;
  line-height: 1.6;
}

.confirm-dialog-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  margin-top: 24px;
}

.confirm-dialog-cancel,
.confirm-dialog-confirm {
  min-height: 44px;
  border-radius: 10px;
  font-size: 15px;
}

.confirm-dialog-cancel {
  border: 1px solid var(--neutral-300);
  background: var(--neutral-0);
  color: var(--neutral-700);
  font-weight: 500;
}

.confirm-dialog-confirm {
  color: var(--neutral-0);
  font-weight: 600;
}

.confirm-dialog-confirm.is-danger {
  background: var(--danger-500);
}

.confirm-dialog-confirm.is-warning {
  background: #c87416;
}
</style>
