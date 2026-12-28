<template>
  <!-- What one custom role allows (server/services/roles.js). A switch or a tick is saved as it
       is changed, as on the Admin page; the scope limit, typed line by line, by its own button. -->
  <f7-page name="role-edit" @page:afterin="load">
    <f7-navbar>
      <f7-nav-left :back-link="true"></f7-nav-left>
      <f7-nav-title sliding>{{ role?.name || ct('角色') }}</f7-nav-title>
    </f7-navbar>

    <div v-if="role" class="page-col-medium">
      <f7-list inset class="cc-settings-list role-name" style="margin-top: 24px;">
        <f7-list-item link no-chevron :title="ct('角色名稱')" :after="role.name" @click.prevent="rename"><template #media><f7-icon f7="textformat" /></template></f7-list-item>
        <f7-list-item :title="ct('使用這個角色的帳號')" :after="accountsLabel(role.accounts)"><template #media><f7-icon f7="person_2" /></template></f7-list-item>
      </f7-list>

      <f7-block-title>Agent</f7-block-title>
      <f7-list inset class="cc-settings-list role-switches">
        <f7-list-item v-for="s in switches" :key="s.key" :class="`role-${s.key}`" :title="ct(s.title)" :footer="ct(s.note)">
          <template #media><f7-icon :f7="s.icon" /></template>
          <template #after><label class="toggle"><input type="checkbox" :aria-label="ct(s.title)" :checked="role.permissions[s.key]" :disabled="saving" @change="setSwitch(s.key, $event)" /><span class="toggle-icon"></span></label></template>
        </f7-list-item>
      </f7-list>

      <f7-block-title>{{ ct('可以選的模型') }}</f7-block-title>
      <f7-list inset class="cc-settings-list role-models">
        <f7-list-item :title="ct('和 user 一樣')"><template #after><label class="toggle"><input type="checkbox" :aria-label="ct('和 user 一樣')" :checked="!role.permissions.models" :disabled="saving" @change="setAllModels($event)" /><span class="toggle-icon"></span></label></template></f7-list-item>
        <template v-if="role.permissions.models">
          <f7-list-item v-for="id in modelChoices" :key="id" checkbox :title="modelLabel(id)" :checked="role.permissions.models.includes(id)" :disabled="saving" @change="setModel(id, $event)" />
        </template>
      </f7-list>
      <f7-block-footer>{{ ct('自己新增的 Agent 能選的模型。Agent 已經在用的模型會保留，直到換掉為止。') }}</f7-block-footer>

      <f7-block-title>{{ ct('存取範圍上限') }}</f7-block-title>
      <AgentProfileFields v-model="limit" :admin="true" :show-access="true" :access-only="true" :cap="true" class="role-scope" />
      <f7-block-footer class="role-scope-note">{{ ct('自己新增的 Agent 最多能開放到這裡；都不填就是只有 Agent 自己的工作區。資料夾只能整個選用，不能只選裡面的一個；可以寫入的資料夾裡也不能再列另一個。*.example.com 包含它的所有子網域。勾選的 MCP 以這台電腦擁有者的身分執行。') }}</f7-block-footer>
      <f7-block><f7-button fill round large class="role-scope-save" :disabled="saving || !limitDirty" @click="saveLimit">{{ ct('保存範圍上限') }}</f7-button></f7-block>

      <f7-list inset class="cc-settings-list">
        <f7-list-item link no-chevron :title="ct('刪除角色')" class="danger-row role-delete" @click.prevent="remove"><template #media><f7-icon f7="trash" style="color: #ff3b30;" /></template></f7-list-item>
      </f7-list>
    </div>
    <f7-block v-else class="muted" style="margin-top: 60px; text-align: center;">{{ loading ? '' : ct('這個角色已經不在了。') }}</f7-block>
  </f7-page>
</template>

<script setup>
import { computed, ref } from 'vue';
import { f7 } from 'framework7-vue';
import { api } from '../js/api.js';
import { ct, accountsLabel, waitingAgents } from '../js/agent-i18n.js';
import { t } from '../js/i18n.js';
import { modelLabel, claudeModels } from '../js/agent-models.js';
import { roles, roleModels, loadRoles, roleProblem } from '../js/roles-store.js';
import AgentProfileFields from '../components/AgentProfileFields.vue';

const props = defineProps({ f7route: { type: Object, default: () => ({}) } });
const id = props.f7route?.query?.id || '';
const role = computed(() => roles.value.find((r) => r.id === id));
const loading = ref(true), saving = ref(false);
const switches = [
  { key: 'agents', icon: 'bubble_left', title: '使用 Agent', note: '關閉後，這個角色的帳號只看得到設定頁；他們執行中的 Agent 會停止，排程也不會執行。' },
  { key: 'create', icon: 'plus_bubble', title: '自己新增 Agent', note: '可以新增、修改、刪除自己建立的 Agent，每人最多 20 個。管理員建立的仍然由管理員調整。' },
  { key: 'schedules', icon: 'calendar_badge_plus', title: '排程直接生效', note: 'Agent 提出的排程只要沒有超出它自己的範圍，不用等管理員核准。RSS 和內建檢查仍然要核准。' },
  { key: 'claudeUsage', icon: 'chart_bar', title: '查看 Claude 用量', note: '看得到這台電腦 Claude 訂閱的用量。' },
  { key: 'usageStats', icon: 'clock', title: '查看使用統計', note: '看得到其他成員自己取的名稱，和到昨天為止的訊息數、時間、天數和最後使用日期。看不到管理員、Agent 名稱、時段和對話內容。' },
];

// The scope limit as typed, and as it is saved.
const limit = ref({ access: {} });
const scopeOf = (access) => ({ allow: access.allow || [], readOnly: access.readOnly || [], domains: access.domains || [], mcp: access.mcp || [] });
const limitDirty = computed(() => Boolean(role.value) && JSON.stringify(scopeOf(limit.value.access)) !== JSON.stringify(scopeOf(role.value.permissions.scope)));
const takeLimit = () => { if (role.value) limit.value = { access: structuredClone(scopeOf(JSON.parse(JSON.stringify(role.value.permissions.scope)))) }; };
async function load() {
  try { await loadRoles(); takeLimit(); } catch (err) { f7.dialog.alert(roleProblem(err)); } finally { loading.value = false; }
}
load();

// Saves and shows what is saved. Refused, the page goes back to what the server has.
async function save(body) {
  saving.value = true;
  try {
    const data = await api(`/auth/roles/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(body) });
    roles.value = roles.value.map((r) => (r.id === id ? data.role : r));
    if (data.scopeWaits) f7.dialog.alert(waitingAgents(data.scopeWaits), t('settingsSaved'));
    else f7.toast.create({ text: t('settingsSaved'), closeTimeout: 1800 }).open();
    return true;
  } catch (err) {
    const left = (err.data?.agentsNotStopped || []).map((c) => c.title || c.id);
    f7.dialog.alert([roleProblem(err), ...left].join('\n'));
    await loadRoles().catch(() => {});
    return false;
  } finally { saving.value = false; }
}
const allow = (permissions) => save({ permissions });

function setSwitch(key, event) {
  const box = event.target, on = box.checked;
  const go = async () => { if (!(await allow({ [key]: on })) && role.value) box.checked = role.value.permissions[key]; };
  if (key !== 'agents' || on) return go();
  f7.dialog.confirm(ct('用這個角色的帳號會立刻看不到 Agent，他們執行中的 Agent 會停止。'), ct('關閉使用 Agent？'), go, () => { box.checked = true; });
}
// The ones offered now, and any already chosen that left the menu.
const modelChoices = computed(() => [...new Set([...roleModels.value, ...(role.value?.permissions.models || [])])]);
async function setAllModels(event) {
  const box = event.target;
  if (!(await allow({ models: box.checked ? null : [...claudeModels.value.member] })) && role.value) box.checked = !role.value.permissions.models;
}
async function setModel(model, event) {
  const box = event.target, chosen = role.value.permissions.models, next = box.checked ? [...chosen, model] : chosen.filter((m) => m !== model);
  if (!next.length) { box.checked = true; return f7.dialog.alert(ct('至少要選一個模型。')); }
  if (!(await allow({ models: next })) && role.value) box.checked = (role.value.permissions.models || []).includes(model);
}
async function saveLimit() { if (await allow({ scope: scopeOf(limit.value.access) })) takeLimit(); }

function rename() {
  f7.dialog.prompt(ct('角色名稱，最多 30 個字'), ct('重新命名'), (value) => {
    const name = String(value || '').trim();
    if (name && name !== role.value?.name) save({ name });
  }, undefined, role.value.name);
}
function remove() {
  // An account that still has it is not left without one: the server refuses too.
  if (role.value.accounts) return f7.dialog.alert(ct('還有帳號是這個角色，請先把他們改成其他角色再刪除。'));
  f7.dialog.confirm(ct('刪除這個角色？'), role.value.name, async () => {
    try {
      await api(`/auth/roles/${encodeURIComponent(id)}`, { method: 'DELETE' });
      f7.views.get('#view-admin').router.back();
      await loadRoles();
    } catch (err) { f7.dialog.alert(roleProblem(err)); await loadRoles().catch(() => {}); }
  });
}
</script>

<style scoped>
/* The fields end in a list with less room below it than a settings list has. */
.role-scope-note { margin-top: 8px; }
</style>
