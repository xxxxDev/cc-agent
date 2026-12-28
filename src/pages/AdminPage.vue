<template>
  <!-- What only an admin sets, the other side of the Settings tab, under the Claude usage so a phone sees it too. -->
  <!-- Pulled down, the usage is asked for again and the counts reloaded. -->
  <f7-page name="admin" class="page-large-static" ptr :ptr-mousewheel="true" @ptr:refresh="pullRefresh" @page:afterin="loadAdminCounts">
    <f7-navbar large :title="t('tabAdmin')">
      <template v-if="isAdmin && !adminTab" #right><SettingsSwitch :side="ADMIN_TAB"/></template>
    </f7-navbar>

    <template v-if="usageGroups.length">
      <f7-block-title>{{ t('sectionUsage') }}</f7-block-title>
      <!-- Plain list markup: f7-list cannot take a component's rows as its own. -->
      <UsageMeters list class="cc-settings-list admin-usage"/>
    </template>

    <!-- Grouped as Usage, Agent, System and Account. -->
    <!-- Agent, handoff and wrap-up each a group of their own, the handoff settings one row each. -->
    <f7-block-title>{{ t('sectionAgent') }}</f7-block-title>
    <f7-list inset class="cc-settings-list">
      <!-- The subagents' model and effort for every full-access Claude agent. -->
      <f7-list-item link no-chevron class="subagent-row" :title="ct('子代理模型與 Effort')" :after="subagentLabel(subagents)" @click.prevent="editSubagentDefault"><template #media><f7-icon f7="person_2"/></template></f7-list-item>
      <f7-list-item link no-chevron class="archive-retention" :title="ct('Agent 刪除')" :after="retentionLabel(archiveRetentionDays)" @click.prevent="openDropdown('retention',$event)"><template #media><f7-icon f7="trash"/></template></f7-list-item>
      <!-- Command agents (server/commandAgent.js): off until an admin names a program and switches them on. -->
      <f7-list-item class="command-switch" :title="ct('指令型 Agent')" :footer="ct(commandAgent.available?'平常不執行，收到訊息時才執行下面那支程式一次。程式以這台電腦擁有者的身分在沙盒外執行，碰得到擁有者碰得到的一切；只有管理員能建立和使用。':'CC Agent 在 Windows 上不支援指令型 Agent，要在 macOS 或 Linux 上執行 CC Agent 才能使用。')"><template #media><f7-icon f7="bolt"/></template><template v-if="commandAgent.available" #after><label class="toggle"><input type="checkbox" :aria-label="ct('指令型 Agent')" :checked="commandAgent.enabled" @change="saveCommandAgent({enabled:$event.target.checked,shown:commandAgent.program},$event)"/><span class="toggle-icon"></span></label></template></f7-list-item>
      <f7-list-item v-if="commandAgent.available" link no-chevron class="command-program" :title="ct('指令型 Agent 的程式')" :footer="commandAgent.program||ct('尚未設定')" @click.prevent="editCommandProgram"><template #media><f7-icon f7="doc_text"/></template></f7-list-item>
      <!-- What is in it is not what an admin named: not run until confirmed (agentStore.js commandConfirm). -->
      <f7-list-item v-if="commandAgent.available&&commandAgent.program&&commandAgent.confirm" link no-chevron class="command-program command-confirm" :title="ct('需要重新確認程式')" :footer="ct(commandAgent.confirm==='old'?'較早的版本沒有記下程式的內容，確認之前不會執行。':'程式或它的直譯器和指定時的不一樣了，確認之前不會執行。')" @click.prevent="confirmCommandProgram"><template #media><f7-icon f7="exclamationmark_triangle"/></template></f7-list-item>
      <f7-list-item v-if="commandAgent.available&&commandAgent.program" link no-chevron class="command-program command-folder" :title="ct('程式的專案資料夾')" :footer="commandAgent.folder||ct('未設定，只保護程式所在的資料夾')" @click.prevent="editCommandFolder"><template #media><f7-icon f7="folder"/></template></f7-list-item>
      <f7-list-item v-if="commandAgent.available" class="command-supported" :footer="ct('支援條件：程式、直譯器、專案資料夾和 CC Agent 的資料資料夾都在這台電腦自己的磁碟上，而且磁碟會認擁有者；程式最多 256 MB；這些資料夾沒有從別的掛載位置或網路分享開放給 Agent。每次執行的是核對過的複本，放在只給那一次用的資料夾裡，程式旁邊的東西在那裡都是連結。所以程式要搜尋或列出自己的資料夾、使用 git 這類版本控制，或在自己旁邊新增、取代、刪除檔案，都必須改用環境變數 CC_AGENT_PROGRAM_DIR 裡的路徑，否則會找不到檔案，寫的東西也不會進到原本的資料夾。程式另外載入的套件、設定和其他程式不會檢查，由你管理。')"/>
    </f7-list>

    <f7-block-title>{{ t('sectionHandoff') }}</f7-block-title>
    <f7-list inset class="cc-settings-list handoff-list">
      <!-- When each agent's Claude Code compacts (issue #12). -->
      <f7-list-item link no-chevron class="auto-compact-row" :title="ct('自動壓縮時機')" :after="autoCompactLabel(autoCompact)" :footer="ct('用到這個量就先壓縮，超過模型上限不起作用。太低會一直壓縮。只影響 CC Agent 的 agent。')" @click.prevent="openDropdown('autoCompact',$event)"><template #media><f7-icon f7="rectangle_compress_vertical"/></template></f7-list-item>
      <f7-list-item link no-chevron class="handoff-threshold-row" :title="ct('Compact 自動接續')" :after="compactPolicy(compactThreshold)" @click.prevent="openDropdown('compact',$event)"><template #media><f7-icon f7="arrow_2_circlepath"/></template></f7-list-item>
      <!-- How many recent messages a handoff carries, by hand or automatic (issue #9). -->
      <f7-list-item link no-chevron class="handoff-recent-row" :title="ct('接續時帶入訊息')" :after="handoffCount(handoff.recent)" @click.prevent="editHandoffRecent"><template #media><f7-icon f7="text_bubble"/></template></f7-list-item>
      <f7-list-item class="handoff-ask-row" :title="ct('手動接續時詢問則數')" :footer="ct('按「接續」時先問要帶幾則，預先填好上面的數字。')"><template #media><f7-icon f7="question_circle"/></template><template #after><label class="toggle"><input type="checkbox" :aria-label="ct('手動接續時詢問則數')" :checked="handoff.ask" @change="saveHandoff({ask:$event.target.checked},$event)"/><span class="toggle-icon"></span></label></template></f7-list-item>
      <!-- Start at the first message after a handoff (issue #11). -->
      <f7-list-item link no-chevron class="handoff-lazy-row" :title="ct('接續後')" :after="handoff.lazy?ct('等第一則訊息'):ct('立即啟動')" :footer="handoff.lazy?ct('新 session 在下一則訊息進來時才啟動；其他 agent 直接在本機傳來的訊息叫不醒它。'):undefined" @click.prevent="openDropdown('lazy',$event)"><template #media><f7-icon f7="play_circle"/></template></f7-list-item>
    </f7-list>

    <f7-block-title>{{ t('sectionWrapUp') }}</f7-block-title>
    <f7-list inset class="cc-settings-list">
      <f7-list-item class="wrap-up-toggle" :title="ct('自動收尾檢查')" :footer="ct('預設關閉。開啟後，Agent 完成任務並閒置一段時間，會自動請它確認工作已保存、筆記是最新的；只讀資料或回答問題不會送。')"><template #media><f7-icon f7="checkmark_seal"/></template><template #after><label class="toggle"><input type="checkbox" :aria-label="ct('自動收尾檢查')" :checked="wrapUp.enabled" @change="saveWrapUp({enabled:$event.target.checked})"/><span class="toggle-icon"></span></label></template></f7-list-item>
      <f7-list-item v-if="wrapUp.enabled" link no-chevron class="wrap-up-minutes" :title="ct('收尾檢查等待時間')" :after="wrapUp.minutes+' '+ct('分鐘')" @click.prevent="openDropdown('wrapUp',$event)"><template #media><f7-icon f7="timer"/></template></f7-list-item>
      <f7-list-item v-if="wrapUp.enabled" link no-chevron class="wrap-up-text" :title="ct('收尾檢查內容')" :after="wrapUp.custom?ct('自訂'):ct('內建')" @click.prevent="editWrapUpText"><template #media><f7-icon f7="text_alignleft"/></template></f7-list-item>
      <!-- Finished checklists removed after these days. -->
      <f7-list-item link no-chevron class="checklist-retention" :title="ct('已完成的待辦事項保留')" :after="checklistRetentionLabel(checklistRetentionDays)" :footer="ct('整份清單的項目都完成後，從最後一次更新起算，到期自動刪除；還有未完成、進行中或卡住項目的清單不會刪。')" @click.prevent="openDropdown('checklistRetention',$event)"><template #media><f7-icon f7="checkmark_square"/></template></f7-list-item>
    </f7-list>

    <!-- Sign-in protection sits with the account settings. -->
    <f7-block-title>{{ t('sectionSystem') }}</f7-block-title>
    <f7-list inset class="cc-settings-list">
      <!-- The largest file the page may send; larger ones go up in parts. -->
      <f7-list-item link no-chevron class="upload-max" :title="ct('最大接收檔案大小')" :after="uploadMaxLabel(uploadMaxMb)" :footer="ct('網頁可以傳給 agent 的單一檔案上限；大檔案會自動分段上傳。')" @click.prevent="openDropdown('uploadMax',$event)"><template #media><f7-icon f7="paperclip"/></template></f7-list-item>
      <!-- The peer link: pairing with another machine. -->
      <!-- The direct link (server/directLink.js): the page's calls and terminals by a WebRTC channel when the network allows. -->
      <f7-list-item class="direct-link" :title="ct('直連')" :footer="directLinkFooter"><template #media><f7-icon f7="bolt_horizontal"/></template><template #after><label class="toggle"><input type="checkbox" :aria-label="ct('直連')" :checked="directLink" @change="setDirectLink($event)"/><span class="toggle-icon"></span></label></template></f7-list-item>
      <!-- Lid closed, the Mac stays awake (server/macSleep.js): pmset disablesleep through a sudoers rule the owner installs. -->
      <f7-list-item v-if="macSleep?.available" class="mac-sleep" :title="ct('蓋上螢幕不睡眠')" :footer="macSleepFooter"><template #media><f7-icon f7="device_laptop"/></template><template #after><a v-if="!macSleep.allowed" href="#" class="link mac-sleep-setup" @click.prevent="openMacSleepSetup">{{ ct('設定方式') }}</a><label v-else class="toggle"><input type="checkbox" :aria-label="ct('蓋上螢幕不睡眠')" :checked="!!macSleep.on" :disabled="macSleepBusy" @change="setMacSleep($event)"/><span class="toggle-icon"></span></label></template></f7-list-item>
      <f7-list-item link class="peer-link-row" :title="ct('跨機連線')" @click.prevent="goPeerLink"><template #media><f7-icon f7="link"/></template></f7-list-item>
      <f7-list-item link :title="ct('範圍報告單')" :badge="openReports||null" badge-color="orange" @click.prevent="goReports"><template #media><f7-icon f7="lock_shield"/></template></f7-list-item>
      <!-- What people sent from Agent Profile's 「回報診斷」. -->
      <f7-list-item link class="diagnostic-reports-row" :title="ct('診斷回報')" :badge="openDiagnostics||null" badge-color="orange" @click.prevent="goDiagnostics"><template #media><f7-icon f7="doc_text_search"/></template></f7-list-item>
    </f7-list>

    <!-- How the app looks: the two tabs of their own, then the conversation's buttons and the terminal. -->
    <f7-block-title>{{ t('sectionAppearance') }}</f7-block-title>
    <f7-list inset class="cc-settings-list appearance-list">
      <f7-list-item class="groups-tab" :title="ct('群聊獨立選項頁')"><template #media><f7-icon f7="person_3"/></template><template #after><label class="toggle"><input type="checkbox" :aria-label="ct('群聊獨立選項頁')" :checked="groupsTab" @change="setOwnTab('groupsTab',$event)"/><span class="toggle-icon"></span></label></template></f7-list-item>
      <f7-list-item class="admin-tab" :title="ct('管理獨立選項頁')"><template #media><f7-icon f7="shield_lefthalf_fill"/></template><template #after><label class="toggle"><input type="checkbox" :aria-label="ct('管理獨立選項頁')" :checked="adminTab" @change="setOwnTab('adminTab',$event)"/><span class="toggle-icon"></span></label></template></f7-list-item>
      <!-- The agents' pictures, shown or not. -->
      <f7-list-item link no-chevron class="agent-avatars" :title="ct('Agent 頭像')" :after="avatarsLabel(agentAvatars)" @click.prevent="openDropdown('agentAvatars',$event)"><template #media><f7-icon f7="person_crop_square"/></template></f7-list-item>
      <!-- The conversation's buttons, a phone's and a computer's order apart. -->
      <f7-list-item link class="nav-buttons-row" :title="ct('對話頁按鈕')" :footer="ct('按鈕的順序、要不要顯示，手機右上要顯示幾個')" @click.prevent="goNavButtons"><template #media><f7-icon f7="rectangle_3_offgrid"/></template></f7-list-item>
      <f7-list-item v-if="terminalSwitch" link no-chevron class="open-view" :title="ct('Agent 預設畫面')" :after="openViewLabel(openView)" @click.prevent="openDropdown('openView',$event)"><template #media><f7-icon f7="rectangle_on_rectangle"/></template></f7-list-item>
      <f7-list-item v-if="terminalSwitch" link no-chevron class="terminal-theme" :title="ct('終端機配色')" :after="terminalThemeLabel(terminalTheme)" @click.prevent="openDropdown('terminalTheme',$event)"><template #media><f7-icon f7="paintbrush"/></template></f7-list-item>
      <f7-list-item class="shell-tabs" :title="ct('終端機分頁')"><template #media><f7-icon f7="square_stack"/></template><template #after><label class="toggle"><input type="checkbox" :aria-label="ct('終端機分頁')" :checked="shellTabs" @change="setShellTabs($event)"/><span class="toggle-icon"></span></label></template></f7-list-item>
    </f7-list>

    <f7-block-title>{{ t('sectionAccount') }}</f7-block-title>
    <f7-list inset class="cc-settings-list">
      <f7-list-item link :title="t('manageUsers')" @click.prevent="goUsers">
        <template #media><f7-icon f7="person_2" /></template>
      </f7-list-item>
      <f7-list-item link class="roles-row" :title="ct('角色')" @click.prevent="goRoles"><template #media><f7-icon f7="person_crop_circle_badge_checkmark"/></template></f7-list-item>
      <f7-list-item link class="templates-row" :title="ct('Agent 範本')" @click.prevent="goTemplates"><template #media><f7-icon f7="square_on_square"/></template></f7-list-item>
      <f7-list-item link class="usage-stats-row" :title="ct('使用統計')" @click.prevent="goUsageStats"><template #media><f7-icon f7="clock"/></template></f7-list-item>
      <f7-list-item link class="security-row" :title="ct('登入防禦')" @click.prevent="goSecurity"><template #media><f7-icon f7="shield_lefthalf_fill"/></template></f7-list-item>
    </f7-list>

    <!-- anchored glass dropdown -->
    <GlassDropdown
      :open="dropdownOpen"
      :point="dropdownPoint"
      :items="dropdownItems"
      :selected="dropdownSelected"
      @close="dropdownOpen = false"
      @select="onDropdownSelect"
    />
  </f7-page>
</template>

<script setup>
import {ct,listJoin,resultsJoin,labelled,compactCount,compactPolicy,handoffCount,autoCompactLabel} from '../js/agent-i18n.js';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { f7 } from 'framework7-vue';
import { t } from '../js/i18n.js';
import { api } from '../js/api.js';
import { escapeHtml } from '../js/safeDialog.js';
import { currentUser } from '../js/auth.js';
import GlassDropdown from '../components/GlassDropdown.vue';
import {editSubagents,subagentLabel} from '../js/subagentDialog.js';
import UsageMeters from '../components/UsageMeters.vue';
import SettingsSwitch from '../components/SettingsSwitch.vue';
import { ADMIN_TAB } from '../js/navigation.js';
import { SETTINGS_TAB } from '../js/settingsSide.js';
import { activeTab } from '../js/tab-session.js';
import { openReports, openDiagnostics, loadAdminCounts } from '../js/adminCounts.js';
async function pullRefresh(done) { try { await Promise.all([loadUsage({fresh: true}), loadAdminCounts(), loadAgentPreferences().catch(() => {})]); } finally { done(); } }
import { usageGroups, watchUsage, loadUsage } from '../js/usage.js';
import {groupsTab,adminTab,agentAvatars,uploadMaxMb,uploadChoicesMb,subagents,autoCompact,autoCompactPresets,handoff,wrapUp,archiveRetentionDays,checklistRetentionDays,compactThreshold,terminalSwitch,openView,terminalTheme,shellTabs,directLink,commandAgent,loadAgentPreferences,saveAgentPreferences} from '../js/agentPreferences.js';
import {directState,onDirectState} from '../js/directLink.js';

const isAdmin = computed(() => currentUser.value?.role === 'admin');
const toast = (text) => f7.toast.create({ text, closeTimeout: 1800 }).open();

// The usage block is fetched while this page exists, whether or not it is on screen
// yet, so it is there when the tab is opened (shared with the sidebar: src/js/usage.js).
let stopUsage = null;
onMounted(() => { stopUsage = watchUsage(); });
onUnmounted(() => stopUsage?.());

// How many scope reports and diagnostics wait for review, shown on their rows and on the
// switch: counted again whenever either side of the tab comes up.
watch(activeTab, (tab) => { if (tab === ADMIN_TAB || tab === SETTINGS_TAB) loadAdminCounts(); });
async function loadCompactPolicy(){if(!isAdmin.value)return;try{await loadAgentPreferences();}catch{}}
// What an agent opens on: its conversation, or its terminal for those used to one.
// Offered while the terminal's button is shown (its eye on 對話頁按鈕).
// The web terminal's colours: this computer's terminal theme or CC Agent's own.
// Shell tabs for every admin (server: shellTabsOn). Off closes every one open now: asked first,
// and the switch goes back if the answer is no.
async function setShellTabs(event){
 const value=event.target.checked;
 const go=async()=>{const was=shellTabs.value;shellTabs.value=value;try{const r=await saveAgentPreferences({shellTabs:value});if(r?.shellTabsWarning)f7.dialog.alert(ct(r.shellTabsWarning));else toast(t('settingsSaved'));}catch(e){shellTabs.value=was;event.target.checked=was;f7.dialog.alert(e.message||t('settingsFailed'));}};
 if(value)return go();
 f7.dialog.confirm(ct('關閉後就不能再開終端機分頁，現在開著的分頁也會關掉。'),ct('關閉終端機分頁？'),go,()=>{event.target.checked=true;});
}
// Group chats, or the admin's pages, as a tab of their own, for every admin.
async function setOwnTab(key,event){
 const tab=key==='groupsTab'?groupsTab:adminTab,value=event.target.checked,was=tab.value;
 try{await saveAgentPreferences({[key]:value});toast(t('settingsSaved'));}catch(e){tab.value=was;event.target.checked=was;f7.dialog.alert(e.message||t('settingsFailed'));}
}
// The direct link: off ends every one open now; pages go on the usual way.
async function setDirectLink(event){
 const value=event.target.checked,was=directLink.value;directLink.value=value;
 try{await saveAgentPreferences({directLink:value});toast(t('settingsSaved'));}catch(e){directLink.value=was;event.target.checked=was;f7.dialog.alert(e.message||t('settingsFailed'));}
}
// Command agents: switched off, or on another program, what runs now is ended (agentStore.js).
async function saveCommandAgent(patch,event){
 try{const r=await saveAgentPreferences({commandAgent:patch});if(r?.commandLeft)f7.dialog.alert(ct('設定已儲存，但這些 Agent 沒能停止，請在清單上暫停它們：')+r.commandLeft.map(n=>String(n).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]))).join('、'));else toast(t('settingsSaved'));}
 // Another admin may have changed it meanwhile: shown as it is now.
 catch(e){await loadAgentPreferences().catch(()=>{});if(event)event.target.checked=commandAgent.value.enabled;f7.dialog.alert(ct(e.message)||t('settingsFailed'));}
}
function editCommandProgram(){
 f7.dialog.prompt(ct('程式的完整路徑，不含參數。訊息從標準輸入交給它，它印出來的就是回覆；寫法見 docs/COMMAND-AGENTS.md。'),ct('指令型 Agent 的程式'),value=>{const program=String(value||'').trim();if(program)approveProgram(program,ct('指令型 Agent 的程式'));else saveCommandAgent({program});},()=>{},commandAgent.value.program);
}
// Naming the same program again is what approves what is in it now.
function confirmCommandProgram(){approveProgram(commandAgent.value.program,ct('需要重新確認程式'));}
// Before every yes to a program: that it runs as a copy in another place, and what that changes for it.
function approveProgram(program,title){
 f7.dialog.create({title,cssClass:'command-approve',destroyOnClose:true,
  text:escapeHtml(ct('請先確認這支程式和它的直譯器現在的內容沒問題。按「確定」就是同意執行現在的內容；之後再變，要再確認一次：')+'\n'+program+'\n\n'+ct('每次執行的是核准過的複本，放在 CC Agent 的資料資料夾裡，程式旁邊的東西在那裡都是連結。在那裡搜尋可能漏掉檔案，卻仍然回報成功；改寫連結指到的檔案，會改到原本的檔案。搜尋、git、共用的鎖和要長久保存的檔案，請讓程式改用環境變數 CC_AGENT_PROGRAM_DIR 裡的路徑，那是它原本的資料夾。執行後留在複本旁邊的檔案會移到 CC Agent 資料資料夾裡的 command-kept，不會自動刪除，要由管理員清理，否則會一直占用磁碟。維護程式的工具請避開 CC Agent 的資料資料夾，也不要把兩者放在同一個資料夾裡一起換掉。範例見 docs/COMMAND-AGENTS.zh-TW.md。')),
  buttons:[{text:ct('取消')},{text:ct('確定'),strong:true,onClick:()=>saveCommandAgent({program})}]}).open();
}
// Around the program, for one that loads more than what is beside or beneath it: no agent may write in it.
function editCommandFolder(){
 f7.dialog.prompt(ct('程式會載入自己資料夾以外的檔案時，請填入包含這些檔案和程式的資料夾，要填完整路徑。Agent 不能寫入這個資料夾和它底下的地方。留白就是程式所在的資料夾。'),ct('程式的專案資料夾'),value=>saveCommandAgent({folder:String(value||'').trim()}),()=>{},commandAgent.value.folder||'');
}
// Stay awake with the lid closed: the Mac's pmset disablesleep, read and set by the service.
const macSleep=ref(null),macSleepBusy=ref(false);
async function loadMacSleep(){if(!isAdmin.value)return;try{macSleep.value=await api('/mac-sleep');}catch{macSleep.value=null;}}
onMounted(loadMacSleep);
async function setMacSleep(event){
 const value=event.target.checked;macSleepBusy.value=true;
 try{macSleep.value=await api('/mac-sleep',{method:'PUT',body:JSON.stringify({on:value})});toast(value?ct('已開啟：蓋上螢幕也不會睡眠'):ct('已關閉：蓋上螢幕會照常睡眠'));}
 catch(e){event.target.checked=!value;f7.dialog.alert(e.code==='not-allowed'?ct('還沒加權限設定，請先照「設定方式」加上。'):ct('Mac 沒有套用這個設定。'));await loadMacSleep();}
 finally{macSleepBusy.value=false;}
}
const macSleepFooter=computed(()=>{
 const m=macSleep.value;if(!m)return '';
 if(!m.allowed)return ct('要先在這台 Mac 加一條權限設定，才能從這裡切換。');
 return ct('開著時蓋上螢幕，電腦、網路和 agent 都照常運作；放進背包會發燙、耗電，用完記得關。')+' '+(m.on===null?ct('目前狀態讀不到'):m.on?ct('目前：開'):ct('目前：關'));
});
function openMacSleepSetup(){
 const m=macSleep.value||{};const pre=v=>'<pre style="white-space:pre-wrap;word-break:break-all;user-select:all;-webkit-user-select:all;font-size:12px;text-align:left;margin:6px 0;padding:8px 10px;border-radius:8px;background:rgba(127,127,127,.18)">'+escapeHtml(v)+'</pre>';
 const html='<div style="text-align:left">'+escapeHtml(ct('在這台 Mac 打開終端機，貼上下面這行，輸入你的登入密碼。它只允許你這個帳號不用密碼執行「pmset -a disablesleep 1」和「0」這兩條指令，其他 sudo 不受影響。'))+pre(m.install||'')+escapeHtml(ct('要撤銷時執行：'))+pre(m.uninstall||'')+'</div>';
 f7.dialog.create({title:ct('蓋上螢幕不睡眠'),cssClass:'mac-sleep-dialog',text:html,verticalButtons:true,buttons:[
  {text:ct('複製指令'),close:false,onClick:async()=>{try{await navigator.clipboard.writeText(m.install||'');toast(ct('已複製'));}catch{f7.dialog.alert(m.install||'');}}},
  {text:ct('重新檢查'),onClick:async()=>{await loadMacSleep();toast(macSleep.value?.allowed?ct('已可以切換'):ct('還沒加權限設定'));}},
  {text:ct('關閉'),bold:true}]}).open();
}
const directNow=ref(directState());let stopDirectWatch=null;
onMounted(()=>{stopDirectWatch=onDirectState(s=>{directNow.value=s;});});
onUnmounted(()=>stopDirectWatch?.());
const directLinkFooter=computed(()=>{
 const base=ct('網路允許時，頁面和這台電腦直接連線，不經過通道；手機網路通常連不上，會自動走原本的路。');
 if(!directLink.value)return base;
 const now=directNow.value==='open'?ct('這個頁面：直連中'):directNow.value==='connecting'?ct('這個頁面：連線中'):ct('這個頁面：走原本的路');
 return base+' '+now;
});
const avatarsLabel=on=>on?ct('顯示'):ct('不顯示');
const terminalThemeLabel=v=>v==='cc-agent'?ct('CC Agent 配色'):ct('跟隨電腦');
const openViewLabel=v=>v==='terminal'?ct('終端機'):ct('聊天室');
// The wrap-up check: its switch, its wait, and its words in a dialog with room for
// several lines (empty goes back to the built-in ones).
const WRAP_UP_MINUTES=[5,10,15,30,60];
async function saveWrapUp(patch){
  const previous=wrapUp.value;
  wrapUp.value={...previous,...patch};
  try{await saveAgentPreferences({wrapUp:patch});toast(t('settingsSaved'));}
  catch(e){wrapUp.value=previous;f7.dialog.alert(e.message||t('settingsFailed'));}
}
function editSubagentDefault(){
  if(!isAdmin.value)return;
  editSubagents({title:ct('子代理模型與 Effort'),text:ct('完整權限的 Claude agent 啟動的子代理用這裡的模型和 Effort；個別 agent 可以在 Agent Profile 另外設定。改了要等 agent 重新啟動才生效。'),value:subagents.value,
    save:async next=>{
      const r=await saveAgentPreferences({subagents:next});toast(t('settingsSaved'));
      // The running agents following it take it when they start again: now, or later.
      offerApply(ct('子代理模型與 Effort'),r?.subagentPending||[],'/preferences/subagents-apply');
    }});
}
// The running agents following an admin page setting that start with it only when they
// start again: listed, and restarted only on "apply now".
function offerApply(title,pending,endpoint){
  if(pending.length)setTimeout(()=>f7.dialog.create({title,
    text:pending.length+' '+ct('個 agent 要重新啟動才會套用：')+listJoin(pending.map(a=>escapeHtml(a.title)+(a.busy?ct('（工作中）'):'')))+'<br><br>'+ct('現在套用：閒著的馬上重新啟動，工作中的等這次回覆結束；稍後：各自下次啟動時套用。'),
    buttons:[{text:ct('稍後')},{text:ct('現在套用'),strong:true,onClick:async()=>{try{const n=await api(endpoint,{method:'POST',body:JSON.stringify({ids:pending.map(a=>a.id)})});toast(labelled(ct('已套用'),resultsJoin([ct('已重新啟動')+' '+(n.now||0),ct('回覆結束後')+' '+(n['after-reply']||0)])));}catch(e){f7.dialog.alert(e.message);}}}],destroyOnClose:true}).open(),350);
}
// When every agent's Claude Code compacts unless it has its own (issue #12).
async function saveAutoCompact(value){
  const next=value==='default'?null:Number(value);
  if(next===autoCompact.value)return;
  try{const r=await saveAgentPreferences({autoCompact:next});toast(t('settingsSaved'));offerApply(ct('自動壓縮時機'),r?.autoCompactPending||[],'/preferences/auto-compact-apply');}
  catch(e){f7.dialog.alert(e.message||t('settingsFailed'));}
}
// The handoff settings, one row each.
async function saveHandoff(patch,event){
  try{await saveAgentPreferences({handoff:patch});toast(t('settingsSaved'));}
  catch(e){if(event?.target)event.target.checked=handoff.value.ask;f7.dialog.alert(e.message||t('settingsFailed'));}
}
function editHandoffRecent(){
  if(!isAdmin.value)return;
  const max=handoff.value.max||50;
  f7.dialog.prompt(ct('接續時帶入最近幾則訊息？')+'（0～'+max+'）',ct('接續時帶入訊息'),value=>{
    const text=String(value??'').trim(),recent=Number(text);
    if(!/^\d+$/.test(text)||recent>max){f7.dialog.alert(ct('請輸入 0 到 ')+max,ct('接續時帶入訊息'));return;}
    saveHandoff({recent});
  },()=>{},String(handoff.value.recent));
}
function editWrapUpText(){
  if(!isAdmin.value)return;
  const dialog=f7.dialog.create({title:ct('收尾檢查內容'),text:ct('送給 Agent 的檢查內容；留空會用回內建的內容。'),cssClass:'wrap-up-dialog',
    content:'<div class="dialog-input-field input"><textarea class="dialog-input" rows="12"></textarea></div>',
    buttons:[{text:ct('取消')},{text:ct('保存'),strong:true,onClick:d=>saveWrapUp({text:String(d.$el.find('textarea').val()||'')}).then(()=>loadAgentPreferences().catch(()=>{}))}],
    destroyOnClose:true});
  dialog.open();
  dialog.$el.find('textarea').val(wrapUp.value.text);
}
onMounted(loadCompactPolicy);onMounted(loadAdminCounts);
watch(()=>[currentUser.value?.id,currentUser.value?.role],loadCompactPolicy);

// anchored dropdown state (compact / retention share one instance)
const dropdownOpen = ref(false);
const dropdownPoint = ref({ clientX: 0, clientY: 0 });
const dropdownKind = ref('compact');
const dropdownItems = computed(() => {
  if(dropdownKind.value==='wrapUp')return [...new Set([...WRAP_UP_MINUTES,wrapUp.value.minutes])].sort((a,b)=>a-b).map(n=>({value:String(n),label:n+' '+ct('分鐘')}));
  if(dropdownKind.value==='lazy')return [{value:'now',label:ct('立即啟動')},{value:'lazy',label:ct('等第一則訊息')}];
  if(dropdownKind.value==='openView')return ['chat','terminal'].map(v=>({value:v,label:openViewLabel(v)}));
  if(dropdownKind.value==='agentAvatars')return [true,false].map(on=>({value:on?'show':'hide',label:avatarsLabel(on)}));
  if(dropdownKind.value==='terminalTheme')return ['computer','cc-agent'].map(v=>({value:v,label:terminalThemeLabel(v)}));
  if(dropdownKind.value==='autoCompact')return [{value:'default',label:autoCompactLabel(null)},...autoCompactPresets.value.map(n=>({value:String(n),label:autoCompactLabel(n)}))];
  if(dropdownKind.value==='retention')return [{value:'never',label:retentionLabel(null)},...RETENTION_CHOICES.map(d=>({value:String(d),label:retentionLabel(d)}))];
  if(dropdownKind.value==='uploadMax')return [...uploadChoicesMb.value].sort((a,b)=>b-a).map(n=>({value:String(n),label:uploadMaxLabel(n)}));
  if(dropdownKind.value==='checklistRetention')return [{value:'never',label:checklistRetentionLabel(null)},...CHECKLIST_RETENTION_CHOICES.map(d=>({value:String(d),label:checklistRetentionLabel(d)}))];
  return [...Array.from({length:10},(_,i)=>({value:String(i+1),label:compactCount(i+1)})),{value:'0',label:compactPolicy(0)}];
});
const dropdownSelected = computed(() => {
  if(dropdownKind.value==='wrapUp')return String(wrapUp.value.minutes);
  if(dropdownKind.value==='lazy')return handoff.value.lazy?'lazy':'now';
  if(dropdownKind.value==='openView')return openView.value;
  if(dropdownKind.value==='agentAvatars')return agentAvatars.value?'show':'hide';
  if(dropdownKind.value==='terminalTheme')return terminalTheme.value;
  if(dropdownKind.value==='autoCompact')return autoCompact.value?String(autoCompact.value):'default';
  if(dropdownKind.value==='retention')return archiveRetentionDays.value===null?'never':String(archiveRetentionDays.value);
  if(dropdownKind.value==='uploadMax')return String(uploadMaxMb.value);
  if(dropdownKind.value==='checklistRetention')return checklistRetentionDays.value===null?'never':String(checklistRetentionDays.value);
  return String(compactThreshold.value);
});

function openDropdown(kind, event) {
  if(!isAdmin.value)return;
  dropdownKind.value = kind;
  dropdownPoint.value = { clientX: event?.clientX ?? 0, clientY: event?.clientY ?? 0 };
  dropdownOpen.value = true;
}

// Deleted agents are kept until restored unless an admin sets a number of days. Shortening it says first which deleted agents
// the next sweep, within six hours, would purge for good.
const RETENTION_CHOICES=[7,14,30,60,90,180,365];
const retentionLabel=days=>days?days+' '+ct('天後永久刪除'):ct('不刪除');
const ask=(text,title)=>new Promise(done=>f7.dialog.confirm(text,title,()=>done(true),()=>done(false)));
async function saveRetention(value){
 const days=value==='never'?null:Number(value);
 if(days===archiveRetentionDays.value)return;
 try{
  if(days!==null){
   const {agents:deleted=[]}=await api('/archived-agents');
   const due=deleted.filter(a=>!a.keep&&Date.parse(a.archivedAt)<=Date.now()-days*86400000);
   if(due.length&&!await ask(listJoin(due.map(a=>a.title))+'\n'+ct('這些已刪除的 Agent 超過天數，6 小時內會被永久刪除，在平台上建立的連 session 一起清掉。'),retentionLabel(days)))return;
  }
  await saveAgentPreferences({archiveRetentionDays:days});toast(t('settingsSaved'));
 }catch(e){f7.dialog.alert(e.message);}
}
// Finished checklists: kept (the default) or removed this many days after their last change.
const CHECKLIST_RETENTION_CHOICES=[1,3,7,14,30];
const uploadMaxLabel=mb=>mb>=1024?(mb/1024)+' GB':mb+' MB';
const checklistRetentionLabel=days=>days?days+' '+ct('天'):ct('不刪除');
async function saveChecklistRetention(value){
 const days=value==='never'?null:Number(value);
 if(days===checklistRetentionDays.value)return;
 try{await saveAgentPreferences({checklistRetentionDays:days});toast(t('settingsSaved'));}catch(e){f7.dialog.alert(e.message);}
}
async function onDropdownSelect(value) {
  if(!isAdmin.value)return;
  if(dropdownKind.value==='wrapUp'){await saveWrapUp({minutes:Number(value)});return;}
  if(dropdownKind.value==='retention'){await saveRetention(value);return;}
  if(dropdownKind.value==='checklistRetention'){await saveChecklistRetention(value);return;}
  if(dropdownKind.value==='uploadMax'){const mb=Number(value);if(mb===uploadMaxMb.value)return;try{await saveAgentPreferences({uploadMaxMb:mb});toast(t('settingsSaved'));}catch(e){f7.dialog.alert(e.message);}return;}
  if(dropdownKind.value==='lazy'){await saveHandoff({lazy:value==='lazy'});return;}
  if(dropdownKind.value==='agentAvatars'){const on=value==='show';if(on===agentAvatars.value)return;const was=agentAvatars.value;agentAvatars.value=on;try{await saveAgentPreferences({agentAvatars:on});toast(t('settingsSaved'));}catch(e){agentAvatars.value=was;f7.dialog.alert(e.message||t('settingsFailed'));}return;}
  if(dropdownKind.value==='terminalTheme'){if(value===terminalTheme.value)return;const was=terminalTheme.value;terminalTheme.value=value;try{await saveAgentPreferences({terminalTheme:value});toast(t('settingsSaved'));}catch(e){terminalTheme.value=was;f7.dialog.alert(e.message||t('settingsFailed'));}return;}
  if(dropdownKind.value==='openView'){if(value===openView.value)return;const was=openView.value;openView.value=value;try{await saveAgentPreferences({openView:value});toast(t('settingsSaved'));}catch(e){openView.value=was;f7.dialog.alert(e.message||t('settingsFailed'));}return;}
  if(dropdownKind.value==='autoCompact'){await saveAutoCompact(value);return;}
  try{await saveAgentPreferences({compactThreshold:Number(value)});toast(t('settingsSaved'));}catch(e){f7.dialog.alert(e.message);}
}

function goSecurity() {
  f7.views.get('#view-admin').router.navigate('/security/');
}

function goPeerLink() {
  f7.views.get('#view-admin').router.navigate('/peer-link/');
}

function goReports() {
  f7.views.get('#view-admin').router.navigate('/access-reports/');
}
function goNavButtons(){f7.views.get('#view-admin').router.navigate('/nav-buttons/');}
function goDiagnostics() {
  f7.views.get('#view-admin').router.navigate('/diagnostic-reports/');
}

function goRoles() {
  f7.views.get('#view-admin').router.navigate('/roles/');
}

function goUsageStats() {
  f7.views.get('#view-admin').router.navigate('/usage-stats/');
}

function goTemplates() {
  f7.views.get('#view-admin').router.navigate('/agent-templates/');
}

function goUsers() {
  f7.views.get('#view-admin').router.navigate('/users/');
}


</script>

<style scoped>
/* Toggle rows are plain (non-link) list items, so without this their titles
   are text-selectable while link rows are not, visually inconsistent. */
.cc-settings-list {
  user-select: none;
  -webkit-user-select: none;
}
/* A long path breaks where it must. */
.command-program :deep(.item-footer) {
  white-space: normal;
  overflow-wrap: anywhere;
}
/* The empty bar is a grey that shows on a light page as well as a dark one. */
.admin-usage {
  --usage-track: rgba(120, 120, 128, .24);
}
</style>
