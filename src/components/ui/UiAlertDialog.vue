<script setup>
import UiDialog from './UiDialog.vue'

defineProps({
  open: {
    type: Boolean,
    default: false,
  },
  title: {
    type: String,
    required: true,
  },
  copy: {
    type: String,
    required: true,
  },
  overlayClass: {
    type: [String, Array, Object],
    default: undefined,
  },
  confirmButtonRef: {
    type: Object,
    default: null,
  },
  confirmText: {
    type: String,
    default: '確認',
  },
})

const emit = defineEmits(['close', 'confirm'])
</script>

<template>
  <UiDialog :open="open" :title="title" :overlay-class="['success-dialog-overlay shared-dialog-overlay', overlayClass]" content-class="success-dialog shared-dialog" @close="emit('close')">
    <h2 class="success-dialog-title shared-dialog-title">{{ title }}</h2>
    <p class="success-dialog-copy shared-dialog-copy">{{ copy }}</p>
    <button :ref="confirmButtonRef" class="success-dialog-button shared-dialog-button" type="button" @click="emit('confirm')">{{ confirmText }}</button>
  </UiDialog>
</template>
