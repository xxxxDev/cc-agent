<template>
  <!-- The roles, for admins: admin and user are fixed, the custom ones below them open their
       permissions (pages/RoleEditPage.vue). Pushed within the #view-admin stack. -->
  <f7-page name="roles" class="page-large-static" ptr :ptr-mousewheel="true" @ptr:refresh="refresh" @page:afterin="load" @page:beforeout="editing = false">
    <f7-navbar large>
      <f7-nav-left :back-link="true"></f7-nav-left>
      <f7-nav-title sliding>{{ ct('角色') }}</f7-nav-title>
      <f7-nav-right>
        <!-- Edit puts the roles in order by drag, as the Agents list's Edit does. -->
        <f7-link v-if="roles.length > 1" class="role-order" :class="{ disabled: ordering }" :aria-label="ct('拖曳調整順序')" @click="ordering || (editing = !editing)">{{ editing ? 'Done' : 'Edit' }}</f7-link>
        <f7-link v-if="!editing" icon-only icon-f7="plus" class="role-add" :aria-label="ct('新增角色')" @click="add" />
      </f7-nav-right>
      <f7-nav-title-large>{{ ct('角色') }}</f7-nav-title-large>
    </f7-navbar>

    <f7-block-footer>{{ ct('admin 和 user 是固定的。新增的角色一開始和 user 一樣，點進去可以調整它能做的事，再到「管理使用者」把角色給帳號。') }}</f7-block-footer>

    <!-- admin and user stay first and in place; the order of the others is the one the role
         picker shows. -->
    <f7-list inset class="cc-settings-list role-list role-fixed-list">
      <f7-list-item v-for="r in fixedRoles" :key="r.id" class="role-fixed" :title="r.id" :footer="r.id === 'admin' ? ct('可以管理所有設定、帳號和 Agent') : ct('使用管理員建立的 Agent')" :after="accountsLabel(r.accounts)"><template #media><f7-icon :f7="r.id === 'admin' ? 'star_fill' : 'person_fill'" /></template></f7-list-item>
    </f7-list>
    <f7-list v-if="roles.length" inset sortable :sortable-enabled="editing && !ordering" :sortable-move-elements="false" class="cc-settings-list role-list role-custom-list" @sortable:sort="onSort">
      <f7-list-item v-for="r in roles" :key="r.id" :link="!editing" class="role-row" :data-role="r.id" :title="r.name" :after="accountsLabel(r.accounts)" @click.prevent="!editing && open(r.id)"><template #media><f7-icon f7="person_crop_circle" /></template></f7-list-item>
    </f7-list>
    <f7-block v-if="loading && !fixedRoles.length" class="state-block"><f7-preloader /></f7-block>
  </f7-page>
</template>

<script setup>
import { ref } from 'vue';
import { f7 } from 'framework7-vue';
import { api } from '../js/api.js';
import { ct, accountsLabel } from '../js/agent-i18n.js';
import { roles, fixedRoles, rolesOrderVersion, loadRoles, takeRoles, roleProblem } from '../js/roles-store.js';

const loading = ref(false);
// Edit mode, and a new order on its way to the server.
const editing = ref(false);
const ordering = ref(false);
const say = (err) => f7.dialog.alert(roleProblem(err));

async function load() {
  loading.value = true;
  try { await loadRoles(); } catch (err) { say(err); } finally { loading.value = false; }
}
function refresh(done) { load().finally(done); }
const open = (id) => f7.views.get('#view-admin').router.navigate(`/role/?id=${encodeURIComponent(id)}`);

// A row dropped somewhere else: the new order is saved at once, and the answer is the list.
async function onSort({ from, to }) {
  if (from === to || ordering.value) return;
  const next = [...roles.value];
  next.splice(to, 0, next.splice(from, 1)[0]);
  roles.value = next;
  ordering.value = true;
  try { takeRoles(await api('/auth/roles/order', { method: 'PUT', body: JSON.stringify({ ids: next.map((r) => r.id), version: rolesOrderVersion.value }) })); }
  catch (err) { say(err); await loadRoles().catch(() => {}); } finally { ordering.value = false; }
}

function add() {
  f7.dialog.prompt(ct('角色名稱，最多 30 個字'), ct('新增角色'), async (value) => {
    const name = String(value || '').trim();
    if (!name) return;
    try {
      const { role } = await api('/auth/roles', { method: 'POST', body: JSON.stringify({ name }) });
      await loadRoles();
      open(role.id);
    } catch (err) { say(err); }
  });
}
</script>

<style scoped>
.state-block {
  display: flex;
  justify-content: center;
}
</style>
