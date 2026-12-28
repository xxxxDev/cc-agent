<template>
  <!-- One account's use of CC Agent, for an admin (server/usageStats.js): its days, when it was
       in use, and what each of its agents did, in numbers. -->
  <f7-page name="account-usage" ptr :ptr-mousewheel="true" @ptr:refresh="refresh" @page:afterin="load">
    <f7-navbar>
      <f7-nav-left :back-link="true"></f7-nav-left>
      <f7-nav-title sliding>{{ data?.name || ct('使用紀錄') }}</f7-nav-title>
    </f7-navbar>
    <div class="page-col-medium">
      <UsageRange v-model="range" @update:model-value="load" />
      <f7-block v-if="error" role="alert">{{ error }}</f7-block>
      <template v-else-if="data">
        <f7-block-title>{{ data.recorded ? timeText(data.minutes) : workText(data.work) }} · {{ messagesText(data.messages) }}</f7-block-title>
        <f7-list inset class="cc-settings-list usage-days">
          <f7-list-item v-for="d in shownDays" :key="d.date" :title="dayText(d.date)" :after="d.used || d.messages ? (data.recorded ? timeText(d.minutes) + ' · ' : '') + messagesText(d.messages) : '–'" />
        </f7-list>
        <f7-block-footer v-if="!data.recorded" class="usage-not-recorded">{{ ct('沒有記錄帳號的使用時段。') }}</f7-block-footer>
        <f7-block-footer v-else-if="sinceText(data.since, data.range)">{{ sinceText(data.since, data.range) }}</f7-block-footer>

        <f7-block-title>Agent</f7-block-title>
        <f7-block-footer v-if="!data.agents">{{ ct('其他管理員的 Agent 只有他自己能看。') }}</f7-block-footer>
        <template v-else>
          <f7-list inset class="cc-settings-list usage-agents">
            <f7-list-item v-for="a in data.agents" :key="a.id" :title="a.title + (a.deleted ? '（' + ct('已刪除') + '）' : '')" :footer="`${messagesText(a.messages)} · ${answersText(a.answers)} · ${workText(a.minutes)}`" />
            <f7-list-item v-if="!data.agents.length" :title="ct('還沒有 Agent')" />
          </f7-list>
          <f7-block-footer>{{ ct('處理時間從訊息交給 Agent 算到完成回覆，重疊的只算一次；排程送的也算，等額度恢復這類停頓也在裡面。') }}</f7-block-footer>
        </template>

        <template v-if="data.recorded">
        <f7-block-title>{{ ct('使用時段') }}</f7-block-title>
        <f7-list inset class="cc-settings-list usage-times">
          <f7-list-item v-for="x in data.times" :key="x.start" :title="spanText(x)" :after="timeText(Math.round((Date.parse(x.end) - Date.parse(x.start)) / 60000))" />
          <f7-list-item v-if="!data.times.length" :title="ct('沒有使用時間')" />
        </f7-list>
        <f7-block-footer>{{ ct('只列最近 20 段。只有頁面在畫面上，而且 15 分鐘內有操作的時間，保留 31 天。') }}</f7-block-footer>
        </template>
      </template>
      <f7-block v-else class="text-align-center"><f7-preloader /></f7-block>
    </div>
  </f7-page>
</template>

<script setup>
import { computed, ref } from 'vue';
import { api } from '../js/auth.js';
import { timeLocale } from '../js/i18n.js';
import { ct } from '../js/agent-i18n.js';
import { RANGES, timeText, messagesText, answersText, workText, dayText, sinceText } from '../js/usageText.js';
import UsageRange from '../components/UsageRange.vue';

const props = defineProps({ f7route: { type: Object, default: () => ({}) } });
const id = props.f7route?.query?.id || '';
const range = ref(RANGES[0]), data = ref(null), error = ref('');
const shownDays = computed(() => [...data.value.days].reverse());
async function load() {
  const asked = range.value;
  try { const got = await api(`/agent-admin/users/${encodeURIComponent(id)}/usage?days=${asked}`); if (asked === range.value) { data.value = got; error.value = ''; } }
  catch (err) { if (asked === range.value) { data.value = null; error.value = ct(err.message); } }
}
async function refresh(done) { await load(); done(); }
const clock = (at) => new Date(at).toLocaleTimeString(timeLocale(), { hour: '2-digit', minute: '2-digit' });
const spanText = ({ start, end }) => `${new Date(start).toLocaleDateString(timeLocale(), { month: 'numeric', day: 'numeric' })} ${clock(start)} – ${clock(end)}`;
</script>
