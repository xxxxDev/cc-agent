<template>
 <div class="toolbar messagebar">
  <!-- How far a message being sent has got is no longer a line over the box: the send button
       turns, and each attachment shows its own percent. It is still said to a screen reader. -->
  <span v-if="status" class="composer-status-said" role="status" aria-live="polite">{{status}}</span>
  <slot name="before-inner"/>
  <!-- The message being replied to: who wrote it and its first words on one line, an X
       or Escape to stop replying. -->
  <div v-if="reply" class="reply-draft" role="status"><i class="icon f7-icons reply-draft-icon" aria-hidden="true">arrowshape_turn_up_left</i><span class="reply-draft-line" role="button" tabindex="0" :title="ct('跳到這則訊息')" @click="showReplied($event)" @keydown.enter="showReplied($event)"><b class="reply-draft-label">{{ct('回覆：')}}</b><img v-if="reply.avatar" class="reply-draft-avatar" :src="reply.avatar" alt="" aria-hidden="true"><span v-if="reply.who" class="reply-draft-who">{{reply.who+' '}}</span><span class="reply-draft-text">{{reply.text}}</span></span><button type="button" class="reply-draft-cancel" :aria-label="ct('取消回覆')" @click="$emit('cancel-reply')"><i class="icon f7-icons">xmark</i></button></div>
  <div ref="pill" class="toolbar-inner composer-pill" :class="{'composer-tall':tall}">
   <div class="toolbar-pane composer-start" :class="{'composer-empty':!$slots['inner-start']}"><slot name="inner-start"/></div>
   <div ref="area" class="messagebar-area">
    <!-- The same text laid out again over the editor, invisible but for a capsule
         behind each name: the browser places it, so it stays with the text however
         the bar moves or scales. -->
    <div v-if="parts.some(x=>x.name)" ref="mirror" class="mention-mirror" aria-hidden="true" :style="mirrorBox"><template v-for="(x,i) in parts" :key="i"><span v-if="x.name" class="mention-capsule">{{x.text}}</span><template v-else>{{x.text}}</template></template></div>
    <div ref="editor" :id="editorId||undefined" class="chat-editor" contenteditable="plaintext-only"
     role="textbox" aria-multiline="true" :aria-label="placeholder" :data-placeholder="placeholder"
     :data-empty="empty" dir="auto" autocomplete="off" inputmode="text" enterkeyhint="enter"
     autocorrect="on" autocapitalize="sentences" spellcheck="true"
     @input="input" @compositionstart="compositionStart" @compositionend="compositionEnd" @blur="compositionLost"
     @keydown="keydown" @beforeinput="lineBreak" @pointerdown="caretMoved"/>
   </div>
   <div class="toolbar-pane composer-end" @click.capture="guardComposition"><slot name="inner-end"/></div>
  </div>
 </div>
</template>
<script setup>
import {ref,watch,onMounted,onBeforeUnmount,nextTick} from 'vue';
import {paintMentions} from '../js/mentionHighlight.js';
import {ct} from '../js/agent-i18n.js';
// editorId: the conversation page's own box is #cc-agent-prompt; a split-view cell's
// boxes, several on one page, have none.
// reply: {who,text} of the message being replied to, shown over the box; null for none.
// status: one line over the box while a message is being sent; empty for none.
const props=defineProps({value:{type:String,default:''},placeholder:String,highlights:{type:Array,default:()=>[]},editorId:{type:String,default:'cc-agent-prompt'},reply:{type:Object,default:null},status:{type:String,default:''}});
const emit=defineEmits(['update:value','keydown','cancel-reply']);
// The line over the box names the message being answered; a tap on it shows that message in
// this conversation or cell, as the quote line over a sent reply does. One not loaded (further back) is left alone.
function showReplied(e){const id=props.reply?.id;if(!id)return;const root=e.currentTarget.closest('.split-cell, .page')||document;const el=root.querySelector(`.message-list [data-message-id="${CSS.escape(id)}"]`);if(!el)return;el.scrollIntoView({block:'center',behavior:'smooth'});el.classList.remove('message-found');void el.offsetWidth;el.classList.add('message-found');setTimeout(()=>el.classList.remove('message-found'),2000);}
const editor=ref(null),area=ref(null),empty=ref(!props.value);
let composing=false;
// Deleting the last character leaves the browser's placeholder BR, which innerText
// reads as "\n": an editor with no text of its own is empty, so the placeholder returns.
function text(){const e=editor.value;return e?.textContent?e.innerText.replace(/\r\n?/g,'\n'):'';}
function input(){if(composing)return;const value=text();empty.value=!value;emit('update:value',value);mark();settleCaret();}
// Text an input method is still composing is not counted by input() until it commits,
// so the placeholder would sit over it: it goes as composition starts, and input()
// decides again when it ends (issue #7).
function compositionStart(){composing=true;empty.value=false;}
function compositionEnd(){composing=false;input();}
// A composition whose end never came (an iPhone's Zhuyin keyboard when the ＋ picker took the
// screen mid-word) left the box thinking it was still composing: no placeholder, its input
// and the send button ignored, until some later composition ended. Leaving the box, or the
// picker answering, ends it.
function compositionLost(){if(!composing)return;composing=false;input();}
// The reader moving the caret themself (a key that moves it, a shortcut, a tap or click in the box)
// ends a caret being settled (settleCaret below): where they put it is where it is, not the spot it
// was given back to (Command+Left within the settling moment left the @ menu open
// on the old spot). The keys the @ menu uses (up, down, Tab, Enter, Esc) are not counted.
const MOVES_CARET=new Set(['ArrowLeft','ArrowRight','Home','End','PageUp','PageDown']);
let caretMoves=0;
function caretMoved(){caretMoves++;const e=editor.value;if(e)delete e.dataset.caretSettling;}
function keydown(event){if(!['Shift','Control','Alt','Meta'].includes(event.key)&&(MOVES_CARET.has(event.key)||event.metaKey||event.ctrlKey||event.altKey))caretMoved();if(composing||event.isComposing||event.keyCode===229)return;if(event.key==='Escape'&&props.reply){event.preventDefault();emit('cancel-reply');return;}emit('keydown',event);}
// A line break is put in here rather than left to the browser: on an iPhone, after the second
// Enter the box grew a line but the caret stayed a line up, catching up only later. The break
// goes in at the caret; at the end of the text a second break holds the new empty line open
// (as the browser does itself), and the caret is set
// after the first in so many words, which an iPhone draws where it is.
function lineBreak(event){
 if(composing||event.isComposing||(event.inputType!=='insertLineBreak'&&event.inputType!=='insertParagraph'))return;
 const e=editor.value,sel=window.getSelection();
 if(!e||!sel||!sel.rangeCount||!e.contains(sel.getRangeAt(0).startContainer))return;
 event.preventDefault();
 const range=sel.getRangeAt(0);range.deleteContents();
 const br=document.createTextNode('\n');range.insertNode(br);
 const after=document.createRange();after.setStartAfter(br);after.collapse(true);
 // The caret's place as a count of characters, kept across normalize(), which merges nodes.
 const at=textOffset(e,after);
 // Nothing after the caret but an end the browser does not draw: the empty line needs one more.
 if(e.textContent.length===at)e.appendChild(document.createTextNode('\n'));
 e.normalize();
 sel.removeAllRanges();sel.addRange(rangeAt(e,at));
 input();
}
// The box grows or shrinks a line after a break or a deletion; an iPhone kept drawing the caret
// where it was before until something else moved it.
// Put back where it is once the new height is laid out, and once more a moment later.
function settleCaret(){
 const e=editor.value,sel=window.getSelection();
 if(!e||composing||!sel?.rangeCount||!sel.getRangeAt(0).collapsed||!e.contains(sel.getRangeAt(0).startContainer))return;
 const at=textOffset(e,sel.getRangeAt(0));
 // A touch screen's only: a mouse-and-keyboard browser draws its caret where it is, and the frame
 // without one is a frame the @ menu, which reads the caret, sees none.
 if(!navigator.maxTouchPoints)return;
 // Put back on the same spot changed nothing an iPhone noticed, with any keyboard: the caret
 // is taken away for a frame and given back, a real change of selection, which makes it draw
 // the caret anew.
 // While the caret is away, and a moment after, the editor says where it was (data-caret-settling):
 // the @ menu takes that for no caret or one at the very start, the browser's stand-in, so a tap
 // on a row then picks for the "@" the reader typed (on a touch screen the pick
 // landed before it, the caret read at 0 just after it was given back).
 const mark=String(at),settled=()=>{if(e.dataset.caretSettling===mark)delete e.dataset.caretSettling;};
 const again=()=>{if(document.activeElement!==e||composing)return;const s2=window.getSelection();if(!s2?.rangeCount)return;const r=s2.getRangeAt(0);if(!r.collapsed||textOffset(e,r)!==at)return;const length=e.textContent.length,moves=caretMoves;e.dataset.caretSettling=mark;setTimeout(settled,300);s2.removeAllRanges();requestAnimationFrame(()=>{if(document.activeElement!==e||composing||moves!==caretMoves)return;const s3=window.getSelection();
  // Chrome may put a caret of its own at the start of a focused editor left without one, within
  // that frame: it is not where the reader was, and the @ menu, which reads the caret, closed on
  // it, and a pick landed nowhere or before the "@". Put back as well.
  if(s3.rangeCount){const r3=s3.getRangeAt(0);if(!(r3.collapsed&&at>0&&textOffset(e,r3)===0&&e.textContent.length===length))return;s3.removeAllRanges();}
  s3.addRange(rangeAt(e,at));});};
 requestAnimationFrame(()=>requestAnimationFrame(again));
}
function textOffset(root,range){const r=document.createRange();r.setStart(root,0);try{r.setEnd(range.startContainer,range.startOffset);}catch{return root.textContent.length;}return r.toString().length;}
function rangeAt(root,offset){
 const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let left=offset;
 for(let n=walker.nextNode();n;n=walker.nextNode()){if(left<=n.data.length){const r=document.createRange();r.setStart(n,left);r.collapse(true);return r;}left-=n.data.length;}
 const r=document.createRange();r.selectNodeContents(root);r.collapse(false);return r;
}
function guardComposition(event){if(composing){event.preventDefault();event.stopPropagation();}}
function sync(value){
 if(!editor.value||composing)return;
 // Never replace the live DOM for an input echo: preserve selection and undo.
 if(text()!==value)editor.value.textContent=value;
 // Browsers can leave a placeholder BR after deleting the final character.
 if(!value&&editor.value.textContent==='')editor.value.replaceChildren();
 empty.value=!value;
}
watch(()=>props.value,sync);onMounted(()=>sync(props.value));
// An agent named with @ shows as a tag inside the text itself: the editor stays plain text, and the browser paints the names.
const own=Symbol('composer'),mirror=ref(null),parts=ref([]),mirrorBox=ref({});
function namesAt(t,names){
 const out=[];let plain='';
 for(let i=0;i<t.length;){
  const name=names.find(n=>t.startsWith(n,i)&&!/[\w-]/.test(t[i+n.length]||''));
  if(!name){plain+=t[i];i+=1;continue;}
  if(plain)out.push({text:plain});plain='';out.push({text:name,name:true});i+=name.length;
 }
 if(plain)out.push({text:plain});
 return out;
}
function mark(){
 if(!editor.value)return;
 const names=[...new Set(props.highlights.filter(Boolean))].sort((a,b)=>b.length-a.length),ranges=[];
 if(names.length){
  const walker=document.createTreeWalker(editor.value,NodeFilter.SHOW_TEXT);
  for(let node=walker.nextNode();node;node=walker.nextNode()){
   let at=0;
   for(const x of namesAt(node.data,names)){if(x.name){const r=document.createRange();r.setStart(node,at);r.setEnd(node,at+x.text.length);ranges.push(r);}at+=x.text.length;}
  }
 }
 paintMentions(own,ranges);
 parts.value=names.length&&ranges.length?namesAt(text(),names):[];
 place();measureTall();
}
// On a computer the box puts + and send on a row of their own once the text needs
// more than one line. Measured against
// the one-row text width whichever layout shows, so the two never take turns.
const pill=ref(null),tall=ref(false),wideMedia=typeof matchMedia==='function'?matchMedia('(min-width: 768px)'):null;let ruler=null;
function measureTall(){
 if(wideMedia&&!wideMedia.matches){tall.value=false;return;}
 const e=editor.value,p=pill.value,t=text();
 if(!e||!p||!t.trim()){tall.value=false;return;}
 if(t.replace(/\n$/,'').includes('\n')){tall.value=true;return;}
 const es=getComputedStyle(e),ps=getComputedStyle(p),px=v=>parseFloat(v)||0;
 const panes=[...p.children].filter(x=>x.classList.contains('toolbar-pane')).reduce((w,x)=>w+x.offsetWidth,0);
 const room=p.clientWidth-px(ps.paddingLeft)-px(ps.paddingRight)-panes-px(es.paddingLeft)-px(es.paddingRight);
 ruler??=document.createElement('canvas').getContext('2d');
 ruler.font=`${es.fontStyle} ${es.fontWeight} ${es.fontSize} ${es.fontFamily}`;
 tall.value=ruler.measureText(t.replace(/\n$/,'')).width>room-2;
}
// The mirror takes the editor's own box and scroll, from layout, not the screen.
function place(){
 const e=editor.value;if(!e)return;
 // And its padding as it is now: the box's own rules give the editor other padding in
 // some layouts (the text after the ＋, the card over the keyboard), and a mirror on the
 // token alone put the capsule a few pixels off its name.
 const cs=getComputedStyle(e);
 mirrorBox.value={top:e.offsetTop+'px',left:e.offsetLeft+'px',width:e.offsetWidth+'px',height:e.offsetHeight+'px',padding:`${cs.paddingTop} ${cs.paddingRight} ${cs.paddingBottom} ${cs.paddingLeft}`};
 nextTick(()=>{if(mirror.value)mirror.value.scrollTop=e.scrollTop;});
}
watch(()=>[props.value,props.highlights.join('\n')],()=>nextTick(mark));
let resized=null,widened=null;
onMounted(()=>{mark();editor.value?.addEventListener('scroll',place,{passive:true});if(typeof ResizeObserver!=='undefined'){resized=new ResizeObserver(place);resized.observe(editor.value);widened=new ResizeObserver(measureTall);widened.observe(pill.value);}});
onBeforeUnmount(()=>{paintMentions(own,[]);resized?.disconnect();widened?.disconnect();});
// A native sheet over the page (the + file picker: 照片圖庫／拍照或錄影／選擇檔案) can take the
// touch that ends a press, and Framework7's pressed look stayed on + after it. The box's
// buttons let go of it, and of focus, when the picker answers (change or cancel), when the page comes back, when a touch is cancelled, and on the next
// touch anywhere else; the editor keeps its focus.
const box=()=>pill.value?.closest?.('.messagebar');
let releaseLater=0;
function release(){
 const root=box();if(!root)return;
 root.querySelectorAll('.active-state').forEach(e=>e.classList.remove('active-state'));
 const a=document.activeElement;
 if(a&&a!==editor.value&&root.contains(a)&&a.matches?.('a,button'))a.blur();
}
// Twice: Framework7 marks a press again as a late touchend arrives, and clears it a tick after.
function releaseSoon(){release();clearTimeout(releaseLater);releaseLater=setTimeout(release,350);}
function fileAnswered(event){if(event.target?.matches?.('input[type=file]')){compositionLost();releaseSoon();}}
function pageBack(){if(document.visibilityState!=='hidden'){if(document.activeElement!==editor.value)compositionLost();releaseSoon();}}
function touchElsewhere(event){const root=box();if(!root)return;root.querySelectorAll('.active-state').forEach(e=>{if(!e.contains(event.target))e.classList.remove('active-state');});}
const releaseEvents=[[document,'change',fileAnswered,true],[document,'cancel',fileAnswered,true],[document,'visibilitychange',pageBack,false],[window,'focus',pageBack,false],[window,'pageshow',pageBack,false],[document,'touchcancel',releaseSoon,true],[document,'touchstart',touchElsewhere,{capture:true,passive:true}]];
onMounted(()=>releaseEvents.forEach(([t,n,f,o])=>t.addEventListener(n,f,o)));
onBeforeUnmount(()=>{clearTimeout(releaseLater);releaseEvents.forEach(([t,n,f,o])=>t.removeEventListener(n,f,o));});
</script>
<style scoped>
.messagebar-area {position:relative;}
/* Laid out exactly as the editor: same box, padding, border width, font and wrapping. */
.mention-mirror {position:absolute;z-index:1;pointer-events:none;box-sizing:border-box;overflow:hidden;
 padding:var(--f7-messagebar-textarea-padding);border:var(--f7-messagebar-textarea-border);border-color:transparent;
 font-family:inherit;font-size:var(--f7-messagebar-textarea-font-size);line-height:var(--f7-messagebar-textarea-line-height);
 white-space:pre-wrap;overflow-wrap:anywhere;color:transparent;}
.mention-capsule {border-radius:999px;background:rgba(10,132,255,.22);box-shadow:0 0 0 3px rgba(10,132,255,.22);-webkit-box-decoration-break:clone;box-decoration-break:clone;}
/* Same F7 Messagebar tokens as its textarea; the glass is the box's (below). */
.chat-editor {
 box-sizing:border-box;display:block;width:100%;min-height:var(--f7-messagebar-textarea-height);
 max-height:min(30vh,208px);overflow-y:auto;overscroll-behavior:contain;
 padding:var(--f7-messagebar-textarea-padding);border:var(--f7-messagebar-textarea-border);
 border-radius:var(--f7-messagebar-textarea-border-radius);background:var(--f7-messagebar-textarea-bg-color);
 color:var(--f7-messagebar-textarea-text-color);font-family:inherit;
 font-size:var(--f7-messagebar-textarea-font-size);line-height:var(--f7-messagebar-textarea-line-height);
 white-space:pre-wrap;overflow-wrap:anywhere;outline:none;user-select:text;-webkit-user-select:text;
}
/* As the attachments waiting above the box: a line in the box's column, the glass chip's
   tint, the quoted words cut to one line. */
.reply-draft {position:relative;z-index:2;display:flex;align-items:center;gap:8px;box-sizing:border-box;min-width:0;margin:0 calc(12px + var(--f7-safe-area-right,0px)) 8px calc(12px + var(--f7-safe-area-left,0px));padding:6px 6px 6px 12px;border-radius:var(--cc-radius-card,16px);background:var(--f7-glass-bg-color,var(--cc-glass-fill-subtle));box-shadow:var(--f7-glass-shadow,none);backdrop-filter:saturate(180%) blur(16px);-webkit-backdrop-filter:saturate(180%) blur(16px);color:var(--cc-color-text);font-size:14px;line-height:20px;}
.reply-draft-line {cursor:pointer;}
.reply-draft-avatar {width:16px;height:16px;margin-right:4px;border-radius:38%;object-fit:cover;vertical-align:-3px;}
.reply-draft-icon {flex:none;font-size:16px;color:#0a84ff;}
.reply-draft-line {flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.reply-draft-label {font-weight:600;color:#0a84ff;}
.reply-draft-who {font-weight:600;}
.reply-draft-text {color:var(--cc-color-text-secondary);}
.reply-draft-cancel {flex:none;display:flex;align-items:center;justify-content:center;width:28px;height:28px;margin:0;padding:0;border:0;border-radius:50%;background:transparent;color:var(--cc-color-text-secondary);cursor:pointer;}
.reply-draft-cancel .icon {font-size:16px;}
@media (hover:hover) and (pointer:fine) {.reply-draft-cancel:hover {background:color-mix(in srgb,currentColor 14%,transparent);}}
@media (min-width:768px) {.reply-draft {margin:0 calc(16px + var(--f7-safe-area-right,0px)) 8px calc(16px + var(--f7-safe-area-left,0px));}}
.composer-status-said {position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap;}
.chat-editor[data-empty="true"]::before {content:attr(data-placeholder);color:var(--f7-messagebar-textarea-placeholder-color);pointer-events:none;position:absolute;}
</style>
<style>
/* Painted by the browser over the plain text, so it has no box of its own: a tint
   and the tag colour, as the chips and the bubbles' tags have. */
::highlight(cc-mention) {color:#4da3ff;}
/* One rounded box holding +, the text and send, on a phone and a computer alike. On a phone, while the keyboard is up
   (the page's conversation-keyboard, from conversationViewport.js), it becomes a
   two-row card on top of the keyboard: the text above, + and send below. On a
   computer it takes that shape once the text needs more than one line
   (composer-tall). Unscoped, as Vue's scoped :global(.x) .y compiles to .x alone. */
.messagebar:has(> .toolbar-inner.composer-pill) {--f7-messagebar-textarea-padding:10px 8px 6px;}
.toolbar.messagebar > .toolbar-inner.composer-pill {
 display:grid;grid-template-columns:auto minmax(0,1fr) auto;grid-template-areas:"start area end";align-items:end;
 width:auto;margin:0 calc(12px + var(--f7-safe-area-right)) 12px calc(12px + var(--f7-safe-area-left));padding:4px;
 border-radius:24px;
 /* The glass of F7's round bar buttons (.ios .toolbar-pane, the navbar's sides). It was
    meant for the field by a scoped :global(.ios) .chat-editor rule, which compiled to
    .ios alone and so painted the page root instead. */
 background-color:var(--f7-glass-bg-color);box-shadow:var(--f7-glass-shadow);backdrop-filter:saturate(180%) blur(16px);-webkit-backdrop-filter:saturate(180%) blur(16px);
 transition:margin .22s ease,padding .22s ease,border-radius .22s ease;
}
.composer-pill > .composer-start {grid-area:start;}
.composer-pill > .messagebar-area {grid-area:area;}
.composer-pill > .composer-end {grid-area:end;}
.composer-pill > .toolbar-pane {height:auto;width:auto;align-self:end;background:none;box-shadow:none;backdrop-filter:none;-webkit-backdrop-filter:none;}
.composer-pill > .composer-empty {display:none;}
.composer-pill .chat-editor {background:transparent;border-radius:0;}
.composer-pill > .composer-empty + .messagebar-area .chat-editor {padding-left:12px;}
/* On one row the text starts right after the ＋ (it sat too
   far from the left); the two-row card keeps its own inset. */
.chat-page:not(.conversation-keyboard) .toolbar-inner.composer-pill:not(.composer-tall) > .composer-start:not(.composer-empty) + .messagebar-area .chat-editor {padding-left:2px;}
.toolbar.messagebar .toolbar-inner.composer-pill:not(.composer-tall) > .composer-start .link {margin-right:0;}
.chat-page:not(.conversation-keyboard) .toolbar.messagebar > .toolbar-inner.composer-pill:not(.composer-tall) {column-gap:4px;}
/* Inside the glass box + and send are plain icons:
   no button of their own, a 40px target, feedback by opacity only. Send becomes a
   small filled circle once there is something to send. */
.composer-pill > .toolbar-pane .link {transition:opacity .15s ease;}
.composer-pill > .toolbar-pane .link:active {opacity:.5;}
@media (hover:hover) and (pointer:fine) {.composer-pill > .toolbar-pane .link:not(.disabled):hover {opacity:.7;}}
.toolbar.messagebar .composer-pill > .composer-end .link.icon-only:not(.disabled) {width:36px;min-width:36px;height:36px;min-height:36px;margin:2px;border-radius:50%;background:var(--cc-color-text);color:var(--f7-page-bg-color);}
.toolbar.messagebar .composer-pill > .composer-end .link.icon-only:not(.disabled) .icon {font-size:20px;}
@media (max-width:767px) {
 .chat-page.conversation-keyboard .toolbar.messagebar > .toolbar-inner.composer-pill {
  grid-template-columns:auto 1fr auto;grid-template-areas:"area area area" "start . end";margin:0 8px 8px;padding:6px;
 }
 .chat-page.conversation-keyboard .composer-pill .chat-editor {padding-left:12px;padding-right:12px;}
 .chat-page.conversation-keyboard .composer-pill > .toolbar-pane {animation:composer-row-in .22s ease-out;}
}
/* The computer's box keeps the old bar's column: 16px in from each side. */
@media (min-width:768px) {
 .messagebar:has(> .toolbar-inner.composer-pill) {--f7-messagebar-textarea-padding:10px 12px 6px;}
 .toolbar.messagebar > .toolbar-inner.composer-pill {margin:0 calc(16px + var(--f7-safe-area-right)) 16px calc(16px + var(--f7-safe-area-left));}
 .toolbar.messagebar > .toolbar-inner.composer-pill.composer-tall {grid-template-columns:auto 1fr auto;grid-template-areas:"area area area" "start . end";padding:6px 4px;}
 .composer-pill.composer-tall > .toolbar-pane {animation:composer-row-in .22s ease-out;}
}
@keyframes composer-row-in {from{opacity:0;transform:translateY(-6px);}}
@media (prefers-reduced-motion:reduce) {
 .toolbar.messagebar > .toolbar-inner.composer-pill {transition:none;}
 .chat-page.conversation-keyboard .composer-pill > .toolbar-pane,.composer-pill.composer-tall > .toolbar-pane {animation:none;}
}
</style>
