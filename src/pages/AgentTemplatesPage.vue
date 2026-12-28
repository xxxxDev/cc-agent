<template>
  <!-- Agent templates, for admins (server/agentStore.js saveTemplate): what an agent made from
       one starts with, and who may make it. Pushed within the #view-admin stack. -->
  <f7-page name="agent-templates" class="page-large-static" @page:afterin="load">
    <f7-navbar large>
      <f7-nav-left :back-link="true"></f7-nav-left>
      <f7-nav-title sliding>{{ ct('Agent 範本') }}</f7-nav-title>
      <f7-nav-right><f7-link icon-only icon-f7="plus" class="template-add" :aria-label="ct('新增範本')" @click="edit(null)" /></f7-nav-right>
      <f7-nav-title-large>{{ ct('Agent 範本') }}</f7-nav-title-large>
    </f7-navbar>

    <f7-block-footer>{{ ct('範本是建立 Agent 的起點：建立時把內容抄過去。之後修改或刪除範本，已經建立的 Agent 都不會變，要改就到那個 Agent 調整。') }}</f7-block-footer>

    <f7-block v-if="loading && !templates.length" class="state-block"><f7-preloader /></f7-block>
    <f7-list v-else inset class="cc-settings-list template-list">
      <f7-list-item v-for="t in templates" :key="t.id" link class="template-row" :title="t.title" :footer="whoLabel(t)" :after="madeLabel(t.agents)" @click.prevent="edit(t)"><template #media><f7-icon f7="square_on_square" /></template></f7-list-item>
      <f7-list-item v-if="!templates.length" :title="ct('還沒有範本')" />
    </f7-list>

    <!-- At the app root, like the other overlays: Framework7 moves an open popup out of the
         page. On a phone a pushed card (sheetSwipe.js); its ✕, a backdrop tap and a pull down
         ask first about unsaved changes. -->
    <Teleport to=".framework7-root">
      <f7-popup ref="editPopup" :opened="editing !== null" class="template-edit" :class="{ 'sheet-swipe': sheetSwipe }" :close-by-backdrop-click="false" :swipe-to-close="sheetSwipe" :push="sheetSwipe" @popup:closed="editing = null">
        <div v-if="sheetSwipe" class="sheet-grabber" aria-hidden="true"></div>
        <f7-page v-if="editing">
          <f7-navbar>
            <f7-nav-left><f7-link icon-only icon-f7="xmark" class="template-close" :aria-label="ct('關閉')" @click="closeEdit()" /></f7-nav-left>
            <f7-nav-title>{{ editing.id ? ct('編輯範本') : ct('新增範本') }}</f7-nav-title>
            <f7-nav-right><f7-link icon-only icon-f7="floppy_disk" class="template-save" :class="{ disabled: saving || !editing.title.trim() }" :aria-label="ct('保存範本')" @click="!saving && editing.title.trim() && save()" /></f7-nav-right>
          </f7-navbar>
          <f7-block-footer v-if="editing.agents" class="template-made">{{ madeLabel(editing.agents) }}{{ ct('。這裡的修改不會影響它們。') }}</f7-block-footer>
          <AgentProfileFields v-model="editing" :collapsed="false" :admin="true" :show-access="true" :allow-full="true" />

          <f7-list inset strong-ios class="template-files">
            <f7-list-input :label="ct('參考檔案')" type="textarea" :value="filesText" :placeholder="ct('每行一個完整路徑，例如 ~/Documents/guide.md')" :resizable="true" rows="2" autocapitalize="off" autocorrect="off" spellcheck="false" @input="filesText = $event.target.value" />
          </f7-list>
          <f7-block-footer>{{ ct('最多 10 個，每個不超過 1 MB。保存時複製一份，建立的 Agent 只能讀；來源檔案之後改了，要再保存一次範本。') }}</f7-block-footer>

          <f7-block-title>{{ ct('誰可以用這個範本建立 Agent') }}</f7-block-title>
          <!-- Full access and programs outside the sandbox stay an admin's own to hand out. -->
          <f7-block-footer v-if="adminOnly" class="template-admin-only">{{ ct('只有管理員：這個範本有完整權限或沙盒外程式，不能自動建立，也不能開放給角色。') }}</f7-block-footer>
          <template v-else>
            <f7-list inset class="cc-settings-list template-who">
              <f7-list-item :title="ct('新帳號自動建立')" :footer="ct('之後每新增一個帳號，就依這個範本建立一個。')"><template #after><label class="toggle"><input type="checkbox" :aria-label="ct('新帳號自動建立')" :checked="editing.autoProvision" @change="editing = { ...editing, autoProvision: $event.target.checked }" /><span class="toggle-icon"></span></label></template></f7-list-item>
              <f7-list-item v-for="r in roleChoices" :key="r.id" checkbox class="template-role" :data-role="r.id" :title="r.name" :checked="editing.roles.includes(r.id)" @change="setRole(r.id, $event.target.checked)" />
            </f7-list>
            <f7-block-footer>{{ ct('管理員都可以。勾選的角色，每個帳號可以自己建立一個，不需要「自己新增 Agent」，也不算在那 20 個裡；範圍和模型照範本，不受角色的上限限制。建立後由管理員調整和刪除；取消勾選或帳號換了角色，已經建立的會留著。範本裡的資料夾是共用的，每個人的 Agent 讀寫的都是同一個。') }}</f7-block-footer>
          </template>

          <f7-list v-if="editing.id" inset class="cc-settings-list">
            <f7-list-item link no-chevron :title="ct('刪除範本')" class="danger-row template-delete" @click.prevent="remove"><template #media><f7-icon f7="trash" style="color: #ff3b30;" /></template></f7-list-item>
          </f7-list>
        </f7-page>
      </f7-popup>
    </Teleport>
  </f7-page>
</template>

<script setup>
import { computed, ref } from 'vue';
import { f7 } from 'framework7-vue';
import { api } from '../js/api.js';
import { ct, listJoin, madeLabel, reasonText } from '../js/agent-i18n.js';
import { newestClaude } from '../js/agent-models.js';
import { scopedAgents } from '../js/agentPreferences.js';
import { roles, loadRoles, roleProblem } from '../js/roles-store.js';
import { sheetSwipe, guardSheet, closeAsking } from '../js/sheetSwipe.js';
import AgentProfileFields from '../components/AgentProfileFields.vue';

const templates = ref([]);
const loading = ref(false);
const saving = ref(false);
const editing = ref(null);
const filesText = ref('');
const roleChoices = computed(() => [{ id: 'user', name: 'user' }, ...roles.value]);
const adminOnly = computed(() => Boolean(editing.value?.access?.full || editing.value?.access?.unsandboxed?.length));
// A server's reason, and on a line of its own the file it is about.
const say = (err) => f7.dialog.alert(reasonText(err.message));

async function load() {
  loading.value = true;
  try { templates.value = (await api('/agent-templates')).templates || []; } catch (err) { say(err); } finally { loading.value = false; }
  try { await loadRoles(); } catch (err) { f7.dialog.alert(roleProblem(err)); }
}
function whoLabel(t) {
  const names = roleChoices.value.filter((r) => t.roles.includes(r.id)).map((r) => r.name);
  return [names.length ? listJoin(names) : ct('只有管理員'), ...(t.autoProvision ? [ct('新帳號自動建立')] : [])].join(' · ');
}

// As it stood when the sheet opened: a change asks before it closes unsaved.
let opened = '';
const typed = () => JSON.stringify([editing.value, filesText.value]);
function edit(t) {
  editing.value = t ? JSON.parse(JSON.stringify(t)) : { title: '', description: '', memory: '', model: newestClaude('sonnet'), effort: 'high', access: { allow: [], exclude: [], domains: [], ...(scopedAgents.value === false ? { full: true } : {}) }, files: [], autoProvision: false, roles: [] };
  filesText.value = editing.value.files.join('\n');
  opened = typed();
}
const dirty = () => editing.value !== null && typed() !== opened;
const editPopup = ref(null);
const closeEdit = closeAsking(dirty, () => { editing.value = null; });
guardSheet(editPopup, { dirty, request: closeEdit });
function setRole(id, on) {
  editing.value = { ...editing.value, roles: [...editing.value.roles.filter((r) => r !== id), ...(on ? [id] : [])] };
}

async function save() {
  saving.value = true;
  try {
    const { id, agents, ...body } = editing.value;
    await api(`/agent-templates/${id || 'new'}`, { method: 'PUT', body: JSON.stringify({ ...body, files: filesText.value.split('\n').map((x) => x.trim()).filter(Boolean), ...(adminOnly.value ? { autoProvision: false, roles: [] } : {}) }) });
    editing.value = null;
    f7.toast.create({ text: ct('範本已保存'), closeTimeout: 1800 }).open();
    await load();
  } catch (err) { say(err); if (err.status === 409) await load(); } finally { saving.value = false; }
}
function remove() {
  const { id } = editing.value;
  f7.dialog.confirm(ct('已經依它建立的 Agent 不受影響，仍然照原本的設定執行。'), ct('刪除這個範本？'), async () => {
    saving.value = true;
    try { await api(`/agent-templates/${id}`, { method: 'DELETE' }); editing.value = null; await load(); } catch (err) { say(err); } finally { saving.value = false; }
  });
}
</script>

<style scoped>
.state-block { display: flex; justify-content: center; }
/* The files' card is as wide as the profile's above it (AgentProfileFields.vue). */
.template-files :deep(ul > li) { margin-left: var(--cc-space-5); margin-right: var(--cc-space-5); }
</style>
