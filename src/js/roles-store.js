import { ref } from 'vue';
import { api } from './auth.js';
import { ct } from './agent-i18n.js';

// Custom roles (server/services/roles.js), loaded by the admin's pages that show, change or
// pick them. An account is admin or user wherever anything is decided by role; a member may
// also carry one of these (roleId, with its name), and what it allows is in permissions.
export const roles = ref([]);
// admin and user, with how many accounts have each.
export const fixedRoles = ref([]);
// The models a role can be given.
export const roleModels = ref([]);
// Which order the page is looking at, sent back with a new one: the server refuses it when
// another admin changed the order meanwhile (ROLE_ORDER_STALE).
export const rolesOrderVersion = ref('');

export function takeRoles(data) {
  roles.value = data.roles || [];
  fixedRoles.value = data.fixed || [];
  roleModels.value = data.models || [];
  rolesOrderVersion.value = data.orderVersion || '';
}
export async function loadRoles() { takeRoles(await api('/auth/roles')); }

// What an account is shown as: admin, user, or its role's name.
export const accountRole = (user) => user?.roleName || user?.role || '';

// What the server said, in the page's words.
const NAME_PROBLEMS = {
  empty: '請輸入角色名稱',
  long: '角色名稱最多 30 個字',
  characters: '角色名稱不能有標記、控制字元或看不見的字元',
  letters: '角色名稱至少要有一個文字或數字',
  fixed: '這個名稱看起來像 admin 或 user，這兩個角色是固定的',
  taken: '已經有同名的角色',
};
const PROBLEMS = {
  ROLE_IN_USE: '還有帳號是這個角色，請先把他們改成其他角色再刪除。',
  ROLE_ORDER_STALE: '清單剛剛變了，已重新載入，請再排一次。',
  ROLE_NOT_FOUND: '這個角色已經不在了。',
  ROLE_FOLDERS_NESTED: '這個角色可以寫入的資料夾裡還列了另一個資料夾，請改成彼此不重疊的資料夾。',
  ROLES_UNREADABLE: '角色資料現在讀不到，請檢查伺服器上的角色檔案。',
  ROLE_AGENTS_NOT_STOPPED: '角色已保存，但有 Agent 沒有停下來。再保存一次會重試，或手動停止它們。',
};
export function roleProblem(err) {
  const words = PROBLEMS[err?.code] || (err?.code === 'ROLE_NAME_INVALID' && NAME_PROBLEMS[err.data?.reason]);
  return ct(words || err?.message);
}
