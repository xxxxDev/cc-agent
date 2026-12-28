<template>
  <!-- How much each account uses CC Agent (server/usageStats.js): for an admin on the Admin side,
       and on Settings for whom a role lets see it, who gets the other members' totals alone. An
       admin's rows open that account's own page (AccountUsagePage.vue), and an admin says here
       whether times in use are recorded; without them a row shows its agents' time at work. -->
  <f7-page name="usage-stats" class="page-large-static" ptr :ptr-mousewheel="true" @ptr:refresh="refresh" @page:afterin="load">
    <f7-navbar :title="ct('使用統計')" :back-link="t('back')"></f7-navbar>
    <div class="page-col-medium">
      <UsageRange v-model="range" @update:model-value="load" />
      <f7-block v-if="error" role="alert">{{ error }}</f7-block>
      <template v-else-if="data">
        <f7-list inset class="cc-settings-list usage-accounts">
          <f7-list-item v-for="(r, i) in data.rows" :key="r.id || i" :link="r.id ? '#' : false" :title="r.name || ct('沒有設定名稱的成員')" :after="timeText(amount(r))" @click="r.id && open(r)">
            <template #footer><span class="usage-bar"><i :style="{ width: amount(r) / most * 100 + '%' }"></i></span>{{ data.recorded ? usedText(r.days) + ' · ' : '' }}{{ messagesText(r.messages) }}{{ data.recorded ? ' · ' + (r.last ? ct('最後使用：') + dayText(r.last) : ct('沒有使用時間')) : '' }}</template>
          </f7-list-item>
          <f7-list-item v-if="!data.rows.length" :title="ct('沒有其他成員')" />
        </f7-list>
        <f7-block-footer v-if="!data.recorded" class="usage-not-recorded">{{ ct('沒有記錄帳號的使用時段。這裡的時間是 Agent 的處理時間，和訊息數一樣從對話算出來，不含群組聊天。') }}</f7-block-footer>
        <f7-block-footer v-else>{{ ct('使用時間只算頁面在畫面上，而且 15 分鐘內有操作的時間，保留 31 天。訊息只算數量，不含群組聊天。') }} {{ sinceText(data.since, data.range) }}</f7-block-footer>
        <f7-block-footer v-if="data.daily" class="usage-daily">{{ ct('數字算到昨天為止，每天更新一次。') }}</f7-block-footer>
        <template v-if="currentUser?.role === 'admin'">
          <f7-list inset class="cc-settings-list">
            <f7-list-item class="usage-record" :title="ct('記錄使用時段')" :footer="ct('預設關閉。開啟後會記下每個帳號什麼時候在使用 CC Agent，保留 31 天。成員的設定頁會寫明。關閉時，已記下的會立刻刪除。')"><template #media><f7-icon f7="clock"/></template><template #after><label class="toggle"><input type="checkbox" :aria-label="ct('記錄使用時段')" :checked="data.recorded" @change="setRecorded($event)"/><span class="toggle-icon"></span></label></template></f7-list-item>
          </f7-list>
        </template>
      </template>
      <f7-block v-else class="text-align-center"><f7-preloader /></f7-block>
    </div>
  </f7-page>
</template>

<script setup>
import { computed, ref } from 'vue';
import { f7 } from 'framework7-vue';
import { api, currentUser } from '../js/auth.js';
import { saveAgentPreferences } from '../js/agentPreferences.js';
import { t } from '../js/i18n.js';
import { ct } from '../js/agent-i18n.js';
import { RANGES, timeText, usedText, messagesText, dayText, sinceText } from '../js/usageText.js';
import UsageRange from '../components/UsageRange.vue';

const range = ref(RANGES[0]), data = ref(null), error = ref('');
const amount = (r) => (data.value.recorded ? r.minutes : r.work);
const most = computed(() => Math.max(1, ...(data.value?.rows || []).map(amount)));
async function load() {
  const asked = range.value;
  try { const got = await api(`/usage-stats?days=${asked}`); if (asked === range.value) { data.value = got; error.value = ''; } }
  catch (err) { if (asked === range.value) { data.value = null; error.value = ct(err.message); } }
}
// Off deletes what was recorded: said first, and the switch goes back if the answer is no. The
// page is read again either way, so the switch shows what the server has.
function setRecorded(event) {
  const input = event.target, on = input.checked;
  const go = async () => {
    try { await saveAgentPreferences({ activity: on }); } catch (e) { input.checked = !on; f7.dialog.alert(ct(e.message) || t('settingsFailed')); }
    load();
  };
  if (on) go();
  else f7.dialog.confirm(ct('所有帳號已記下的使用時段會立刻刪除，不能復原。'), ct('停止記錄使用時段？'), go, () => { input.checked = true; });
}
async function refresh(done) { await load(); done(); }
const open = (r) => f7.views.get('#view-admin').router.navigate(`/account-usage/?id=${encodeURIComponent(r.id)}`);
</script>

<style scoped>
.usage-accounts :deep(.item-title) { flex: 1 1 auto; min-width: 0; }
.usage-accounts :deep(.item-after) { flex: 0 0 104px; white-space: nowrap; justify-content: flex-end; }
.usage-bar { display: block; height: 6px; margin: 6px 0; border-radius: 3px; background: color-mix(in srgb, currentColor 16%, transparent); overflow: hidden; }
.usage-bar i { display: block; height: 100%; border-radius: 3px; background: #34c759; }
</style>
