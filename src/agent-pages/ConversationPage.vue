<template>
 <f7-page  name="conversation" @page:beforeout="cancelOpening" @dragover.prevent="dragOver" @drop.prevent="dropAt" @paste="!agentLocked&&pasteFiles($event)" @page:afterin="enterConversation" class="chat-page" :data-chat="[progressInBar?'has-progress':'','switchless',inspectorVisible?'inspector-open':'',profilePanelVisible?'profile-open':'',inspectorVisible||profilePanelVisible||checklistPanelVisible||filesPanelVisible||usagePanelVisible?'side-open':'',sideIn?'side-in':'',terminalSide?'terminal-side':'',terminalSide&&chatHidden?'terminal-full':''].filter(Boolean).join(' ')" :style="terminalSide?{'--terminal-width':terminalWidthCss}:null" :page-content="false" :with-subnavbar="showSubnavbar"><div v-if="listDetailActive&&!embedded" class="list-column-divider" role="separator" aria-orientation="vertical" :aria-label="ct('拖曳調整清單寬度')" :title="ct('拖曳調整清單寬度，按兩下恢復')" @pointerdown.stop="startListColumnResize" @dblclick="resetListColumn" @mousedown.stop @touchstart.stop/>
  <f7-navbar><f7-nav-left><f7-link v-if="!embedded" class="back" icon-only :data-animate="listDetailActive?'false':null" :aria-label="ct('返回對話清單')" @click="toList"><i class="icon icon-back"/></f7-link></f7-nav-left><f7-nav-title sliding><span v-if="detail" class="nav-presence" :class="presence" role="img" :aria-label="ct(presence==='working'?'Agent 正在處理':presence==='online'?'Agent 在線':'Agent 離線')" :title="ct(presence==='working'?'Agent 正在處理':presence==='online'?'Agent 在線':'Agent 離線')"/><span class="nav-agent-name">{{detail?.title||'Chat'}}</span></f7-nav-title><f7-nav-right><!-- On a phone one button opens the rest as a menu, so a long name still shows; a computer keeps them in a row. -->
<template v-if="!wideScreen&&!embedded&&detail"><template v-for="key in phoneShown" :key="key"><ContextRing v-if="key==='usage'" :usage="detail.contextUsage" :on="usagePanelVisible" @toggle="toggleUsage"/><f7-link v-else-if="key==='checklist'" icon-only icon-f7="checkmark_square" class="checklist-open" :aria-label="ct('待辦事項')" @click="toggleChecklist"/><f7-link v-else-if="key==='search'" icon-only icon-f7="search" class="conversation-search-open" :aria-label="ct('搜尋對話')" @click="toggleSearch"/><f7-link v-else-if="key==='files'" icon-only icon-f7="folder" class="files-open" :aria-label="ct('檔案清單')" @click="toggleFiles"/><f7-link v-else-if="key==='terminal'" icon-only class="view-toggle" :icon-f7="terminalOpen?'bubble_left_bubble_right':'chevron_left_slash_chevron_right'" :aria-label="terminalOpen?ct('回到聊天室'):ct('開啟 Claude 終端機')" :aria-pressed="String(terminalOpen)" @click="toggleTerminal"/><f7-link v-else-if="key==='profile'" icon-only icon-f7="info" :aria-label="'Agent Profile'" @click="openProfile()"/></template><f7-link v-if="phoneRest.length" icon-only icon-f7="ellipsis" class="conversation-more" :aria-label="ct('更多')" @click="openMore"/></template><template v-else><ContextRing :style="{order:navPlace('usage')}" v-if="!embedded&&detail?.contextUsage&&navShown('usage')" v-tip="ct('用量統計')" :usage="detail.contextUsage" :on="usagePanelVisible" @toggle="toggleUsage"/><f7-link :style="{order:navPlace('checklist')}" v-if="!embedded&&detail&&navShown('checklist')" icon-only icon-f7="checkmark_square" class="checklist-open" :class="{'inspector-on':checklistPanelVisible}" :aria-pressed="String(checklistOpen)" :aria-label="ct('待辦事項')" v-tip="ct('待辦事項')" @click="toggleChecklist"/><f7-link :style="{order:navPlace('files')}" v-if="!embedded&&detail&&navShown('files')" icon-only icon-f7="folder" class="files-open" :class="{'inspector-on':filesPanelVisible}" :aria-pressed="String(filesOpen)" :aria-label="ct('檔案清單')" v-tip="ct('檔案清單')" @click="toggleFiles"/><f7-link :style="{order:navPlace('search')}" v-if="!embedded&&navShown('search')" icon-only icon-f7="search" class="conversation-search-open" :class="{'inspector-on':searchPanelVisible}" :aria-pressed="String(searchPanelVisible)" :aria-label="ct('搜尋對話')" v-tip="ct('搜尋對話')" @click="toggleSearch"/><f7-link :style="{order:navPlace('terminal')}" v-if="showTerminalSwitch" icon-only class="view-toggle" :icon-f7="terminalOpen?'bubble_left_bubble_right':'chevron_left_slash_chevron_right'" :aria-label="terminalOpen?ct('回到聊天室'):ct('開啟 Claude 終端機')" v-tip="terminalOpen?ct('回到聊天室'):ct('開啟 Claude 終端機')" :aria-pressed="String(terminalOpen)" @click="toggleTerminal"/><f7-link :style="{order:navPlace('transcript')}" v-if="showInspectorButton&&!embedded" icon-only icon-f7="ant" class="ant-icon" :class="{'inspector-on':inspectorOpen}" :aria-label="ct('Transcript 檢視')" v-tip="ct('Transcript 檢視')" :aria-pressed="String(inspectorOpen)" :disabled="agentLocked" @click="!agentLocked&&toggleInspector()"/><f7-link :style="{order:navPlace('profile')}" v-if="!embedded&&navShown('profile')" icon-only icon-f7="info" :aria-label="'Agent Profile'" v-tip="'Agent Profile'" :class="{'inspector-on':profilePanelVisible}" :aria-pressed="wideScreen&&!terminalOpen?String(profilePanelVisible):undefined" @click="openProfile()"/></template></f7-nav-right><f7-subnavbar v-if="showSubnavbar" class="view-switch" :inert="agentLocked"><div class="subnavbar-stack"><div v-if="progressInBar" class="agent-progress"><f7-preloader :size="14"/><span role="status" aria-live="polite" :title="progressInBar">{{progressInBar}}</span><button v-if="canInterrupt" type="button" class="interrupt-turn" :disabled="interrupting" :aria-label="ct('中斷這一輪')" :title="ct('中斷這一輪')" @click="interruptTurn"><i class="icon f7-icons">stop_fill</i></button></div></div></f7-subnavbar></f7-navbar><GlassDropdown :open="moreOpen" :point="morePoint" :items="moreItems" @close="moreOpen=false" @select="pickMore"/>
  <ChatComposer :highlights="mention.current.value.map(m=>'@'+m.title)" :key="detail?.id" :inert="agentLocked" v-if="detail&&(!terminalOpen||terminalSide&&!chatHidden)" v-model:value="draft" :placeholder="ct('輸入訊息…')" :reply="replyDraft" :status="sendStatus" @cancel-reply="cancelReply" @keydown="composerKeydown"><template #inner-start><f7-link v-if="detail.mode!=='command'" icon-only icon-f7="plus" :aria-label="ct('加入附件')" :class="{disabled:busy}" @click="chooseFiles"/></template><template #before-inner><div v-if="files.length" class="attachment-drafts" :aria-label="ct('附件')"><DraftPictures :files="files" :removable="!sendStatus" :disabled="busy" @open="previewFile=$event" @remove="removeFile"/><div v-if="!files.every(isDraftPicture)" class="attachment-draft-files"><template v-for="file in files" :key="file.key"><div v-if="!isDraftPicture(file)" class="attachment-chip" :class="{'draft-failed':file.state==='failed'}"><a class="attachment-draft-open" href="#" :title="file.name" @click.prevent="previewFile=previewDraft(file)"><span>{{file.name}} <small>{{file.size<1024?file.size+' B':(file.size/1024).toFixed(1)+' KB'}}</small></span></a><DraftUploadState :item="file"/><f7-link v-if="!sendStatus" icon-only icon-f7="xmark_circle_fill" :aria-label="ct('移除附件')+' '+file.name" :class="{disabled:busy}" @click="removeFile(file.key)"/></div></template></div></div></template><template #inner-end><f7-link v-if="sendStatus" icon-only class="disabled composer-sending" aria-disabled="true" :aria-label="sendStatus"><SpinnerIcon/></f7-link><f7-link v-else icon-only icon-f7="arrow_up" :class="{disabled:!canSend}" :aria-disabled="!canSend" :aria-label="ct('送出訊息')" @click="send"/></template></ChatComposer>
  <input ref="fileInput" type="file" multiple hidden @change="pickFiles"/>
  <div :inert="agentLocked&&!(terminalOpen&&!terminalSide)" ref="scroll" class="page-content messages-content" @scroll.passive="onMessagesScroll" @wheel.passive="onHistoryWheel" @touchstart.passive="onHistoryTouchStart" @touchmove.passive="onHistoryTouchMove" @touchend.passive="onHistoryTouchEnd" @touchcancel="onHistoryTouchCancel" :class="{'terminal-content':terminalOpen&&!terminalSide&&user?.role==='admin','paging-back':pagingBack}">
   <f7-block v-if="error||agentOperationError" role="alert">{{ct(agentOperationError||error)}}</f7-block>
   <template v-if="detail">
    <TerminalTabs v-if="terminalOpen&&!terminalSide&&user.role==='admin'" ref="terminalPane" :accept-files="terminalTakes" @files="filesToTerminal" :key="detail.sessionId" :conversation-id="detail.id" :avatar="agentAvatar" :agent-state="detail.phase==='busy'&&presence==='online'?'working':presence"/>
    <template v-else>
     <f7-block v-if="detail.lastError">{{detail.lastError}}<f7-button @click="action('restart')">{{ct('重新連線')}}</f7-button></f7-block>
     <f7-block v-for="permission in detail.permissions||[]" :key="permission.request_id"><p>{{permission.description}}</p><pre>{{permission.input_preview}}</pre><f7-button @click="action('permission',{request_id:permission.request_id,generation:permission.generation,behavior:'allow'})">{{ct('允許這一次')}}</f7-button><f7-button @click="action('permission',{request_id:permission.request_id,generation:permission.generation,behavior:'deny'})">{{ct('拒絕')}}</f7-button></f7-block>
     <MessageList @jump-missing="id=>showMessage(selected,id)" replyable :peer-targets="detail.peerLink?.targets||[]" :messages="detail.messages" :waiting-now="detail.waitingNow||[]" :conversation-id="detail.id" :has-older="detail.hasOlder" :older-busy="olderBusy" :avatar="agentAvatar" :agent-name="detail.title"
      :inspectable="inspectorVisible" :inspect-id="inspectId" :found-id="foundMessage"
      :empty-text="ct('說明你的目標、背景，或想釐清的問題。')" @load-older="loadOlder()" @inspect="inspect" @preview="previewFile=$event" @open-peer="select($event)" @open-group="openGroup($event)" @reply="startReply"/>
     <TerminalPromptCard v-if="detail.terminalPrompt&&user?.role==='admin'" :key="detail.terminalPrompt.key" :prompt="detail.terminalPrompt" :send="body=>action('terminal-choice',body)" :can-open="showTerminalSwitch" @open-terminal="terminalOpen=true"/>


    </template>
   </template>
  </div>
  <SlashMenu v-if="detail&&slash.items.value.length&&(!terminalOpen||terminalSide&&!chatHidden)" :items="slash.items.value" :active="slash.active.value" @hover="slash.active.value=$event" @pick="slash.complete"/>
  <MentionMenu v-if="detail&&!slash.items.value.length&&mention.items.value.length&&(!terminalOpen||terminalSide&&!chatHidden)" :items="mention.items.value" :active="mention.active.value" @hover="mention.active.value=$event" @pick="pickMention"/>
  <f7-link v-if="detail&&(!terminalOpen||terminalSide&&!chatHidden)&&!atBottom" class="to-latest" icon-only icon-f7="chevron_down" :aria-label="ct('回到最新')" @click="toLatest()"/>
  <!-- The shield covers the conversation only: the terminal and Agent Profile stay
       open beside it, or instead of it, while the agent is busy compacting or
       starting. -->
  <FileDropOverlay :show="fileDragging" :name="detail?.title" :count="fileDragCount" :split="terminalSplit" :over="fileDragTarget" :terminal-ok="terminalTakes"/>
  <div v-if="agentLocked&&(!terminalOpen||terminalSide&&!chatHidden)" class="agent-operation-overlay" role="status" aria-live="polite" aria-busy="true">
   <!-- Spinner or bar first, then what is happening and for how long, all centred, so the
        spinner no longer sits low between the lines. -->
   <div class="dialog agent-operation-card"><div class="dialog-inner">
    <div v-if="agentOperationPercent!==null" class="operation-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="agentOperationPercent"><div class="operation-progress-track"><div class="operation-progress-fill" :style="{width:agentOperationPercent+'%'}"/></div><span>{{agentOperationPercent}}%</span></div>
    <f7-preloader v-else class="operation-spinner" :size="32"/>
    <div class="dialog-title">{{agentOperationTitle}}</div>
    <OperationSteps v-if="agentOperationSteps.length" class="dialog-text operation-steps" :steps="agentOperationSteps"/>
   </div></div>
  </div>
  <TranscriptInspector v-if="inspectorVisible" :data="inspectData" :busy="inspectBusy" :error="inspectError" :agent="detail" @close="toggleInspector" @back="clearInspection"/>
  <!-- Agent Profile beside the conversation on a desktop width; the popup elsewhere. -->
  <!-- The terminal beside the conversation on a desktop, with a divider to set their
       widths; on a phone it takes the page instead. -->
  <aside v-if="terminalSide&&user?.role==='admin'&&detail" class="terminal-column" :aria-label="ct('Claude 終端機')"><div class="terminal-divider" role="separator" aria-orientation="vertical" :aria-label="ct('拖曳調整聊天室與終端機寬度')" :title="ct('拖曳調整聊天室與終端機寬度，按兩下恢復')" @pointerdown.stop="startTerminalResize" @dblclick="resetTerminalWidth" @mousedown.stop @touchstart.stop/><TerminalTabs ref="terminalPane" :accept-files="terminalTakes" @files="filesToTerminal" :key="detail.sessionId" :conversation-id="detail.id" :avatar="agentAvatar" :agent-state="detail.phase==='busy'&&presence==='online'?'working':presence"/></aside>
  <aside v-if="searchPanelVisible" class="profile-panel search-panel" :aria-label="ct('搜尋對話')">
   <header class="pp-head"><f7-link icon-only icon-f7="xmark" :aria-label="ct('關閉搜尋')" @click="searchOpen=false"/><div class="pp-title">{{ct('搜尋對話')}}</div><span class="pp-spacer"/></header>
   <div class="pp-body">
    <f7-list inset><f7-list-input v-model:value="searchText" type="search" :placeholder="ct('搜尋聊天記錄')" :aria-label="ct('搜尋聊天記錄')" class="message-search-input"/></f7-list>
    <!-- The column stays open on a pick, so the next result is one click away. -->
    <MessageSearchResults :query="searchText" :conversation-id="selected" @pick="hit=>showMessage(hit.conversationId,hit.messageId)"/>
   </div>
  </aside>
  <aside v-if="usagePanelVisible" class="profile-panel usage-panel" :aria-label="ct('用量統計')">
   <header class="pp-head"><f7-link icon-only icon-f7="xmark" :aria-label="ct('關閉用量')" @click="usageOpen=false"/><div class="pp-title">{{ct('用量統計')}}</div><f7-link icon-only icon-f7="arrow_clockwise" class="usage-refresh" :class="{spinning:usageRefreshing}" :aria-label="ct('重新整理用量')" :title="ct('重新整理用量')" @click="refreshUsage"/></header>
   <div class="pp-body"><ContextUsagePanel :usage="detail.contextUsage" :agent="detail"/></div>
  </aside>
  <aside v-if="checklistPanelVisible" class="profile-panel checklist-panel" :aria-label="ct('待辦事項')">
   <header class="pp-head"><f7-link icon-only icon-f7="xmark" :aria-label="ct('關閉待辦事項')" @click="checklistOpen=false"/><div class="pp-title">{{ct('待辦事項')}}</div><f7-link icon-only icon-f7="plus" class="checklist-new" :aria-label="ct('新增清單')" @click="newChecklist"/></header>
   <div class="pp-body"><ChecklistPanel :key="detail.id"/></div>
  </aside>
  <!-- The conversation's files (FilesPanel.vue). -->
  <aside v-if="filesPanelVisible" class="profile-panel files-panel" :aria-label="ct('檔案清單')">
   <header class="pp-head"><f7-link icon-only icon-f7="xmark" :aria-label="ct('關閉檔案清單')" @click="filesOpen=false"/><div class="pp-title">{{ct('檔案清單')}}</div><span class="pp-spacer"/></header>
   <div class="pp-body"><FilesPanel :key="detail.id"/></div>
  </aside>
  <aside v-if="profilePanelVisible" class="profile-panel" aria-label="Agent Profile">
   <!-- Laid out as the popup's navbar: close at the left, the title, save at the right. It stays put; only the fields below scroll. -->
   <header class="pp-head"><f7-link icon-only icon-f7="xmark" :aria-label="ct('關閉 Agent Profile')" @click="closeProfile()"/><div class="pp-title">Agent Profile</div><f7-link v-if="manages(detail)" icon-only icon-f7="floppy_disk" class="profile-save" :class="{disabled:profileSaving||!profileDirty||!profileDraft?.title?.trim()}" :aria-label="ct('保存 Agent Profile')" @click="!profileSaving&&profileDirty&&profileDraft?.title?.trim()&&saveProfile()"/><span v-else class="pp-spacer"/></header>
   <div class="pp-body"><AgentProfilePanel :key="detail.id"/></div>
  </aside>
  <!-- Teleported out of the page: this popup carries its own f7-view and f7-page,
       so rendering it here would give #view-chat a second .page-current for the
       whole life of the conversation, and everything that looks up "the current
       page" would then depend on document order. -->
  <Teleport to=".framework7-root">
   <AttachmentPreview :file="previewFile" :conversation-id="detail?.id" @close="previewFile=null" @change="previewFile=$event"/>
  </Teleport>
 </f7-page>

</template>
<script>
import {bindConversationComposer} from "../js/conversationComposer.js";
import {bindKeyboardTrace} from "../js/keyboardDiagnostics.js";
import ChatComposer from "../components/ChatComposer.vue";import OperationSteps from "../components/OperationSteps.vue";import DraftUploadState from "../components/DraftUploadState.vue";import DraftPictures from "../components/DraftPictures.vue";import {isDraftPicture} from "../js/pictureFiles.js";
import AttachmentPreview from "../components/AttachmentPreview.vue";
import MessageList from "../components/MessageList.vue";
import TranscriptInspector from "../components/TranscriptInspector.vue";
import AgentProfilePanel from "../components/AgentProfilePanel.vue";import MessageSearchResults from "../components/MessageSearchResults.vue";
import SlashMenu from "../components/SlashMenu.vue";
import GlassDropdown from "../components/GlassDropdown.vue";
import MentionMenu from "../components/MentionMenu.vue";
import ChecklistPanel,{askNewChecklist} from "../components/ChecklistPanel.vue";import FilesPanel from "../components/FilesPanel.vue";import ContextRing from "../components/ContextRing.vue";import ContextUsagePanel from "../components/ContextUsagePanel.vue";import FileDropOverlay from "../components/FileDropOverlay.vue";import {useFileDrag} from "../js/fileDrag.js";import {dropTarget,typedPaths,pastedName} from "../js/terminalDrop.js";import {api} from "../js/api.js";import {uploadInParts,formatBytes} from "../js/uploadParts.js";import {f7} from "framework7-vue";import TerminalPromptCard from "../components/TerminalPromptCard.vue";import {ref,computed,inject,watch,nextTick,Teleport,TransitionGroup,onMounted,onBeforeUnmount} from "vue";import {bindConversationViewport} from "../js/conversationViewport.js";import TerminalTabs from "../components/TerminalTabs.vue";import SpinnerIcon from "../components/SpinnerIcon.vue";import {listDetailActive,startListColumnResize,setListColumnWidth} from "../js/listDetail.js";import {navPlace,navShown,phoneNavOrder,phoneNavCount,uploadMaxBytes} from "../js/agentPreferences.js";export default {components:{OperationSteps,DraftUploadState,DraftPictures,ContextRing,ContextUsagePanel,FileDropOverlay,GlassDropdown,MentionMenu,TerminalPromptCard,ChecklistPanel,FilesPanel,ChatComposer,TerminalTabs,SpinnerIcon,TransitionGroup,Teleport,AttachmentPreview,MessageList,TranscriptInspector,AgentProfilePanel,SlashMenu,MessageSearchResults},setup(){const workspace=inject("workspace");let cleanup,cleanupComposer,cleanupTrace,stopOrphanWatch;onMounted(()=>{const page=workspace.scroll.value?.closest(".page");cleanupTrace=bindKeyboardTrace(page);cleanupComposer=bindConversationComposer(page);cleanup=bindConversationViewport(page);// Losing the agent (expired session, aborted open, interrupted back gesture)
// used to leave this page stranded with an empty body and no way forward.
workspace.recoverOrphanedConversation();
stopOrphanWatch=watch(workspace.selected,id=>{if(!id)nextTick(workspace.recoverOrphanedConversation);});});
// Opening or closing the right column narrows or widens the conversation, and the
// bubbles re-wrap to a different height while scrollTop stays put, so the view
// jumped, at the bottom by thousands of pixels. Keep
// what the reader had: the bottom if they were there, else the message at the top.
function readingPosition(){
 const el=workspace.scroll.value;if(!el)return ()=>{};
 // What the reader sees starts below the navbar, which the scroller runs under.
 const visibleTop=()=>el.getBoundingClientRect().top+(parseFloat(getComputedStyle(el).paddingTop)||0);
 const atBottom=el.scrollHeight-el.scrollTop-el.clientHeight<24,top=visibleTop();
 // The first message that starts inside the view is the one being read: one cut
 // off at the top re-wraps to another height and carried everything below it along
 // (opening the terminal beside the conversation).
 const messages=[...el.querySelectorAll('.message')];
 const anchor=messages.find(m=>m.getBoundingClientRect().top>=top)||messages.find(m=>m.getBoundingClientRect().bottom>top);
 const offset=anchor?anchor.getBoundingClientRect().top-top:0;
 return ()=>{if(atBottom)el.scrollTop=el.scrollHeight;else if(anchor?.isConnected)el.scrollTop+=anchor.getBoundingClientRect().top-visibleTop()-offset;};
}
// The terminal's column narrows it the same way, when it opens and at every step of
// the divider. While the terminal has the whole
// width the conversation has no layout to read, so the place taken before that is
// kept until it shows again.
let kept=null;
const stopColumnWatch=watch(()=>[workspace.inspectorVisible.value||workspace.profilePanelVisible.value,workspace.terminalSide.value,workspace.terminalWidthCss.value,workspace.chatHidden.value],(now,before)=>{
 if(!before?.[3])kept=readingPosition();
 if(now[3])return;
 const restore=kept;kept=null;nextTick(restore);
},{flush:'pre'});
onBeforeUnmount(()=>{stopColumnWatch();stopOrphanWatch?.();cleanup?.();cleanupComposer?.();cleanupTrace?.();});// The phone's menu of what the navbar holds on a computer.
// The side column slides in from the right as the list column does, on a computer, when one is
// opened with none open before; one panel for another, it stays.
const sideIn=ref(false);let sideTimer=null;
watch(()=>['inspectorVisible','profilePanelVisible','checklistPanelVisible','filesPanelVisible','usagePanelVisible','searchPanelVisible'].some(k=>workspace[k]?.value),(open,was)=>{
 if(!open||was||!workspace.wideScreen.value)return;clearTimeout(sideTimer);sideIn.value=true;sideTimer=setTimeout(()=>{sideIn.value=false;},400);
});
onBeforeUnmount(()=>clearTimeout(sideTimer));
const moreOpen=ref(false),morePoint=ref({clientX:0,clientY:0});
const openMore=e=>{const r=e?.currentTarget?.getBoundingClientRect?.();morePoint.value=r?{clientX:r.left+r.width/2,clientY:r.bottom}:{clientX:e?.clientX??0,clientY:e?.clientY??0};moreOpen.value=true;};
// A phone's top right: the buttons it has, in the order an admin set for phones; as many as
// phoneNavCount allows, 「⋯」 counted, and the rest in 「⋯」's menu.
const phoneKeys=computed(()=>phoneNavOrder.value.filter(k=>k==='usage'?!!workspace.detail.value?.contextUsage:k==='terminal'?!!workspace.showTerminalSwitch.value:k!=='transcript').filter(navShown));
const phoneShown=computed(()=>phoneKeys.value.length<=phoneNavCount.value?phoneKeys.value:phoneKeys.value.slice(0,phoneNavCount.value-1));
const phoneRest=computed(()=>phoneKeys.value.filter(k=>!phoneShown.value.includes(k)));
const MORE={checklist:{f7:'checkmark_square',label:'待辦事項'},usage:{f7:'gauge',label:'用量統計'},search:{f7:'search',label:'搜尋對話'},files:{f7:'folder',label:'檔案清單'},terminal:{f7:'chevron_left_slash_chevron_right',label:'開啟 Claude 終端機'},profile:{f7:'info',label:'Agent Profile'}};
const moreItems=computed(()=>phoneRest.value.map(k=>{const m=MORE[k];const label=k==='terminal'&&workspace.terminalOpen.value?'回到聊天室':m.label;return {value:k,f7:k==='terminal'&&workspace.terminalOpen.value?'bubble_left_bubble_right':m.f7,label:label==='Agent Profile'?label:workspace.ct(label)};}));
function pickMore(value){
 if(value==='checklist')workspace.toggleChecklist();
 else if(value==='usage')workspace.toggleUsage();
 else if(value==='search')workspace.toggleSearch();
 else if(value==='files')workspace.toggleFiles();
 else if(value==='profile')workspace.openProfile();
 else if(value==='terminal')workspace.toggleTerminal();
}
const fileDrag=useFileDrag();
// The terminal takes files too: dropped or pasted on it, a file is uploaded
// to this chat's attachments as any other and its path typed at Claude's
// prompt without Enter (js/terminalDrop.js); anywhere else it goes to the chat as before.
// Only an admin has the terminal, and only where the agent can read the file (the server's
// terminalFiles); otherwise the overlay says so and it goes to the chat.
const terminalPane=ref(null),terminalSplit=ref(null);
const terminalTakes=computed(()=>workspace.user.value?.role==='admin'&&workspace.detail.value?.mode==='claude'&&!!workspace.detail.value?.terminalFiles?.ok);
function dragOver(e){
 const page=e.currentTarget,pane=page?.querySelector?.('.terminal-pane'),t=dropTarget(e.target,terminalTakes.value);
 if(pane&&workspace.user.value?.role==='admin'){const p=page.getBoundingClientRect(),r=pane.getBoundingClientRect();terminalSplit.value={width:Math.round(p.right-r.left),top:Math.max(0,Math.round(r.top-p.top))};}else terminalSplit.value=null;
 fileDrag.over(e,!!workspace.detail.value&&(t.to==='terminal'||!workspace.agentLocked.value),terminalSplit.value?t.over:null);
}
function dropAt(e){
 fileDrag.end();
 const list=Array.from(e.dataTransfer?.files||[]);
 if(list.length&&dropTarget(e.target,terminalTakes.value).to==='terminal')return filesToTerminal(list);
 if(!workspace.agentLocked.value)workspace.dropFiles(e);
}
const MAX_TERMINAL_FILES=10;
async function filesToTerminal(list){
 const id=workspace.detail.value?.id;if(!id)return;
 if(list.length>MAX_TERMINAL_FILES){f7.dialog.alert(workspace.ct('最多 10 個附件'));list=list.slice(0,MAX_TERMINAL_FILES);}
 const paths=[],ids=[],stamp=new Date();
 for(const [i,file] of list.entries()){
  if(!file.size||file.size>uploadMaxBytes.value){f7.dialog.alert(workspace.ct('附件大小須為 1 byte 至 {max}').replace('{max}',formatBytes(uploadMaxBytes.value))+': '+file.name);continue;}
  try{
   const saved=await uploadInParts(id,file,pastedName(file,i,stamp));
   paths.push((await api('/conversations/'+id+'/attachments/'+saved.id+'/terminal-path',{method:'POST',body:'{}'})).path);
   ids.push(saved.id);
  }catch(err){f7.dialog.alert(workspace.ct('無法放到終端機')+': '+(err?.message||file.name));}
 }
 const text=typedPaths(paths);
 // Not typed in after all: the files go again rather than stay for the week's sweep.
 if(text&&!terminalPane.value?.paste(text)){f7.dialog.alert(workspace.ct('終端機尚未連線，路徑沒有打進去'));for(const fileId of ids)api('/conversations/'+id+'/attachments/'+fileId,{method:'DELETE'}).catch(()=>{});}
}
return {...workspace,sideIn,navPlace,navShown,phoneShown,phoneRest,listDetailActive,startListColumnResize,resetListColumn:()=>setListColumnWidth(null),terminalPane,terminalSplit,terminalTakes,dragOver,dropAt,filesToTerminal,fileDragTarget:fileDrag.target,isDraftPicture,fileDragging:fileDrag.dragging,fileDragCount:fileDrag.count,fileOver:fileDrag.over,fileDragEnd:fileDrag.end,previewFile:ref(null),newChecklist:()=>askNewChecklist(workspace),moreOpen,morePoint,openMore,moreItems,pickMore};}};
</script>

<style scoped src="./chatPage.css"></style>
