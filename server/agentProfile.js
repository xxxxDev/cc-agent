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
// Opus 5.5, however it comes back: stored, restored
// from the deleted list, provisioned from a template or brought in by an import.
// Sonnet 5 went the same way for Sonnet 5.5. Since the 5.6s both go to those; an agent on a
// 5.5 stays on it.
const SUCCESSORS={'claude-opus-5':'claude-opus-5-6','claude-sonnet-5':'claude-sonnet-5-6'};
const successor=model=>SUCCESSORS[model]||model;
function profile(c={}){return {title:c.title||'',description:c.description||'',memory:c.memory||'',model:successor(c.model)||claudeModels.sonnet(),effort:c.effort||'high',access:agentAccess.of(c)};}
// Model ids are data passed to native Claude, never a provider or launch command.
const isClaude=model=>typeof model==='string'&&/^claude-[a-z0-9][a-z0-9.-]{0,80}$/.test(model);
// What an agent runs when its saved model is not a Claude model: the newest Opus.
function fit(model){return isClaude(model)?successor(model):claudeModels.opus();}
// An agent's name is one line: it goes into notes to agents, lists and logs, where a line
// break could start a line of its own. Every place that sets one asks titleOf; oneLine is for a
// name taken from a message, or stored before this was checked.
const BREAKS=/[\p{Cc}\p{Zl}\p{Zp}]+/gu;
const oneLine=value=>String(value||'').replace(BREAKS,' ').trim();
function titleOf(value){
 const refuse=message=>{throw Object.assign(new Error(message),{status:400});};
 if(typeof value!=='string')refuse('Agent name must be text');
 const title=value.trim();
 if(!title)refuse('Agent name is required');
 if(title.length>80)refuse('title: maximum 80 characters');
 if(title!==title.replace(BREAKS,' '))refuse('名稱只能有一行，不能有換行或控制字元');
 return title;
}
function validate(input={},base={},callerRole,limits=null){
 if(!input||typeof input!=='object'||Array.isArray(input))throw Object.assign(new Error('Profile must be an object'),{status:400});
 if(Object.hasOwn(input,'launchCommand'))throw Object.assign(new Error('Agents start with native claude; launchCommand is not supported'),{status:400});
 const p={...profile(base),...Object.fromEntries(Object.entries(input).filter(([k])=>['title','description','memory','model','effort'].includes(k)))};
 p.model=input.model===undefined?fit(p.model):successor(p.model);
 // What an agent can reach is an admin's to set, or its maker's within their role's limit.
 // A member's client sends the profile back whole, so an unchanged scope is fine; a
 // different one is refused.
 if(input.access!==undefined){
  const notTheirs=()=>Object.assign(new Error('Only an admin can change what an agent can reach'),{status:403}),beyondRole=()=>Object.assign(new Error('這超出你的角色允許的範圍。'),{status:403,code:'ROLE_SCOPE'});
  if(callerRole!=='admin'&&agentAccess.beyond(input.access,limits?.scope,p.access))throw limits?beyondRole():notTheirs();
  let next=agentAccess.normalize(input.access);
  if(!agentAccess.same(next,p.access)&&callerRole!=='admin'){
   if(!limits)throw notTheirs();
   // Kept in the role's own spelling of each folder, which is where it really is.
   const lost=[];next=agentAccess.capped(next,limits.scope,base.accessAdded,lost);
   if(lost.length)throw beyondRole();
  }
  p.access=next;
 }
 p.title=titleOf(p.title);
 for(const [key,max] of [['description',4000],['memory',20000]]){if(typeof p[key]!=='string'||p[key].length>max)throw Object.assign(new Error(`${key}: maximum ${max} characters`),{status:400});}
 // The setting already on the agent always stays selectable, so an admin-only
 // choice does not trap its owner: a demoted admin can still rename or edit the
 // memory of an agent they made, they simply cannot pick that model again.
 const models=(callerRole!=='admin'&&limits?.models?.map(successor)||claudeModels.accepted(callerRole==='admin')).concat(isClaude(base.model)?[successor(base.model)]:[]);
 const efforts=allowed(callerRole,EFFORTS,ADMIN_EFFORTS).concat(base.effort?[base.effort]:[]);
 if(!models.includes(p.model)||!efforts.includes(p.effort))throw Object.assign(new Error('Invalid model or effort'),{status:400});
 return p;
}
module.exports={profile,validate,titleOf,oneLine,successor,fit,EFFORTS,ADMIN_EFFORTS,
 get MODELS(){return claudeModels.current().member;},get ADMIN_MODELS(){return claudeModels.current().admin;},get KEPT_MODELS(){return claudeModels.current().kept;},get DEFAULT_MODEL(){return claudeModels.sonnet();}};
