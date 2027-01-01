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
import {GROUP_UNSENT_STORE} from '../js/auth.js';
import {activeTab} from '../js/tab-session.js';
import {shouldSendOnEnter} from '../js/chatKeyboard.js';
import {useMentionMenu,caretToEnd} from '../js/mentionMenu.js';
import {room,viewingGroup,loadRoom,sendToGroup,newGroupRequestId,groupRequestStatus,changeGroupChecklist,searchGroup,commandInGroup} from '../js/groups.js';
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
// Who the draft names is part of it too: another member picked for the same text ("@QA" once QA1,
// now QA2) is an edit, so the answer to the send made before it leaves the draft and its picks.
// Another room shown changes the picks in view without anything being edited: not counted.
const pickSig=computed(()=>mention.current.value.map(m=>m.id+'@'+m.at).join('|'));
watch([pickSig,id],([,now],[,was])=>{if(now===was&&!restoring)editOf.value=++editSeq;},{flush:'sync'});
const page=()=>scroll.value?.closest('.page');
const pick=item=>mention.complete(item,()=>caretToEnd(page()));
// "@member /…" offers that member's own slash commands and skills: the part after the name is what the menu reads and writes.
const slashTarget=computed(()=>{
 const text=draft.value||'';if(!text.startsWith('@'))return null;
 // The member picked for the opening name, while still in the room under that name; everyone
 // picked, or a member gone or renamed since, none: a command never goes to another member, and
 // the server checks the same (agentStore commandInGroup).
 const members=room.value?.members||[],first=mention.current.value.find(m=>m.at===0);
 if(first){
  if(first.id==='all')return null;
  const member=members.find(x=>x.id===first.id&&x.title===first.title),prefix='@'+first.title+' ';
  return member&&text.startsWith(prefix)&&text.slice(prefix.length).startsWith('/')?{member,prefix}:null;
 }
 // Typed by hand: read as the server reads it (agentStore groupLeading): only when exactly one
 // member's whole name opens the text. Two of one name, a name that begins another ("@Dev Ops":
 // Dev, or Dev Ops) or All, which could be everyone, is no command: it goes as a message, which
 // the server refuses as unsure. That includes a member whose name begins with All ("@All Ops"):
 // "@All" alone is everyone too (the page sent it as a command, the server refused).
 const ENDS=/^($|[\s,，。.!！?？:：;；、)）])/;
 const can=members.filter(m=>text.startsWith('@'+m.title)&&ENDS.test(text.slice(m.title.length+1)));
 if(can.length!==1||can[0].title.toLowerCase()==='all'||/^@all/i.test(text)&&ENDS.test(text.slice(4)))return null;
 const m=can[0],prefix='@'+m.title+' ';
 return text.startsWith(prefix)&&text.slice(prefix.length).startsWith('/')?{member:m,prefix}:null;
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
// A message whose answer never came (the connection dropped, a 5xx) may or may not have been
// stored. Its request id is kept so that sending it again is a retry the server takes for the same
// message, never a second one: one list for this tab (sessionStorage; in memory only where that
// cannot be written), each {owner, gid, print, key, until} and nothing else, never the text.
// - print: a hash of the account, room, text, quote and picks, the picks in the order of their
//   places, so picking the same member again at the same place is the same message.
// - until: ten minutes from the first try, not moved on by a retry. Past it the record is dropped
//   (read or written) and the same text is a new message.
// - At most 20: the oldest goes first. Another account's are dropped as soon as this one is known,
//   all of them on signing out. A confirmed send drops it, and so does a refusal of the first
//   try under its id (4xx, or a file the service could not read); a refusal of a retry does not.
// What the reader does is theirs: the alert offers to retry the same request or send a new
// message; sending the same draft again is the retry. Nothing is sent by itself.
const UNSENT_STORE=GROUP_UNSENT_STORE,UNSENT_MS=10*60_000,UNSENT_MAX=20;
let unsentMemory=null;
function unsentKept(){
 let v;try{v=JSON.parse(sessionStorage.getItem(UNSENT_STORE)||'[]');}catch{v=unsentMemory||[];}
 if(unsentMemory)v=unsentMemory;
 const now=Date.now();
 return (Array.isArray(v)?v:[]).filter(r=>r&&typeof r.owner==='string'&&typeof r.gid==='string'&&typeof r.key==='string'&&typeof r.print==='string'&&Number.isFinite(r.until)&&r.until>now).map(r=>({owner:r.owner,gid:r.gid,print:r.print,key:r.key,until:r.until}));
}
function keepUnsent(list){
 const kept=[...list].sort((a,b)=>a.until-b.until).slice(-UNSENT_MAX);
 try{if(kept.length)sessionStorage.setItem(UNSENT_STORE,JSON.stringify(kept));else sessionStorage.removeItem(UNSENT_STORE);unsentMemory=null;}
 catch{unsentMemory=kept;}
}
const dropUnsent=key=>keepUnsent(unsentKept().filter(r=>r.key!==key));
async function fingerprint(parts){
 const bytes=new TextEncoder().encode(JSON.stringify(parts));
 try{const d=await crypto.subtle.digest('SHA-256',bytes);return [...new Uint8Array(d)].map(b=>b.toString(16).padStart(2,'0')).join('');}
 // No subtle crypto (a plain-http address): FNV-1a, still not the text.
 catch{let h=0xcbf29ce484222325n;for(const b of bytes){h^=BigInt(b);h=(h*0x100000001b3n)&0xffffffffffffffffn;}return 'fnv-'+h.toString(16);}
}
// Another account's are dropped as soon as this one is known (on opening too), all of them on signing out.
watch(()=>w.user.value?.id,(now,was)=>{if(now)keepUnsent(unsentKept().filter(r=>r.owner===now));else if(was)keepUnsent([]);},{immediate:true});
// Asked once a page, on opening a room: each message of this account and room the page is unsure
// of. Stored: said, and dropped. Not found: that is not proof it never arrived (a late answer, or
// past the room's newest 1000), so it is said as not known, and the record stays for a retry.
const checkedUnsent=new Set();
async function checkUnsent(gid){
 const owner=w.user.value?.id;if(!owner||!gid)return;
 for(const r of unsentKept().filter(r=>r.owner===owner&&r.gid===gid&&!checkedUnsent.has(r.key))){
  checkedUnsent.add(r.key);
  if(sendingRooms.has(gid))continue;
  let answer;try{answer=await groupRequestStatus(gid,r.key);}catch{checkedUnsent.delete(r.key);continue;}
  if(w.user.value?.id!==owner)return;
  if(answer.sent)dropUnsent(r.key);
  f7.toast.create({text:ct(answer.sent?'上一則沒有收到回應的訊息其實已經送出，不用再送一次。':'上一則沒有收到回應的訊息目前查不到，但無法確定沒有送出。從第一次送出起 10 分鐘內，再按一次傳送同樣內容會重試原請求，伺服器會比對這個群最近 1000 則，已收到的不會再存一則；要另送一則新的，請在失敗提示選「另送新訊息」。'),closeTimeout:6000}).open();
 }
}
// The send made again under another request id: a new message, which may be a second copy if the
// first was stored after all. Only on the reader's choice. Its answer clears the draft it was
// sent from as the first try's would (clearSent): that room's draft and picks, if not edited since,
// wherever the reader is now.
async function sendAgainAsNew(gid,owner,text,picks,quote,print,edit,clearSent){
 if(w.user.value?.id!==owner)return;
 const key=newGroupRequestId();
 keepUnsent([...unsentKept().filter(r=>!(r.owner===owner&&r.gid===gid&&r.print===print)),{owner,gid,print,key,until:Date.now()+UNSENT_MS}]);
 await sendRecorded(gid,text,picks,quote,key,edit,clearSent);
}
// One try of a recorded send, and what its answer means for the record. again: this id was sent
// before and the result of that try is not known (a retry from the dialog, or the same draft sent again).
async function sendRecorded(gid,text,picks,quote,key,edit,clearSent,again=false){
 sendingRooms.add(gid);
 try{
  await sendToGroup(gid,text,picks,quote?.id,key);
  dropUnsent(key);
  (clearSent||(()=>{if(id.value===gid&&editOf.value===edit)setDraft('',replyDraft.value===quote?null:replyDraft.value);}))();
  if(id.value===gid)toBottom();
  return true;
 }catch(e){
  // Refused (4xx, or a stored file the service could not read) on the first send under this id:
  // not stored, so nothing to retry. No answer, or another 5xx: not known. A refusal of a retry
  // says nothing of the earlier try, which may have been stored (a refusal can come before the id
  // is looked up) or may still arrive: its record stays as it is, id and ten minutes, and the
  // reader is told this try failed and the first result is still not known.
  const unread=e.code==='STORE_UNREAD',refused=unread||(Number.isInteger(e.status)&&e.status>=400&&e.status<500);
  if(refused&&!again){dropUnsent(key);f7.dialog.alert(ct(e.message),ct('傳送失敗'));return false;}
  unknownSend(gid,text,picks,quote,key,edit,clearSent,e,unread?'unread':refused?'refused':'');
  return false;
 }finally{sendingRooms.delete(gid);}
}
// The dialog was left open past the record's ten minutes (or the record is gone, signed out):
// neither choice can be made safely now. Said so, nothing sent; the draft stays for the reader to
// look in the group and decide.
function expiredSend(){f7.dialog.alert(ct('這則訊息的保留時間（第一次送出起 10 分鐘）已過，無法確定是否已送出。草稿還在：請先看群裡有沒有這則，再決定要不要重新傳送。'),ct('傳送結果不明'));}
// Not known whether it was stored: the reader chooses. Close keeps the record (the same draft sent
// again is this retry); retry sends it now under the same id; another sends a new message.
// retry: this try was a retry and it was refused, which the first line then says: 'unread' for the
// file the service could not read (it stored nothing), 'refused' for any other refusal.
function unknownSend(gid,text,picks,quote,key,edit,clearSent,e,retry=''){
 const owner=w.user.value?.id;
 f7.dialog.create({title:ct('傳送結果不明'),
  text:ct(retry==='unread'?'這次重試被伺服器拒絕，沒有存入這則訊息。第一次送出的結果仍然不明：那一次可能已經送出，也可能晚一點才送達。':retry?'這次重試沒有成功。第一次送出的結果仍然不明：那一次可能已經送出，也可能晚一點才送達。':'沒有收到伺服器的回應，這則訊息可能已經送出，也可能沒有。')+' '+ct(e.message)+' '+ct('重試原請求：從第一次送出起 10 分鐘內有效，伺服器比對這個群最近 1000 則，已收到就不會再存一則。另送新訊息：用新的請求送出，如果第一次其實已送出，群裡會有兩則。'),
  verticalButtons:true,
  buttons:[
   {text:ct('關閉'),bold:false},
   {text:ct('重試原請求'),onClick:()=>{if(w.user.value?.id!==owner)return;if(!unsentKept().some(r=>r.key===key))return expiredSend();sendRecorded(gid,text,picks,quote,key,edit,clearSent,true);}},
   {text:ct('另送新訊息（可能重複）'),onClick:async()=>{if(w.user.value?.id!==owner)return;const print=unsentKept().find(r=>r.key===key)?.print;if(!print)return expiredSend();await sendAgainAsNew(gid,owner,text,picks,quote,print,edit,clearSent);}},
  ]}).open();
}
// Everything a send is for is fixed before its first wait: the room, text, quote, picks
// and the command's member, so another room shown meanwhile gets nothing of it.
async function send(){
 if(!canSend.value)return;
 const gid=id.value,owner=w.user.value?.id,text=draft.value.trim(),edit=editOf.value,quote=replyDraft.value,target=slashTarget.value,command=target?slashDraft.value.trim():'';
 // Each pick with the place of its name in the text as sent (trimmed), in the order of their places.
 const lead=draft.value.length-draft.value.trimStart().length,picks=mention.current.value.map(m=>({id:m.id,title:m.title,at:m.at-lead})).sort((a,b)=>a.at-b.at);
 const here=()=>id.value===gid&&w.user.value?.id===owner;
 const clearSent=()=>{
  if(id.value===gid){if(editOf.value===edit)setDraft('',replyDraft.value===quote?null:replyDraft.value);}
  // Its picks go with it: a name typed there later is typed, not the one picked for this send.
  else{const kept=drafts.get(gid);if(kept?.edit===edit){drafts.delete(gid);mention.forget(gid);}}
 };
 sendingRooms.add(gid);
 let key,again=false;
 try{
  // A terminal command for one member runs in its terminal, which then opens; a skill
  // or anything else goes to it as a message, as in its own chat.
  if(target&&isAdmin.value){
   let found=null;try{found=await slash.resolveTerminal(command);}catch{found=null;}
   if(found==='stale'||!here())return;
   if(found){await commandInGroup(gid,target.member.id,command,text,picks);clearSent();if(id.value===gid)terminalFor.value=target.member;return;}
  }
  const print=await fingerprint([owner,gid,text,picks.map(p=>[p.at,p.id,p.title]),quote?.id||null]);
  const kept=unsentKept().find(r=>r.owner===owner&&r.gid===gid&&r.print===print);
  key=kept?.key||newGroupRequestId();again=!!kept;
  if(!kept)keepUnsent([...unsentKept(),{owner,gid,print,key,until:Date.now()+UNSENT_MS}]);
 }
 catch(e){f7.dialog.alert(ct(e.message),ct('傳送失敗'));return;}
 finally{sendingRooms.delete(gid);}
 if(key)await sendRecorded(gid,text,picks,quote,key,edit,clearSent,again);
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
 refresh(true).then(()=>{toBottom();checkUnsent(next);});
}
let cleanup,cleanupComposer,timer;
const onChanged=()=>{if(activeTab.value==='view-groups')refresh();};
onMounted(()=>{
 viewingGroup.value=id.value;
 if(room.value?.id!==id.value)room.value=null;
 refresh(true).then(()=>{toBottom();checkUnsent(id.value);});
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
