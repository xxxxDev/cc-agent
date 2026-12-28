// The model and effort choices the two selects offer. An admin gets Fable and the
// CLI's full effort range (claude --effort: low, medium, high, xhigh, max);
// everyone else gets the production models and the two efforts the product is
// tuned for.
//
// The lists here are presentation only: `server/agentProfile.js` enforces the split, from
// the session's verified role rather than anything the page sends.
import {shallowRef} from 'vue';

export const EFFORT_LABELS = {low: 'Low', medium: 'Medium', high: 'High', xhigh: 'X-High', max: 'Max'};
// The Claude models are the ones Claude Code's own menu lists, as the server reads them
// (server/claudeModels.js, preferences.claudeModels). Until they arrive, or from a server that
// does not send them, the list below.
const BUILT_IN = {
  admin: ['claude-opus-5-6', 'claude-fable-5-2', 'claude-sonnet-5-6', 'claude-haiku-5-5'],
  member: ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5'],
};
export const claudeModels = shallowRef(BUILT_IN);
const isList = l => Array.isArray(l) && l.length > 0 && l.every(m => typeof m === 'string' && /^claude-/.test(m));
export function takeClaudeModels(value) {
  claudeModels.value = isList(value?.admin) && isList(value?.member) ? {admin: value.admin, member: value.member} : BUILT_IN;
}
// The Opus or Sonnet a new agent starts on.
export const newestClaude = family => [...claudeModels.value.admin, ...BUILT_IN.admin].find(m => m.startsWith(`claude-${family}-`));
// claude-opus-5-6 is Opus 5.6, claude-haiku-4-5-20251001 Haiku 4.5.
const claudeLabel = id => {
  const m = /^claude-([a-z]+)-(\d{1,2}(?:-\d{1,2})*)(?:-\d{8})?$/.exec(id);
  return m && m[1].charAt(0).toUpperCase() + m[1].slice(1) + ' ' + m[2].replace(/-/g, '.');
};
const MEMBER_EFFORTS = ['medium', 'high'];
const ADMIN_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
export const modelLabel = model => claudeLabel(model) || model;
export const effortLabel = effort => EFFORT_LABELS[effort] || effort;
// Every agent starts with native claude: one list of its own, beside All and Recent. Command
// agents, where there are any, have theirs.
export const sourceOf = () => 'native';
export const SOURCES = {
  all: {name: 'All', icon: '/sources/all.svg'},
  // Every agent in one list, the latest active first.
  recent: {name: 'Recent', icon: '/sources/recent.svg'},
  native: {name: 'Claude Code', icon: '/sources/anthropic-native.svg'},
  command: {name: '指令型 Agent', icon: '/sources/command.svg'},
};
// A setting already on the agent stays listed even when the current role could
// not choose it, so a demoted admin sees what their agent actually runs on rather
// than a select silently showing something else. The server allows the same.
const withCurrent = (list, current) => list.includes(current) || !current ? list : [...list, current];
// own: the models a role lists, in place of a member's usual ones.
export const models = (admin, current, own) => withCurrent(admin ? claudeModels.value.admin : own || claudeModels.value.member, /^claude-/.test(current || '') ? current : null);
export const efforts = (admin, current) => withCurrent(admin ? ADMIN_EFFORTS : MEMBER_EFFORTS, current);
