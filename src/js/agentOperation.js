// What Agent Profile and the operation shield show for one agent, and the waits
// behind starting, compacting and handing over: the conversation page
// (js/agent-chat.js) and a split-view cell (js/cellAgent.js) use the same ones, so
// the two never drift apart.
import {ct,duration} from './agent-i18n.js';
import {estimatedCost} from './usageCost.js';
import {api} from './api.js';
import {ref,watch} from 'vue';

export function statusLabel(d) {
 return ({'awaiting-workspace':ct("等待工作目錄確認"),'awaiting-confirmation':ct("等待本機 Channel 確認"),starting:ct("Claude agent 喚醒中"),ready:d?.mode==='demo'?ct("模擬助手已就緒"):d?.mode==='command'?ct('待命中'):d?.connected?ct("Claude 已連線"):ct("正在確認連線…"),busy:ct("正在思考與處理…"),stopped:d?.dormant?ct("已接續，等第一則訊息再啟動"):ct("已暫停"),error:ct("需要重新連線"),'handing-off':ct("正在交接…")}[d?.phase]||ct("準備中"));
}

// Tokens are exact; the dollar figure is derived from them, so keep them together.
export function usageRows(u) {
 if(!u)return null;
 const n=x=>Number(x||0).toLocaleString('en-US');
 return {total:n(u.tokens.total),io:n(u.tokens.input)+' / '+n(u.tokens.output),cache:n(u.tokens.cacheRead)+' / '+n(u.tokens.cacheWrite),cost:estimatedCost(u,ct),turns:n(u.turns)};
}

// The shield over a busy agent: kind is agentActivity()'s answer, op the operation
// this page started, if any.
export function operationTitle(kind) {
 // No "…" at the end: the spinner above says it is under way, and the steps under it have their
 // own marks.
 return ct(kind==='compact'?'正在整理對話記憶':kind==='rotate'?'正在接續新 session':'Agent 喚醒中');
}
// done / in progress / not started, matching the rotate list's existing marks.
const step=(done,active)=>done?'✓ ':active?'⋯ ':'○ ';
export function operationSteps(d, kind, op) {
 // Waking an agent (creating one, or reconnecting a stopped one) is only ever
 // locked in these two phases, so report them instead of only spinning. The
 // awaiting-workspace/confirmation gates deliberately do not lock the page.
 if(kind==='start'){
  const session=d.phase==='ready';
  return [step(session,true)+ct('啟動 Claude'),step(false,session)+ct('確認連線')];
 }
 // How long it has run; its percentage, from Claude Code's own screen, is a bar.
 if(kind==='compact'){const since=Date.parse(d.compactingSince||'');return Number.isFinite(since)?[ct('已進行')+' '+duration(Math.max(0,Math.round((Date.now()-since)/1000)))]:[];}
 if(kind!=='rotate'&&!(op&&d?.generation>op.generation))return [];
 const started=op?d?.generation>op.generation:d?.phase==='starting';
 return [(started?'✓ ':'⋯ ')+ct('整理並保存交接資料'),(started?'✓ ':'○ ')+ct('啟動新的 session'),(started?'⋯ ':'○ ')+ct('載入交接內容並確認連線')];
}
// A wake's second step was never seen ticked: the shield closed the moment it was done. When the same agent goes from waking to connected, the steps
// tick one after the other before the shield goes: the first alone for a moment when the
// session and the connection came at once, then both for
// half a second. Not when it stopped or failed instead. The ref is 0 (nothing to show), 1 (the
// first ticked) or 2 (both).
export const WAKE_HOLD_MS=500,WAKE_FIRST_MS=450;
export const wakeDoneSteps=(stage=2)=>['✓ '+ct('啟動 Claude'),(stage>=2?'✓ ':'⋯ ')+ct('確認連線')];
export function useWakeDone(agent,kind,{first=WAKE_FIRST_MS,hold=WAKE_HOLD_MS}={}){
 const stage=ref(0);let timer,ticked=false;
 watch(()=>[agent()?.id,kind(),agent()?.phase],([id,now,phase],[was,before]=[])=>{
  if(id!==was){clearTimeout(timer);stage.value=0;ticked=false;}
  if(now==='start'){if(before!=='start'){clearTimeout(timer);stage.value=0;ticked=false;}if(phase==='ready')ticked=true;return;}
  if(id!==was||before!=='start')return;
  clearTimeout(timer);stage.value=0;
  const d=agent(),shown=ticked;ticked=false;
  if(now||!d?.connected||!['ready','busy'].includes(d.phase))return;
  const both=()=>{stage.value=2;timer=setTimeout(()=>{stage.value=0;},hold);};
  if(shown)both();else{stage.value=1;timer=setTimeout(both,first);}
 });
 return stage;
}
// A compaction's progress as Claude Code draws it in its terminal, read off that
// screen by the server; null until it shows.
export function operationPercent(d, kind) {
 return kind==='compact'&&Number.isFinite(d?.compactPercent)?d.compactPercent:null;
}

// Start, compact or hand over, then wait until the agent is ready again: each
// answer goes to update(); current() false stops the wait without a word. Returns
// the ready agent, with a warning it still carries as lastError, or throws.
export async function settleOperation(id, kind, body, {current, update}) {
 const until=Date.now()+120000;
 // A message already in line goes in the moment the session is ready, so the agent is busy before
 // it is ever seen ready here, and the waking shield stayed over an agent at work: busy counts
 // too, once it was seen starting.
 let started=false;
 let d=await api('/conversations/'+id+'/'+kind,{method:'POST',body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
 while(current()){
  update(d);
  if(['error','stopped','awaiting-workspace','awaiting-confirmation'].includes(d.phase))throw new Error(d.lastError||ct('Agent 尚未就緒，請稍後重新確認。'));
  if(d.phase==='starting')started=true;
  if((d.phase==='ready'||started&&d.phase==='busy')&&d.connected&&!d.pendingRotation&&!d.compacting)return d;
  if(Date.now()>=until)throw new Error(ct('操作等待逾時，請查看此 Agent 狀態後再操作。'));
  await new Promise(resolve=>setTimeout(resolve,700));
  if(!current())return null;
  d=await api('/conversations/'+id,{signal:AbortSignal.timeout(Math.min(15000,Math.max(1,until-Date.now())))});
 }
 return null;
}

// Agent Profile's draft, taken when it opens, and what of it is saved. The subagents'
// model and effort (null: following the admin page) and the auto-compact timing
// ('follow', null for Claude Code's default, or a preset) are in it where they apply,
// and so are the compact-and-continue threshold (null follows the setting) and the
// wrap-up check: every row is saved with the rest, nothing on its own.
export function profileDraftOf(d) {
 const access=d.access||{allow:[],exclude:[],domains:[]};
 if(d.mode==='command')return {title:d.title,description:d.description||'',access,profileVersion:d.profileVersion};
 return {title:d.title,description:d.description||'',memory:d.memory||'',model:d.model,effort:d.effort,access,profileVersion:d.profileVersion,
  ...(d.subagentsApply?{subagents:d.subagents?{...d.subagents}:null}:{}),
  ...(d.autoCompactApply?{autoCompact:d.autoCompactOwn?(d.autoCompact??null):'follow'}:{}),
  threshold:d.thresholdOwn?d.threshold:null,wrapUp:d.wrapUp!==false};
}
// What a draft would save, to tell whether it was changed: keys in one order, the
// version left out.
const sorted=v=>Array.isArray(v)?v.map(sorted):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>[k,sorted(v[k])])):v;
const same=(a,b)=>JSON.stringify(sorted(a))===JSON.stringify(sorted(b));
export function profileKey(profile) {
 if(!profile)return '';
 const {profileVersion,...rest}=followSetting(profile);
 return JSON.stringify(sorted(rest));
}
// What a save sends: only the fields changed from base, with the draft's version, so a
// draft taken before something was changed elsewhere does not put the old values back.
export function profileChanges(draft,base) {
 const next=followSetting(draft),was=base?followSetting(base):{};
 const body={profileVersion:draft.profileVersion};
 for(const [k,v] of Object.entries(next))if(k!=='profileVersion'&&v!==undefined&&!same(v,was[k]))body[k]=v;
 return body;
}
// A save refused as out of date: the changes made here, from the draft against what it
// was taken from, go onto a draft of the agent as it is now. A field changed there too,
// to something else, is a conflict: the value typed here stays in the draft, and it is
// named.
export function mergeProfile(draft,base,fresh) {
 const mine=profileChanges(draft,base),now=followSetting(fresh),was=base?followSetting(base):{};
 const merged={...fresh},conflicts=[];
 for(const k of Object.keys(mine)){if(k==='profileVersion')continue;merged[k]=draft[k];if(!same(now[k],was[k])&&!same(now[k],mine[k]))conflicts.push(k);}
 return {draft:merged,conflicts};
}
export function followSetting(profile) {
 return {...profile};
}

// The agent's own picture, from Agent Profile. It is cut to a centred square and shrunk before it leaves the device: 256 pixels is
// more than anywhere shows it, and it keeps the upload far under the server's limit.
// Anything the browser can draw is accepted here, a phone photo included; what
// arrives is always a PNG.
export async function squarePicture(file) {
 let bitmap;
 try{bitmap=await createImageBitmap(file);}catch{throw new Error(ct('無法讀取這張圖片'));}
 const side=Math.min(bitmap.width,bitmap.height),size=Math.min(256,side);
 const canvas=document.createElement('canvas');canvas.width=canvas.height=size;
 canvas.getContext('2d').drawImage(bitmap,(bitmap.width-side)/2,(bitmap.height-side)/2,side,side,0,0,size,size);
 bitmap.close?.();
 return new Promise((ok,no)=>canvas.toBlob(blob=>blob?ok(blob):no(new Error(ct('無法讀取這張圖片'))),'image/png'));
}
