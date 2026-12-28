<template><span class="admin-tag">{{ ct('管理員') }}</span></template>

<script setup>
// Beside the name of an admin who wrote into a member's agent: a mark of its own, which no
// display name can write.
import { ct } from '../js/agent-i18n.js';
</script>

<style scoped>
.admin-tag { display: inline-block; margin-left: 6px; padding: 0 6px; border-radius: 6px; font-size: 11px; line-height: 16px; font-weight: 600; background: color-mix(in srgb, currentColor 20%, transparent); }
</style>
