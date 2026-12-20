<template>
 <!-- One group chat: the owner's messages, each
      member's answers under its name, and what members send one another. Laid out as
      an agent's conversation, with checklists and search; no profile or transcript. -->
 <f7-page name="group" class="chat-page group-page" :data-chat="['switchless',sidePanel?'side-open':''].filter(Boolean).join(' ')" :page-content="false" @page:afterin="toBottom">
  <!-- Beside the Groups list (listDetail.js), the column's edge, dragged as on the Agents tab. -->
  <div v-if="listDetailActive" class="list-column-divider" role="separator" aria-orientation="vertical" :aria-label="ct('拖曳調整清單寬度')" :title="ct('拖曳調整清單寬度，按兩下恢復')" @pointerdown.stop="startListColumnResize" @dblclick="setListColumnWidth(null)" @mousedown.stop @touchstart.stop/>
  <f7-navbar>
   <f7-nav-left><f7-link class="back" icon-only :data-animate="listDetailActive?'false':null" :aria-label="ct('返回群組清單')" @click="toGroups"><i class="icon icon-back"/></f7-link></f7-nav-left>
   <f7-nav-title sliding><span class="nav-agent-name group-title">{{room?.name||ct('群組')}}<small v-if="room" class="group-sub">{{room.members.length}} {{ct('位成員')}} · {{ct('主負責')}} {{leadName}}</small></span></f7-nav-title>
   <f7-nav-right>
    <f7-link icon-only icon-f7="checkmark_square" class="checklist-open" :class="{'inspector-on':sidePanel==='checklist'}" :aria-label="ct('待辦事項')" @click="toggle('checklist')"/>
    <f7-link icon-only icon-f7="search" class="conversation-search-open" :class="{'inspector-on':sidePanel==='search'}" :aria-label="ct('搜尋這個群組')" @click="toggle('search')"/>
    <f7-link icon-only icon-f7="person_2" class="group-settings" :aria-label="ct('群聊設定')" @click="settingsOpen=true"/>
    <f7-link v-if="isAdmin" icon-only icon-f7="chevron_left_slash_chevron_right" class="group-terminal" :aria-label="ct('開啟成員的終端機')" @click="openTerminalMenu"/>
   </f7-nav-right>
  </f7-navbar>
  <ChatComposer :highlights="[...mention.current.value.map(m=>'@'+m.title),'@All']" v-if="room" v-model:value="draft" :placeholder="ct('輸入訊息，@ 點名成員…')" :reply="replyDraft" @cancel-reply="replyDraft=null" @keydown="keydown">
   
   <template #inner-end><f7-link icon-only icon-f7="arrow_up" :class="{disabled:!canSend}" :aria-disabled="!canSend" :aria-label="ct('送出訊息')" @click="send"/></template>
  </ChatComposer>
  <div ref="scroll" class="page-content messages-content" @scroll.passive="onScroll">
   <f7-block v-if="error" role="alert">{{error}}</f7-block>
   <MessageList v-if="room" :messages="bubbles" :conversation-id="room.members[0]?.id" :has-older="!!room.hasOlder" :older-busy="olderBusy" @load-older="loadOlder" @jump-missing="id=>found({messageId:id})" :found-id="foundId" :typing="!!working" :typing-text="working"
    :empty-text="ct('@ 點名成員，或直接說話交給主負責。')" replyable @preview="previewFile=$event" @open-peer="openAgent" @reply="startReply"/>
   <f7-block v-else-if="!error" class="group-loading"><f7-preloader/></f7-block>
  </div>
  <SlashMenu v-if="room&&slash.items.value.length" :items="slash.items.value" :active="slash.active.value" @hover="slash.active.value=$event" @pick="slash.complete"/>
  <MentionMenu v-else-if="room&&mention.items.value.length" :items="mention.items.value" :active="mention.active.value" @hover="mention.active.value=$event" @pick="pick"/>
  <aside v-if="sidePanel==='checklist'" class="profile-panel checklist-panel" :aria-label="ct('待辦事項')">
   <header class="pp-head"><f7-link icon-only icon-f7="xmark" :aria-label="ct('關閉待辦事項')" @click="panel=null"/><div class="pp-title">{{ct('待辦事項')}}</div><f7-link icon-only icon-f7="plus" class="checklist-new" :aria-label="ct('新增清單')" @click="newChecklist"/></header>
   <div class="pp-body"><ChecklistPanel :key="room.id" :source="checklistSource"/></div>
  </aside>
  <aside v-if="sidePanel==='search'" class="profile-panel search-panel" :aria-label="ct('搜尋這個群組')">
   <header class="pp-head"><f7-link icon-only icon-f7="xmark" :aria-label="ct('關閉搜尋')" @click="panel=null"/><div class="pp-title">{{ct('搜尋這個群組')}}</div><span class="pp-spacer"/></header>
   <div class="pp-body">
    <f7-list inset><f7-list-input v-model:value="searchText" type="search" :placeholder="ct('搜尋群組對話')" :aria-label="ct('搜尋群組對話')" class="message-search-input"/></f7-list>
    <MessageSearchResults :query="searchText" :searcher="searcher" @pick="found"/>
   </div>
  </aside>
  <Teleport to=".framework7-root">
   <!-- On a phone, the same two as popups: pushed cards that close on a pull down, as the
        conversation's are. -->
   <f7-popup :opened="popup==='checklist'" :swipe-to-close="sheetSwipe" :push="sheetSwipe" class="checklist-popup group-checklist-popup" :class="{'sheet-swipe':sheetSwipe}" @popup:closed="popup==='checklist'&&(panel=null)"><div v-if="sheetSwipe" class="sheet-grabber" aria-hidden="true"/><f7-view><f7-page>
    <f7-navbar><f7-nav-left><f7-link popup-close icon-only icon-f7="xmark" :aria-label="ct('關閉待辦事項')"/></f7-nav-left><f7-nav-title>{{ct('待辦事項')}}</f7-nav-title><f7-nav-right><f7-link icon-only icon-f7="plus" class="checklist-new" :aria-label="ct('新增清單')" @click="newChecklist"/></f7-nav-right></f7-navbar>
    <ChecklistPanel v-if="popup==='checklist'&&room" :source="checklistSource"/>
   </f7-page></f7-view></f7-popup>
   <f7-popup :opened="popup==='search'" :swipe-to-close="sheetSwipe" :push="sheetSwipe" class="message-search-popup group-search-popup" :class="{'sheet-swipe':sheetSwipe}" @popup:closed="popup==='search'&&(panel=null)"><div v-if="sheetSwipe" class="sheet-grabber" aria-hidden="true"/><f7-view><f7-page>
    <f7-navbar><f7-nav-left><f7-link popup-close icon-only icon-f7="xmark" :aria-label="ct('關閉搜尋')"/></f7-nav-left><f7-nav-title>{{ct('搜尋這個群組')}}</f7-nav-title></f7-navbar>
    <f7-list inset><f7-list-input v-model:value="searchText" type="search" :placeholder="ct('搜尋群組對話')" :aria-label="ct('搜尋群組對話')" class="message-search-input"/></f7-list>
    <MessageSearchResults v-if="popup==='search'" :query="searchText" :searcher="searcher" @pick="found"/>
   </f7-page></f7-view></f7-popup>
   <!-- A member's terminal, chosen from the navbar (admin only, as everywhere). -->
   <f7-popup :opened="!!terminalFor" class="group-terminal-popup" @popup:closed="terminalFor=null"><f7-view><f7-page :page-content="false">
    <f7-navbar><f7-nav-left><f7-link popup-close icon-only icon-f7="xmark" :aria-label="ct('關閉終端機')"/></f7-nav-left><f7-nav-title>{{terminalFor?.title}}</f7-nav-title></f7-navbar>
    <div class="group-terminal-body"><TerminalPane v-if="terminalFor" :key="terminalFor.id" :conversation-id="terminalFor.id"/></div>
   </f7-page></f7-view></f7-popup>
   <!-- Its name, members and lead, changed from inside the room. -->
   <GroupForm :open="settingsOpen" :group="room" @close="settingsOpen=false" @saved="settingsOpen=false"/>
   <AttachmentPreview :file="previewFile" :conversation-id="previewFile?.conversationId" @close="previewFile=null" @change="previewFile=$event"/>
  </Teleport>
  <GlassDropdown :open="terminalMenu" :point="menuPoint" :items="terminalItems" @close="terminalMenu=false" @select="chooseTerminal"/>
 </f7-page>
</template>
<script setup>
import {ref,reactive,computed,watch,nextTick,onMounted,onBeforeUnmount,inject,Teleport} from 'vue';
import {f7} from 'framework7-vue';
import {ct,listJoin} from '../js/agent-i18n.js';
import {defaultAvatar} from '../js/avatarShape.js';
import {activeTab} from '../js/tab-session.js';
import {shouldSendOnEnter} from '../js/chatKeyboard.js';
import {useMentionMenu,caretToEnd} from '../js/mentionMenu.js';
import {room,viewingGroup,loadRoom,sendToGroup,newGroupRequestId,changeGroupChecklist,searchGroup,commandInGroup} from '../js/groups.js';
import {useSlashMenu} from '../js/slashMenu.js';
import {sheetSwipe} from '../js/sheetSwipe.js';
import SlashMenu from '../components/SlashMenu.vue';
import GroupForm from '../components/GroupForm.vue';
import {bindConversationViewport} from '../js/conversationViewport.js';
import {bindConversationComposer} from '../js/conversationComposer.js';
import ChatComposer from '../components/ChatComposer.vue';
import MessageList from '../components/MessageList.vue';
import MentionMenu from '../components/MentionMenu.vue';
import ChecklistPanel from '../components/ChecklistPanel.vue';
import MessageSearchResults from '../components/MessageSearchResults.vue';
import AttachmentPreview from '../components/AttachmentPreview.vue';
import GlassDropdown from '../components/GlassDropdown.vue';
import TerminalPane from '../TerminalPane.vue';
import {listDetailActive,startListColumnResize,setListColumnWidth} from '../js/listDetail.js';

const props=defineProps({f7route:Object,f7router:Object});
// The room shown. Beside the Groups list another room takes its place on this same page
// (agent-chat.js openGroup changes the address; follow() below).
const id=ref(props.f7route?.query?.id);
const w=inject('workspace');
const toGroups=()=>w.toGroups();
const isAdmin=computed(()=>w.user.value?.role==='admin');
const olderBusy=ref(false),scroll=ref(null),draft=ref(''),error=ref(''),previewFile=ref(null),foundId=ref(null),searchText=ref('');
const panel=ref(null),settingsOpen=ref(false);
// Replying to a message of the room, as in an agent's chat:
// the button beside copy, a swipe or the long-press menu; the line over the box until sent.
const replyDraft=ref(null);
function startReply(quote){
 if(!quote?.id)return;
 replyDraft.value=quote;
 nextTick(()=>{const editor=page()?.querySelector('.chat-editor');if(editor&&!f7.device?.ios&&!f7.device?.android)editor.focus();});
}
const sidePanel=computed(()=>w.wideScreen.value&&room.value?.id===id.value?panel.value:null);
const popup=computed(()=>!w.wideScreen.value?panel.value:null);
const toggle=name=>{panel.value=panel.value===name?null:name;};
const leadName=computed(()=>room.value?.members.find(m=>m.id===room.value.lead)?.title||'');
const member=agentId=>room.value?.members.find(m=>m.id===agentId);
// A member, or an agent the owner brought in with @ from its own chat.
const titleOf=(agentId,fallback)=>member(agentId)?.title||fallback||(w.conversations.value||[]).find(c=>c.id===agentId)?.title||ct('已離開的成員');
// The server's messages as bubbles: each member's under its name and picture, the
// ones members send one another marked as such, and to whom the owner's went.
const bubbles=computed(()=>(room.value?.id===id.value?room.value.messages:[]).map(m=>{
 if(m.role==='user'){const to=listJoin((m.targets||[]).map(t=>titleOf(t)+(Object.values(m.deliveries||{}).length&&m.deliveries[t]?.status==='failed'?ct('（未送達）'):'')));return {...m,footnote:to?ct('給 ')+to:''};}
 if(m.role==='system')return m;
 const a=member(m.agentId),avatar=a?.avatar||defaultAvatar(a||{});
 if(m.role==='relay')return {...m,role:'assistant',speaker:{label:titleOf(m.agentId,m.agentTitle)+' → '+titleOf(m.to,m.toTitle),to:true,avatar}};
 return {...m,speaker:{label:titleOf(m.agentId,m.agentTitle)+(m.agentId===room.value.lead?' · '+ct('主負責'):''),avatar}};
}));
const working=computed(()=>{const busy=(room.value?.members||[]).filter(m=>m.busy).map(m=>m.title);return busy.length?listJoin(busy)+' '+ct('正在處理'):'';});
// Rooms with a send on its way: another room's composer stays free meanwhile.
const sendingRooms=reactive(new Set());
const canSend=computed(()=>!!draft.value.trim()&&!sendingRooms.has(id.value));
// Each room's draft has an edit count. A send remembers the one it was made from, and its answer
// clears the draft only if nothing was written since, here or in the room's kept draft:
// typing on, or another room shown, keeps what is there now.
let editSeq=0,restoring=false;
const editOf=ref(0);
watch([draft,()=>replyDraft.value],()=>{if(!restoring)editOf.value=++editSeq;},{flush:'sync'});
function setDraft(text,reply,edit){restoring=true;draft.value=text;replyDraft.value=reply;restoring=false;editOf.value=edit??++editSeq;}
// "@" offers the members, the lead first; the other agents are shown greyed out.
// The picks are kept for each room (scope), as its draft is: back in a room, the member picked
// there is still the one its draft names.
const mention=useMentionMenu({draft,scope:id,agents:computed(()=>{
 const members=room.value?.members||[];
 // Two members of one name are told apart in the menu by the start of their ids.
 const shared=t=>members.filter(m=>m.title===t).length>1;
 const inRoom=[...members].sort((a,b)=>(b.id===room.value.lead)-(a.id===room.value.lead)).map(m=>({...m,note:(m.id===room.value.lead?ct('主負責'):ct('成員'))+(shared(m.title)?' · '+m.id.slice(0,6):'')}));
 const others=(w.conversations.value||[]).filter(c=>!members.some(m=>m.id===c.id)).map(c=>({id:c.id,title:c.title,avatar:c.avatar,source:c.source,provider:c.provider,note:ct('不在群組'),disabled:true}));
 // @All first: every member at once.
 const everyone=members.length>1?[{id:'all',title:'All',everyone:true,note:ct('所有成員')}]:[];
 return [...everyone,...inRoom,...others];
})});
const page=()=>scroll.value?.closest('.page');
const pick=item=>mention.complete(item,()=>caretToEnd(page()));
// "@member /…" offers that member's own slash commands and skills: the part after the name is what the menu reads and writes.
const slashTarget=computed(()=>{
 const text=draft.value||'';if(!text.startsWith('@'))return null;
 // Of members sharing that name, the one picked from the menu; none picked, none (the server then
 // asks for a pick rather than a command going to the first of them).
 const members=room.value?.members||[],picked=mention.current.value.map(m=>m.id);
 for(const m of [...members].sort((a,b)=>b.title.length-a.title.length)){
  const prefix='@'+m.title+' ';if(!text.startsWith(prefix)||!text.slice(prefix.length).startsWith('/'))continue;
  const same=members.filter(x=>x.title===m.title);
  const member=same.length>1?same.find(x=>picked.includes(x.id)):m;
  return member?{member,prefix}:null;
 }
 return null;
});
const slashDraft=computed({get:()=>slashTarget.value?draft.value.slice(slashTarget.value.prefix.length):'',set:v=>{if(slashTarget.value)draft.value=slashTarget.value.prefix+v;}});
const slash=useSlashMenu({draft:slashDraft,conversationId:computed(()=>slashTarget.value?.member.id||null),caret:()=>caretToEnd(page())});
function keydown(e){if(slash.onKeydown(e,send))return;if(mention.onKeydown(e,()=>caretToEnd(page())))return;if(shouldSendOnEnter(e,f7.device)){e.preventDefault();send();}}
let atBottom=true;
function onScroll(){const el=scroll.value;if(!el)return;atBottom=el.scrollHeight-el.scrollTop-el.clientHeight<48;if(el.scrollTop<300)loadOlder();}
// Older messages above the reader, who stays on the same bubble: the room asks from its
// first message with a page before it, and later answers keep them (groups.js place).
async function loadOlder(){
 const want=id.value,el=scroll.value,first=room.value?.messages?.[0]?.id;
 if(olderBusy.value||!want||!el||!room.value?.hasOlder||!first)return;
 olderBusy.value=true;
 try{
  const height=el.scrollHeight,top=el.scrollTop;
  await loadRoom(want,{from:first,pad:50});
  if(id.value!==want)return;
  await nextTick();el.scrollTop=top+(el.scrollHeight-height);
 }catch(e){if(id.value===want)error.value=e.message;}
 finally{olderBusy.value=false;}
}
function toBottom(){nextTick(()=>{const el=scroll.value;if(el)el.scrollTop=el.scrollHeight;atBottom=true;});}
// An answer for a room no longer shown (another took its place on this page meanwhile) is left
// out, its error too: it would blank the room shown now.
async function refresh(opening=false){
 const want=id.value;
 if(!want)return;
 try{await loadRoom(want,{viewing:activeTab.value==='view-groups'&&!document.hidden,opening});if(id.value===want)error.value='';}
 catch(e){if(id.value===want)error.value=e.message;}
}
watch(()=>room.value?.messages?.length,()=>{if(atBottom)toBottom();});
// A message whose answer was lost keeps its request id for its room while the same draft is sent
// again, so the server takes the retry for the same message; a changed
// text, quote or pick, another room, another account, or a confirmed send makes a new one.
const unsent=new Map();
watch(()=>w.user.value?.id,()=>unsent.clear());
// Everything a send is for is fixed before its first wait: the room, text, quote, picks
// and the command's member, so another room shown meanwhile gets nothing of it.
async function send(){
 if(!canSend.value)return;
 const gid=id.value,owner=w.user.value?.id,text=draft.value.trim(),edit=editOf.value,quote=replyDraft.value,picks=mention.current.value.map(m=>m.id),target=slashTarget.value,command=target?slashDraft.value.trim():'';
 const here=()=>id.value===gid&&w.user.value?.id===owner;
 const clearSent=()=>{
  if(id.value===gid){if(editOf.value===edit)setDraft('',replyDraft.value===quote?null:replyDraft.value);}
  else{const kept=drafts.get(gid);if(kept?.edit===edit)drafts.delete(gid);}
 };
 sendingRooms.add(gid);
 try{
  // A terminal command for one member runs in its terminal, which then opens; a skill
  // or anything else goes to it as a message, as in its own chat.
  if(target&&isAdmin.value){
   let found=null;try{found=await slash.resolveTerminal(command);}catch{found=null;}
   if(found==='stale'||!here())return;
   if(found){await commandInGroup(gid,target.member.id,command);clearSent();if(id.value===gid)terminalFor.value=target.member;return;}
  }
  const print=JSON.stringify([owner,gid,text,picks,quote?.id||null]);
  let pending=unsent.get(gid);
  if(pending?.print!==print){pending={print,key:newGroupRequestId()};unsent.set(gid,pending);}
  await sendToGroup(gid,text,picks,quote?.id,pending.key);
  if(unsent.get(gid)===pending)unsent.delete(gid);
  clearSent();if(id.value===gid)toBottom();
 }
 catch(e){f7.dialog.alert(ct(e.message),ct('傳送失敗'));}
 finally{sendingRooms.delete(gid);}
}
const checklistSource=computed(()=>({lists:room.value?.checklists||[],change:body=>changeGroupChecklist(id.value,body)}));
function newChecklist(){f7.dialog.prompt('',ct('新清單名稱'),title=>{title=String(title??'').trim();if(title)changeGroupChecklist(id.value,{title});},()=>{},'');}
const searcher=q=>searchGroup(id.value,q);
// A tag in a bubble opens that agent's own chat.
const openAgent=agentId=>w.select(agentId);
// A result older than the messages shown is brought in first, from a few before it to the
// newest (it did nothing past the newest 200).
async function found(hit){
 panel.value=w.wideScreen.value?panel.value:null;
 const want=id.value;
 if(want&&room.value&&!room.value.messages?.some(m=>m.id===hit.messageId)){
  const following=atBottom;atBottom=false;
  if(room.value.hasOlder){
   try{await loadRoom(want,{from:hit.messageId,pad:10});}catch(e){if(id.value===want){error.value=e.message;atBottom=following;}return;}
   if(id.value!==want)return;
  }
  // Not brought in: further back than a room loads (its newest 1000), also once it already
  // sits at that limit, or not in this room at all. Said, rather than nothing happening; the
  // reader stays where they were, still following new messages if they were.
  if(!room.value?.messages?.some(m=>m.id===hit.messageId)){
   atBottom=following;
   const truncated=(room.value?.messageTotal||0)>(room.value?.messages?.length||0);
   f7.toast.create({text:ct(truncated?'這則訊息太舊，群聊最多往回顯示 1000 則':'這個群聊裡找不到這則訊息'),closeTimeout:2600}).open();
   return;
  }
 }
 atBottom=false;
 foundId.value=hit.messageId;
 nextTick(()=>page()?.querySelector(`[data-message-id="${CSS.escape(hit.messageId)}"]`)?.scrollIntoView({block:'center'}));
 setTimeout(()=>{if(foundId.value===hit.messageId)foundId.value=null;},2600);
}
// The terminal: the member is chosen first.
const terminalMenu=ref(false),menuPoint=ref({clientX:0,clientY:0}),terminalFor=ref(null);
const terminalItems=computed(()=>(room.value?.members||[]).map(m=>({value:m.id,label:m.title+(m.id===room.value.lead?' · '+ct('主負責'):'')})));
function openTerminalMenu(e){const r=e?.currentTarget?.getBoundingClientRect?.();menuPoint.value={clientX:r?r.left+r.width/2:e?.clientX??0,clientY:r?r.bottom:e?.clientY??0};terminalMenu.value=true;}
function chooseTerminal(memberId){terminalMenu.value=false;terminalFor.value=member(memberId)||null;}

// Another room in place: its own draft kept for each room, as an agent's is.
const drafts=new Map();
function follow(route){
 const next=route?.path==='/group/'?route.query?.id:null;
 if(!next||next===id.value)return;
 drafts.set(id.value,{text:draft.value,reply:replyDraft.value,edit:editOf.value});const kept=drafts.get(next);setDraft(kept?.text||'',kept?.reply||null,kept?.edit);
 id.value=next;viewingGroup.value=next;room.value=null;error.value='';foundId.value=null;searchText.value='';terminalFor.value=null;
 refresh(true).then(toBottom);
}
let cleanup,cleanupComposer,timer;
const onChanged=()=>{if(activeTab.value==='view-groups')refresh();};
onMounted(()=>{
 viewingGroup.value=id.value;
 if(room.value?.id!==id.value)room.value=null;
 refresh(true).then(toBottom);
 const el=page();cleanupComposer=bindConversationComposer(el);cleanup=bindConversationViewport(el);
 window.addEventListener('cc-agent-changed',onChanged);
 props.f7router?.on('routeUrlUpdate',follow);
 // A slow safety net for when the live socket is down.
 timer=setInterval(()=>{if(activeTab.value==='view-groups'&&!document.hidden)refresh();},15000);
});
onBeforeUnmount(()=>{props.f7router?.off('routeUrlUpdate',follow);if(viewingGroup.value===id.value)viewingGroup.value=null;clearInterval(timer);window.removeEventListener('cc-agent-changed',onChanged);cleanup?.();cleanupComposer?.();});
</script>
<style scoped src="../agent-pages/chatPage.css"></style>
<style scoped>
.group-title {display:flex;flex-direction:column;align-items:center;line-height:1.15;}
.group-sub {font-size:12px;font-weight:400;opacity:.6;max-width:60vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.group-loading {text-align:center;}
/* A phone's navbar has no room for it beside the buttons. */
@media (max-width:480px){.group-sub {display:none;}.group-title {display:block;}.group-page :deep(.navbar .title) {left:0 !important;flex:1 1 auto;justify-content:flex-start;margin:0 8px;}}
.group-terminal-body {position:absolute;inset:calc(var(--f7-navbar-height) + var(--f7-safe-area-top,0px)) 0 0 0;display:flex;flex-direction:column;}
</style>
