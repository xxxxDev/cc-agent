<template>
  <!-- How many days the usage pages count. -->
  <div class="usage-range"><f7-segmented strong tag="div"><f7-button v-for="n in RANGES" :key="n" :active="modelValue === n" :class="'usage-range-' + n" @click="$emit('update:modelValue', n)">{{ daysText(n) }}</f7-button></f7-segmented></div>
</template>

<script setup>
import { RANGES, daysText } from '../js/usageText.js';
defineProps({ modelValue: { type: Number, required: true } });
defineEmits(['update:modelValue']);
</script>

<style scoped>
.usage-range { padding: 16px 16px 0; }
</style>
