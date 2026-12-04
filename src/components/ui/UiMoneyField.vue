<script setup>
import UiInput from './UiInput.vue'

defineOptions({ inheritAttrs: false })

defineProps({
  modelValue: {
    type: [Number, String],
    default: '',
  },
  label: {
    type: String,
    required: true,
  },
  id: {
    type: String,
    required: true,
  },
  name: {
    type: String,
    required: true,
  },
  invalid: {
    type: Boolean,
    default: false,
  },
})

const emit = defineEmits(['update:modelValue', 'input'])
</script>

<template>
  <label class="fee-mini-field">
    <span class="mini-label">{{ label }}</span>
    <span class="money-input" :class="{ 'is-error': invalid }">
      <span>$</span>
      <UiInput
        v-bind="$attrs"
        :id="id"
        :model-value="modelValue"
        :name="name"
        :invalid="invalid || undefined"
        type="number"
        min="0"
        inputmode="numeric"
        borderless
        raw
        @update:model-value="emit('update:modelValue', $event)"
        @input="emit('input', $event)"
      />
    </span>
  </label>
</template>

<style scoped>
.fee-mini-field {
  display: grid;
  gap: 8px;
}

.mini-label {
  color: var(--muted);
  font-size: 13px;
  line-height: 1.2;
  font-weight: 400;
}

.money-input {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 41px;
  border: 1px solid var(--neutral-300);
  border-radius: 8px;
  background: #fff;
  padding: 10px;
  color: var(--text);
  font-size: 15px;
  line-height: 1.25;
  transition:
    border-color 0.2s ease,
    box-shadow 0.2s ease;
}

.money-input:focus-within {
  border-color: var(--control-focus-border);
  box-shadow: var(--control-focus-ring);
}

.money-input.is-error {
  border-color: var(--danger-500);
  box-shadow: var(--control-error-ring);
}
</style>
