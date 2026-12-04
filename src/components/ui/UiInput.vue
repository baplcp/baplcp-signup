<script setup>
defineProps({
  invalid: {
    type: Boolean,
    default: undefined,
  },
  borderless: {
    type: Boolean,
    default: false,
  },
  raw: {
    type: Boolean,
    default: false,
  },
})

const model = defineModel({
  type: [String, Number],
  default: '',
})
</script>

<template>
  <input v-if="raw" class="ui-input" :class="{ 'is-borderless': borderless }" :aria-invalid="invalid" :value="model" @input="model = $event.target.value" />
  <input v-else v-model="model" class="ui-input" :class="{ 'is-borderless': borderless }" :aria-invalid="invalid" />
</template>

<style scoped>
.ui-input[aria-invalid='true'] {
  border-color: var(--danger-500);
  box-shadow: var(--control-error-ring);
}

.ui-input.is-borderless {
  min-height: 0;
  border: 0;
  border-radius: 0;
  padding: 0;
  box-shadow: none;
  font-size: 15px;
}
</style>
