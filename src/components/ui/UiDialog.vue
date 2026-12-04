<script setup>
import { onBeforeUnmount, ref, useId, watch } from 'vue'
import { activateDialog, captureDialogFocus } from './modalDialog.js'

defineOptions({ inheritAttrs: false })

const props = defineProps({
  open: {
    type: Boolean,
    required: true,
  },
  title: {
    type: String,
    required: true,
  },
  overlayClass: {
    type: [String, Array, Object],
    required: true,
  },
  contentClass: {
    type: [String, Array, Object],
    required: true,
  },
  zIndex: {
    type: [Number, String],
    default: null,
  },
  closeOnOutside: {
    type: Boolean,
    default: true,
  },
  closeOnEscape: {
    type: Boolean,
    default: true,
  },
  unmountOnHide: {
    type: Boolean,
    default: false,
  },
})

const emit = defineEmits(['close'])
const id = useId()
const overlay = ref(null)
const content = ref(null)
const keepMounted = ref(props.open)
let returnFocus = []
let deactivate

watch(
  () => props.open,
  isOpen => {
    if (isOpen) {
      returnFocus = captureDialogFocus()
      keepMounted.value = true
    }
  },
  { immediate: true, flush: 'sync' }
)

watch(
  [() => props.open, overlay, content, () => props.zIndex],
  ([isOpen, overlayElement, contentElement], [wasOpen, oldOverlay, oldContent]) => {
    if (isOpen && overlayElement && contentElement) {
      deactivate = activateDialog({
        overlay: overlayElement,
        content: contentElement,
        returnFocus,
        dismiss(reason) {
          if (props.open && (reason === 'escape' ? props.closeOnEscape : props.closeOnOutside)) emit('close')
        },
      })
    } else if (wasOpen && oldOverlay && oldContent) {
      deactivate?.()
      deactivate = undefined
      returnFocus = []
    }
  },
  { flush: 'post' }
)

onBeforeUnmount(() => deactivate?.())
</script>

<template>
  <Teleport to="body">
    <Transition name="accessible-dialog" persisted @after-leave="keepMounted = false">
      <div
        v-if="open || !unmountOnHide || keepMounted"
        v-show="open"
        ref="overlay"
        :class="[overlayClass, { 'is-open': open }]"
        :style="zIndex == null ? undefined : { zIndex }"
        :data-state="open ? 'open' : 'closed'"
        :inert="!open"
        data-accessible-dialog
      >
        <section v-bind="$attrs" :id="id" ref="content" :class="contentClass" role="dialog" aria-modal="true" :aria-labelledby="`${id}-title`" :data-state="open ? 'open' : 'closed'" tabindex="-1">
          <h2 :id="`${id}-title`" class="accessible-dialog-title">{{ title }}</h2>
          <slot />
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.accessible-dialog-title {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
</style>
