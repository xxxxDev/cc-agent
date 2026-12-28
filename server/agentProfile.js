// What an agent may be set to run on. Ordinary members get the production
// models and the two efforts the product is tuned for; an admin (the person who
// carries the consequence of the choice, and who creates every agent)
// gets Fable and the CLI's full effort range (claude --effort: low, medium, high,
// xhigh, max).
//
// callerRole is a separate argument and is never read from the input, because the
// input is the request body: taking the role from there would let anyone select
// an admin-only model by sending role:'admin'. limits is too (agentStore.memberLimits): what
// the caller's own role lets them choose for an agent they made: models, null for a member's
// usual ones, and scope, the most it may reach.
const agentAccess=require('./agentAccess');
// The choices are the ones Claude Code's own menu lists (claudeModels.js), so
// they follow it without a change here. A member's leave out Fable. Kept: no longer listed but
// still served, so saving one is still taken (claudeModels.accepted).
const claudeModels=require('./claudeModels');
const EFFORTS=['medium','high'];
const ADMIN_EFFORTS=['low','medium','high','xhigh','max'];
const allowed=(role,member,admin)=>role==='admin'?admin:member;
// A model Claude Code has moved past runs on its successor: an agent on Opus 5 is on
// Opus 5.6, however it comes back: stored, restored
// from the deleted list, provisioned from a template or brought in by an import.
// Sonnet 5 goes to Sonnet 5.6 the same way; an agent on a 5.5 stays on it. Where the account
// no longer has the 5.6, it is the first of the same family that the account has, its menu's
// before what left it (within: a further limit on that, such as a role's models; null when none
// of the family is left). A stored one with none stays as it is, never on another family.
const SUCCESSORS={'claude-opus-5':'claude-opus-5-6','claude-sonnet-5':'claude-sonnet-5-6'};
function within(model,may=()=>true){
 if(typeof model!=='string'||!Object.hasOwn(SUCCESSORS,model))return model;
 const family=model.slice(0,model.lastIndexOf('-')+1),open=claudeModels.accepted(true).filter(m=>m.startsWith(family)&&may(m));
 return open.includes(SUCCESSORS[model])?SUCCESSORS[model]:open[0]||null;
}
const successor=model=>within(model)||model;
// The models a role lists, as ones that can be run now; null where it sets none.
const roleModels=limits=>limits?.models?.map(successor)||null;
// The same for a stored agent. One its member made (selfMade) goes within their role's models,
// read now, and keeps its own while they cannot be read, the account is not there, or none of
// the family is among them. Any other is an admin's, a template's too: not held to the role.
function successorFor(c){
 if(!c.selfMade||!Object.hasOwn(SUCCESSORS,c.model))return successor(c.model);
 try{
  if(!require('./stores').usersDB.getAllData().some(u=>u._id===c.owner))return c.model;
  const own=roleModels(require('./services/roles').forAccount(c.owner));
  return within(c.model,m=>!own||own.includes(m))||c.model;
 }catch{return c.model;}
}
const NONE_LEFT={'claude-opus-5':'你的角色目前沒有可用的 Opus 模型，請改選其他模型，或聯絡管理員。','claude-sonnet-5':'你的角色目前沒有可用的 Sonnet 模型，請改選其他模型，或聯絡管理員。'};
function profile(c={}){return {title:c.title===undefined?'':storedName(c.title),description:c.description||'',memory:c.memory||'',model:successorFor(c)||claudeModels.sonnet(),effort:c.effort||'high',access:agentAccess.of(c)};}
// Model ids are data passed to native Claude, never a provider or launch command.
const isClaude=model=>typeof model==='string'&&/^claude-[a-z0-9][a-z0-9.-]{0,80}$/.test(model);
// What an agent runs when its saved model is not a Claude model: the newest Opus. Given
// profile()'s model, which is a superseded one only where it is to stay.
function fit(model){return isClaude(model)?model:claudeModels.opus();}
// An agent's name is one line: it goes into notes to agents, lists and logs, where a line
// break could start a line of its own. Every place that sets one asks titleOf; oneLine is for a
// name taken from a message, or stored before this was checked.
const BREAKS=/[\p{Cc}\p{Zl}\p{Zp}]+/gu;
// Format characters that do not show are left out of a name: zero-width ones and ones that turn the
// direction of the text make one name look like another. A joiner stays where the writing needs it:
// between two emoji (a family, a profession), beside an Indic vowel sign or virama, and between
// Arabic letters (Persian). None of these counts a character that is itself left out.
const JOINS=String.raw`(?<=\p{Extended_Pictographic}[\uFE0F\p{Emoji_Modifier}]*)\u200D(?=\p{Extended_Pictographic})|(?<=(?!\p{Script=Inherited})\p{M})[\u200C\u200D]|[\u200C\u200D](?=(?!\p{Script=Inherited})\p{M})|(?<=(?!\p{Cf})\p{scx=Arab})[\u200C\u200D](?=(?!\p{Cf})\p{scx=Arab})`;
const UNSEEN=new RegExp(String.raw`(?=\p{Default_Ignorable_Code_Point})(?=\p{Cf})(?!${JOINS})\p{Cf}`,'gu');
const seen=value=>value.replace(UNSEEN,'');
const oneLine=value=>seen(String(value||'')).replace(BREAKS,' ').trim();
// A name as it was stored before names were checked, wherever it is read: one line, what is past
// the limit cut off and marked, and a nameless agent called what a new one is.
const NAME_MAX=80,UNNAMED='新的對話';
function storedName(value){
 const line=oneLine(value);if(line.length<=NAME_MAX)return line||UNNAMED;
 let kept='';for(const ch of line){if((kept+ch).length>=NAME_MAX)break;kept+=ch;}
 return oneLine(kept)+'…';
}
// The name an agent has, sent back as it is stored or as it is read. A longer one that is only cut
// to the same is a new name.
const sameName=(value,stored)=>typeof value==='string'&&!!oneLine(value)&&[oneLine(stored),storedName(stored)].includes(oneLine(value));
function titleOf(value){
 const refuse=message=>{throw Object.assign(new Error(message),{status:400});};
 if(typeof value!=='string')refuse('Agent name must be text');
 const title=seen(value).trim();
 if(!title)refuse('請輸入 Agent 名稱，不能空白');
 if(title.length>NAME_MAX)refuse('Agent 名稱最多 80 個字元，請縮短');
 if(title!==title.replace(BREAKS,' '))refuse('名稱只能有一行，不能有換行或控制字元');
 return title;
}
function validate(input={},base={},callerRole,limits=null){
 if(!input||typeof input!=='object'||Array.isArray(input))throw Object.assign(new Error('Profile must be an object'),{status:400});
 if(Object.hasOwn(input,'launchCommand'))throw Object.assign(new Error('Agents start with native claude; launchCommand is not supported'),{status:400});
 const was=profile(base),p={...was,...Object.fromEntries(Object.entries(input).filter(([k])=>['title','description','memory','model','effort'].includes(k)))};
 // The setting already on the agent always stays selectable, so an admin-only
 // choice does not trap its owner: a demoted admin can still rename or edit the
 // memory of an agent they made, they simply cannot pick that model again.
 const models=(callerRole!=='admin'&&roleModels(limits)||claudeModels.accepted(callerRole==='admin')).concat(isClaude(base.model)?[was.model]:[]);
 p.model=input.model===undefined?fit(p.model):within(input.model,m=>models.includes(m))||(input.model===base.model?was.model:null);
 // What an agent can reach is an admin's to set, or its maker's within their role's limit.
 // A member's client sends the profile back whole, so an unchanged scope is fine; a
 // different one is refused. One that cannot be used (agentAccess.broken) is compared and kept as
 // it is written.
 const unusable=agentAccess.broken(base).length>0;if(unusable)p.access=agentAccess.shown(base);
 if(input.access!==undefined&&!(unusable&&agentAccess.asWritten(input.access,base))){
  const notTheirs=()=>Object.assign(new Error('Only an admin can change what an agent can reach'),{status:403}),beyondRole=()=>Object.assign(new Error('這超出你的角色允許的範圍。'),{status:403,code:'ROLE_SCOPE'});
  if(callerRole!=='admin'&&agentAccess.beyond(input.access,limits?.scope,p.access))throw limits?beyondRole():notTheirs();
  let next=agentAccess.normalize(input.access);
  if((unusable||!agentAccess.same(next,p.access))&&callerRole!=='admin'){
   if(!limits)throw notTheirs();
   // Kept in the role's own spelling of each folder, which is where it really is.
   const lost=[];next=agentAccess.capped(next,limits.scope,base.accessAdded,lost);
   if(lost.length)throw beyondRole();
  }
  p.access=next;
 }
 p.title=base.title!==undefined&&sameName(p.title,base.title)?storedName(base.title):titleOf(p.title);
 for(const [key,max] of [['description',4000],['memory',20000]]){if(typeof p[key]!=='string'||p[key].length>max)throw Object.assign(new Error(`${key}: maximum ${max} characters`),{status:400});}
 if(p.model===null&&Object.hasOwn(NONE_LEFT,input.model))throw Object.assign(new Error(NONE_LEFT[input.model]),{status:400,code:'MODEL_UNAVAILABLE'});
 const efforts=allowed(callerRole,EFFORTS,ADMIN_EFFORTS).concat(base.effort?[base.effort]:[]);
 if(!models.includes(p.model)||!efforts.includes(p.effort))throw Object.assign(new Error('Invalid model or effort'),{status:400});
 return p;
}
module.exports={profile,validate,titleOf,oneLine,storedName,successorFor,fit,EFFORTS,ADMIN_EFFORTS,
 get MODELS(){return claudeModels.current().member;},get ADMIN_MODELS(){return claudeModels.current().admin;},get KEPT_MODELS(){return claudeModels.current().kept;},get DEFAULT_MODEL(){return claudeModels.sonnet();}};
