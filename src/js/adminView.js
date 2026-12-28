import { ref } from 'vue';
import { lang } from './i18n.js';

// An admin at a member's agent (pages/MemberAgentPage.vue, server/ccAgentRoutes.js admin-view).
// Whether that page is up: like a conversation, it has the screen without the tab bar.
export const viewingMember = ref(false);

const zh = () => lang.value === 'zh-TW';
export const agentOf = (name) => (zh() ? `${name} 的 Agent` : `${name}'s agent`);
export const writeAs = (name) => (zh() ? `以 ${name}（管理員）的名義傳訊息…` : `Write as ${name} (admin)…`);
