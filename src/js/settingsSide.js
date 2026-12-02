// Settings and Admin are the two sides of one tab: an admin switches between
// them at the top right of either page (components/SettingsSwitch.vue); for anyone else the tab
// is Settings alone. Each side keeps its own view, with its stack, scroll and addresses. The
// side last picked is where the tab opens, kept on each device for each account. With the admin's
// pages a tab of their own (管理獨立選項頁, adminTab), Settings is Settings alone for an admin too.
import { ref, watch } from 'vue';
import { currentUser } from './auth.js';
import { activeTab, setActiveTab } from './tab-session.js';
import { ADMIN_TAB } from './navigation.js';
import { adminTab } from './agentPreferences.js';

export const SETTINGS_TAB = 'view-settings';
const SIDES = [SETTINGS_TAB, ADMIN_TAB];
const storeKey = (id) => 'settingsSide:' + id;

// The side picked last by the account signed in here.
const picked = ref(SETTINGS_TAB);
watch(() => currentUser.value?.id || '', (id) => {
  let value = null;
  if (id) try { value = localStorage.getItem(storeKey(id)); } catch { /* storage is optional */ }
  picked.value = SIDES.includes(value) ? value : SETTINGS_TAB;
}, { immediate: true, flush: 'sync' });

// The side the tab shows, or opens on. A page opened from elsewhere (a notification) shows its
// side without becoming the one remembered.
export function settingsSide() {
  if (currentUser.value?.role !== 'admin' || adminTab.value) return SETTINGS_TAB;
  return SIDES.includes(activeTab.value) ? activeTab.value : picked.value;
}

export function pickSettingsSide(side) {
  const user = currentUser.value;
  if (!SIDES.includes(side) || user?.role !== 'admin') return;
  picked.value = side;
  try { localStorage.setItem(storeKey(user.id), side); } catch { /* storage is optional */ }
  setActiveTab(side);
}
