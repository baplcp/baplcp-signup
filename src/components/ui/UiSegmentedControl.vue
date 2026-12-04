<script setup>
defineProps({
  items: {
    type: Array,
    required: true,
  },
  modelValue: {
    type: [String, Number],
    required: true,
  },
  variant: {
    type: String,
    default: 'underline',
    validator: value => ['underline', 'filled'].includes(value),
  },
})

const emit = defineEmits(['update:modelValue'])
</script>

<template>
  <component :is="variant === 'underline' ? 'nav' : 'div'" class="segment-tabs" :class="`is-${variant}`" :role="variant === 'filled' ? 'group' : undefined">
    <button
      v-for="item in items"
      :key="item.value"
      class="segment-tab"
      :class="{ 'is-active': modelValue === item.value }"
      type="button"
      :aria-pressed="modelValue === item.value"
      :disabled="item.disabled"
      @click="emit('update:modelValue', item.value)"
    >
      {{ item.label }}
    </button>
  </component>
</template>

<style scoped>
.segment-tab {
  font-weight: 400;
  white-space: nowrap;
}

.segment-tabs.is-underline {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  align-items: end;
  margin: 20px 0 0;
  border-bottom: 1px solid rgba(237, 239, 245, 0.9);
}

.is-underline .segment-tab {
  position: relative;
  min-height: 40px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0 2px 11px;
  color: var(--muted-soft);
  font-size: 14px;
  line-height: 1.4;
}

.is-underline .segment-tab.is-active {
  color: var(--text);
  font-weight: 600;
}

.is-underline .segment-tab.is-active::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: -1px;
  height: 2px;
  border-radius: 999px;
  background: var(--primary-700);
}

.segment-tabs.is-filled {
  display: flex;
  background: rgba(16, 24, 64, 0.06);
  border-radius: 10px;
  padding: 3px;
  margin-bottom: 16px;
  gap: 2px;
}

.is-filled .segment-tab {
  flex: 1;
  padding: 7px 4px;
  border-radius: 8px;
  font-size: 13px;
  color: var(--muted-soft, #8f95b2);
  background: transparent;
  border: none;
  cursor: pointer;
  transition:
    background 0.18s,
    color 0.18s;
}

.is-filled .segment-tab.is-active {
  background: #fff;
  color: var(--text);
  font-weight: 500;
  box-shadow: 0 1px 3px rgba(16, 24, 64, 0.1);
}
</style>
