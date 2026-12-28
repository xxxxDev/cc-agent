<template>
  <!-- A member's agent, opened by an admin from Manage Users: its conversation, a message
       written under the admin's own name, start and pause (server/ccAgentRoutes.js admin-view).
       Laid out as a conversation. Its member sees who looked and what was written. -->
  <f7-page name="member-agent" class="chat-page member-agent-page" data-chat="switchless" :page-content="false" @page:afterin="toBottom">
    <f7-navbar>
      <f7-nav-left :back-link="true"></f7-nav-left>
      <f7-nav-title sliding><span class="member-agent-title"><span class="nav-agent-name">{{ detail?.title || 'Agent' }}</span><small v-if="detail" class="member-agent-sub">{{ agentOf(detail.owner.name) }} · {{ stateLabel }}</small></span></f7-nav-title>
      <f7-nav-right v-if="detail">
        <f7-link v-if="stopped" icon-only icon-f7="play_circle" class="member-agent-start" :class="{ disabled: working }" :aria-label="ct('啟動')" @click="working || control('start')" />
        <f7-link v-else icon-only icon-f7="pause_circle" class="member-agent-pause" :class="{ disabled: working }" :aria-label="ct('暫停執行')" @click="working || pause()" />
      </f7-nav-right>
    </f7-navbar>
    <ChatComposer v-if="detail" v-model:value="draft" :placeholder="writeAs(me)" @keydown="keydown">
      <template #inner-end><f7-link icon-only icon-f7="arrow_up" class="member-agent-send" :class="{ disabled: !canSend }" :aria-disabled="!canSend" :aria-label="ct('送出訊息')" @click="send" /></template>
    </ChatComposer>
    <div ref="scroll" class="page-content messages-content" @scroll.passive="onScroll">
      <f7-block v-if="error" role="alert">{{ error }}</f7-block>
      <template v-if="detail">
        <f7-block-footer class="member-agent-note">{{ ct('這是別人的對話。你的查看、傳訊息、啟動和暫停都會記在稽核紀錄，對方也會看到是你。') }}</f7-block-footer>
        <f7-block v-if="detail.lastError">{{ detail.lastError }}</f7-block>
        <MessageList :messages="detail.messages" :conversation-id="detail.id" :attachment-root="root" :owner-name="detail.owner.name" :has-older="detail.hasOlder" :older-busy="olderBusy" :avatar="detail.avatar || defaultAvatar(detail)" :agent-name="detail.title"
          :typing="Boolean(typing)" :typing-text="typing" :background-text="backgroundText(detail)" :empty-text="ct('還沒有訊息')" @load-older="loadOlder" @preview="previewFile = $event" />
      </template>
      <f7-block v-else-if="!error" class="member-agent-loading"><f7-preloader /></f7-block>
    </div>
    <Teleport to=".framework7-root">
      <AttachmentPreview :file="previewFile" :conversation-id="id" :attachment-root="root" @close="previewFile = null" @change="previewFile = $event" />
    </Teleport>
  </f7-page>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, Teleport } from 'vue';
import { f7 } from 'framework7-vue';
import { api, currentUser } from '../js/auth.js';
import { ct } from '../js/agent-i18n.js';
import { agentOf, writeAs, viewingMember } from '../js/adminView.js';
import { defaultAvatar } from '../js/avatarShape.js';
import { awaitingReply, progressText, backgroundText } from '../js/conversationStatus.js';
import { shouldSendOnEnter } from '../js/chatKeyboard.js';
import { ADMIN_TAB } from '../js/navigation.js';
import { activeTab } from '../js/tab-session.js';
import { bindConversationViewport } from '../js/conversationViewport.js';
import { bindConversationComposer } from '../js/conversationComposer.js';
import ChatComposer from '../components/ChatComposer.vue';
import MessageList from '../components/MessageList.vue';
import AttachmentPreview from '../components/AttachmentPreview.vue';

const props = defineProps({ f7route: { type: Object, default: () => ({}) } });
const id = props.f7route?.query?.id || '';
const path = `/agent-admin/agents/${encodeURIComponent(id)}`, root = `/api${path}`;
const me = computed(() => currentUser.value?.name || currentUser.value?.username || '');
const detail = ref(null), error = ref(''), draft = ref(''), scroll = ref(null), previewFile = ref(null);
const olderBusy = ref(false), sending = ref(false), working = ref(false);
const stopped = computed(() => ['stopped', 'error'].includes(detail.value?.phase));
const stateLabel = computed(() => ({ stopped: ct('已暫停'), error: ct('需要重新連線'), starting: ct('啟動中'), busy: ct('處理中') }[detail.value?.phase] || (detail.value?.connected ? ct('在線') : ct('離線'))));
const typing = computed(() => (detail.value && (awaitingReply(detail.value) || progressText(detail.value)) ? progressText(detail.value) || ct('處理中') : ''));
const canSend = computed(() => Boolean(draft.value.trim()) && !sending.value);

let atBottom = true, gone = false;
function onScroll() { const el = scroll.value; if (el) atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 48; }
function toBottom() { nextTick(() => { const el = scroll.value; if (el) el.scrollTop = el.scrollHeight; atBottom = true; }); }

// The newest page again, with what was read further back kept above it while the two still meet.
async function refresh() {
  try {
    const d = await api(`${path}?limit=30`);
    if (gone) return;
    const had = detail.value?.messages || [], seam = d.messages.length ? had.findIndex((m) => m.id === d.messages[0].id) : -1;
    const news = d.messages.at(-1)?.id !== had.at(-1)?.id;
    detail.value = seam > 0 ? { ...d, messages: [...had.slice(0, seam), ...d.messages], hasOlder: detail.value.hasOlder } : d;
    error.value = '';
    if (news && atBottom) toBottom();
  } catch (err) {
    error.value = ct(err.message);
    // Gone, or no longer an admin's to see.
    if ([401, 403, 404, 409].includes(err.status)) detail.value = null;
  }
}
async function loadOlder() {
  const first = detail.value?.messages[0];
  if (!first || olderBusy.value) return;
  olderBusy.value = true;
  try {
    const d = await api(`${path}?limit=30&before=${encodeURIComponent(first.id)}`);
    if (detail.value?.messages[0]?.id === first.id) detail.value = { ...detail.value, messages: [...d.messages, ...detail.value.messages], hasOlder: d.hasOlder };
  } catch (err) { f7.dialog.alert(ct(err.message)); } finally { olderBusy.value = false; }
}
// The same words sent again after an answer that never came are the same message.
let request = null;
async function send() {
  if (!canSend.value) return;
  const text = draft.value.trim();
  if (request?.text !== text) request = { text, id: crypto.randomUUID() };
  sending.value = true;
  try {
    await api(`${path}/messages`, { method: 'POST', body: JSON.stringify({ text, requestId: request.id }) });
    request = null;
    if (draft.value.trim() === text) draft.value = '';
    await refresh(); toBottom();
  } catch (err) { f7.dialog.alert(ct(err.message)); } finally { sending.value = false; }
}
function keydown(event) { if (shouldSendOnEnter(event, f7.device)) { event.preventDefault(); send(); } }
async function control(action) {
  working.value = true;
  try { await api(`${path}/${action}`, { method: 'POST', body: '{}' }); } catch (err) { f7.dialog.alert(ct(err.message)); }
  await refresh(); working.value = false;
}
function pause() { f7.dialog.confirm(ct('暫停會中斷執行中的回覆。聊天紀錄仍會保留。'), ct('暫停執行'), () => control('pause')); }

const shown = () => activeTab.value === ADMIN_TAB && !document.hidden;
let timer, unbindViewport, unbindComposer;
onMounted(() => {
  viewingMember.value = true;
  refresh().then(toBottom);
  const page = scroll.value?.closest('.page');
  unbindComposer = bindConversationComposer(page); unbindViewport = bindConversationViewport(page);
  timer = setInterval(() => { if (shown() && detail.value) refresh(); }, 3000);
});
onBeforeUnmount(() => { gone = true; viewingMember.value = false; clearInterval(timer); unbindViewport?.(); unbindComposer?.(); });
</script>

<style scoped src="../agent-pages/chatPage.css"></style>
<style scoped>
.member-agent-title { display: flex; flex-direction: column; align-items: center; line-height: 1.15; min-width: 0; }
.member-agent-sub { font-size: 12px; font-weight: 400; opacity: .6; max-width: 56vw; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.member-agent-note, .member-agent-loading { text-align: center; }
</style>
