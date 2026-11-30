<template>
  <!-- Settings and Admin, at the top right of both, an admin's; as the
       terminal and files of a machine switch (pages/TerminalHostPage.vue). -->
  <div class="settings-switch segmented segmented-strong">
    <a class="button settings-side" :class="{ 'button-active': side === SETTINGS_TAB }" href="#" :aria-pressed="String(side === SETTINGS_TAB)" @click.prevent="pickSettingsSide(SETTINGS_TAB)">{{ t('tabSettings') }}</a>
    <a class="button admin-side" :class="{ 'button-active': side === ADMIN_TAB }" href="#" :aria-pressed="String(side === ADMIN_TAB)" @click.prevent="pickSettingsSide(ADMIN_TAB)">{{ t('tabAdmin') }}<span v-if="side !== ADMIN_TAB && adminWaiting" class="badge color-orange settings-switch-count">{{ adminWaiting > 99 ? '99+' : adminWaiting }}</span></a>
    <span class="segmented-highlight"></span>
  </div>
</template>

<script setup>
import { t } from '../js/i18n.js';
import { ADMIN_TAB } from '../js/navigation.js';
import { SETTINGS_TAB, pickSettingsSide } from '../js/settingsSide.js';
import { adminWaiting } from '../js/adminCounts.js';

// Which of the two pages it stands on: each has its own, as they are two views.
defineProps({ side: { type: String, required: true } });
</script>

<style>
.settings-switch { width: 168px; flex: 0 0 auto; }
.navbar .right .settings-switch .button { flex: 1 1 0; width: 0; min-width: 0; margin: 0 !important; padding: 0; gap: 5px; font-size: 14px; overflow: visible; }
.settings-switch .settings-switch-count { min-width: 18px; padding: 0 5px; font-size: 11px; }
</style>
