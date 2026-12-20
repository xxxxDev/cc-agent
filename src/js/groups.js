// Group chats, as the Groups tab shows them: the
// list, the room open now, and what the owner does in it. The server decides who
// gets a message (server/agentStore.js); the page only shows and sends.
import {ref} from 'vue';
import {api} from './api.js';

export const groups = ref([]);
export const room = ref(null);
// The group open on screen, told to the live socket so its changes come through.
export const viewingGroup = ref(null);

// A room's answer carries its newest messages: older ones already shown (paged back to, or
// brought in by a jump to a search result) stay in front of them, so a poll or a send does
// not take the reader's place away. An answer that already reaches further back is taken
// as it is.
function place(r) {
  const shown = room.value;
  if (shown?.id === r?.id && shown.messages?.length && r.messages?.length) {
    const seam = shown.messages.findIndex(m => m.id === r.messages[0].id);
    if (seam > 0) r = {...r, messages: [...shown.messages.slice(0, seam), ...r.messages], hasOlder: shown.hasOlder};
  }
  room.value = r;
}
export async function loadGroups() { const r = await api('/groups'); groups.value = r.groups || []; return groups.value; }
// opening: the room was opened just now rather than refreshed.
// from: the window starts a few messages (pad) before that one and runs to the newest.
export async function loadRoom(id, {viewing = false, opening = false, from = null, pad = null} = {}) {
  const q = [viewing ? 'viewing=1' : '', opening ? 'open=1' : '', from ? 'from=' + encodeURIComponent(from) : '', from && pad != null ? 'pad=' + pad : ''].filter(Boolean).join('&');
  const r = await api('/groups/' + encodeURIComponent(id) + (q ? '?' + q : ''));
  // Only the room on screen, or, with none told, the room already held (or none): an answer that
  // arrives after another room was opened never takes its place.
  if (viewingGroup.value ? viewingGroup.value === id : !room.value || room.value.id === id) place(r);
  return r;
}
export async function createGroup(body) { const r = await api('/groups', {method: 'POST', body: JSON.stringify(body)}); await loadGroups(); return r; }
export async function updateGroup(id, body) { const r = await api('/groups/' + encodeURIComponent(id), {method: 'PATCH', body: JSON.stringify(body)}); if (room.value?.id === id) place(r); await loadGroups(); return r; }
export async function reorderGroups(ids) { const r = await api('/groups/reorder', {method: 'POST', body: JSON.stringify({ids})}); groups.value = r.groups || groups.value; return groups.value; }
export async function removeGroup(id) { await api('/groups/' + encodeURIComponent(id), {method: 'DELETE'}); if (room.value?.id === id) room.value = null; await loadGroups(); }
// requestId: the caller's for this one message, kept for a retry of it, so a send whose answer
// was lost and is pressed again is the same message to the server, not a second one.
export const newGroupRequestId = () => 'g-' + crypto.randomUUID();
export async function sendToGroup(id, text, mentions = [], replyTo = null, requestId = newGroupRequestId()) {
  const r = await api('/groups/' + encodeURIComponent(id) + '/messages', {method: 'POST', body: JSON.stringify({text, mentions, requestId, ...(replyTo ? {replyTo} : {})})});
  if (room.value?.id === id) place(r);
  return r;
}
// Whether a message sent with this request id was stored: {sent, messageId}.
export const groupRequestStatus = (id, key) => api('/groups/' + encodeURIComponent(id) + '/requests/' + encodeURIComponent(key));
export async function changeGroupChecklist(id, body) { const r = await api('/groups/' + encodeURIComponent(id) + '/checklist', {method: 'POST', body: JSON.stringify(body)}); if (room.value?.id === id) place(r); return r; }
export const searchGroup = (id, q) => api('/groups/' + encodeURIComponent(id) + '/search', {method: 'POST', body: JSON.stringify({q})});
// text and mentions: the message the command was written in, which the server checks it against.
export async function commandInGroup(id, agentId, command, text, mentions = []) { const r = await api('/groups/' + encodeURIComponent(id) + '/command', {method: 'POST', body: JSON.stringify({agentId, command, text, mentions})}); if (room.value?.id === id) place(r); return r; }
