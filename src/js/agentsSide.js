// Group chats open from the button beside the Agents search, inside the Agents tab, unless an admin
// gave them a tab of their own (Appearance on the Admin page). They keep their own view either
// way, with its stack and addresses: the Agents tab stands for the one of the two it shows or
// was left on, as the Settings tab does for its two sides (settingsSide.js).
import { computed, ref, watch } from 'vue';
import { currentUser } from './auth.js';
import { activeTab } from './tab-session.js';
import { groupsTab } from './agentPreferences.js';

export const AGENTS_TAB = 'view-chat';
export const GROUPS_TAB = 'view-groups';
const SIDES = [AGENTS_TAB, GROUPS_TAB];
const left = ref(AGENTS_TAB);
watch(activeTab, (tab) => { if (SIDES.includes(tab)) left.value = tab; }, { immediate: true, flush: 'sync' });

export const groupsInAgents = computed(() => currentUser.value?.role === 'admin' && !groupsTab.value);
export const agentsSide = () => (groupsInAgents.value ? left.value : AGENTS_TAB);
