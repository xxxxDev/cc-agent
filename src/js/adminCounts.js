// What waits for an admin: scope reports and diagnostics not handled yet. Counted on their rows
// of the Admin page and together on the switch that leads there.
import { computed, ref } from 'vue';
import { api } from './api.js';
import { currentUser } from './auth.js';

export const openReports = ref(0);
export const openDiagnostics = ref(0);
export const adminWaiting = computed(() => openReports.value + openDiagnostics.value);

const open = (list) => (list || []).filter((r) => r.status === 'open').length;
export async function loadAdminCounts() {
  if (currentUser.value?.role !== 'admin') return;
  try { openReports.value = open((await api('/access-reports')).reports); } catch { /* keeps the last */ }
  try { openDiagnostics.value = open((await api('/diagnostic-reports')).reports); } catch { /* keeps the last */ }
}
