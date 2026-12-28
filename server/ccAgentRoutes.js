const agents=require('./agentStore');
const attachments=require('./attachments');
const roles=require('./services/roles');
const agentProfile=require('./agentProfile');
const express=require('express');
const {verifyToken}=require('./middlewares/authMiddleware');
const {jsonBodyErrorHandler}=require('./middlewares/requestGuards');const {DIAGNOSTIC_REPORTS_PATH}=require('./diagnosticReports');
exports.installBridge=app=>{
app.use('/bridge',(req,res,next)=>{res.setHeader('Cache-Control','no-store');if(req.headers.origin)return res.status(403).end();next();});
// The answering side's key for the other machine's forced command (peer link).
try{agents.peerKey();}catch(e){console.error('peer key:',e.message);}
// The other machine's exchange (peer link), before the per-agent route would take it.
app.post('/bridge/peer/exchange',(req,res,next)=>{try{res.json(agents.peerExchange((req.headers.authorization||'').replace(/^Bearer /,''),req.body||{}));}catch(e){next(e);}});
app.all('/bridge/peer/:any',(req,res)=>res.status(404).json({message:'Not found'}));
app.all('/bridge/:id/:action',(req,res,next)=>{try{
 const c=agents.byToken(req.params.id,(req.headers.authorization||'').replace(/^Bearer /,''));
 // A poll the channel already gave up on (a computer so loaded the answer came after its
 // timeout) is not answered with a message: nobody is there to take it. One whose answer does
 // not get through puts its message back in line (agentStore pollLost).
 if(req.params.action==='poll'){
  // The connection itself (req.destroyed turns true once the body has been read).
  if(res.destroyed||req.socket?.destroyed)return;
  const r=agents.bridge(c,'poll',req.method==='GET'?req.query:req.body);
  const id=r?.message?.id;
  if(id)res.on('close',()=>{if(!res.writableFinished){try{agents.pollLost(c,id);}catch(e){console.error(`poll lost for ${c.id}: ${e.message}`);}}});
  res.json(r);return;
 }
 res.json(agents.bridge(c,req.params.action,req.method==='GET'?req.query:req.body));
}catch(e){next(e);}});

};
exports.installAgentRoutes=app=>{app.use('/api/groups',verifyToken);app.use('/api/preferences',verifyToken);
// An account whose role has no agents (services/roles.js) gets an empty list and is refused
// everything else here, whatever its sign-in began with. All that is not an admin's alone is
// named: conversations with their messages and files, the list's order, schedules, diagnostics.
app.use(['/api/conversations','/api/agent-list','/api/schedules','/api/agent-templates',DIAGNOSTIC_REPORTS_PATH],verifyToken,(req,res,next)=>{try{
 req.may=roles.forAccount(req.userId);
 if(req.may?.agents!==false)return next();
 if(req.baseUrl==='/api/conversations'&&req.path==='/'&&req.method==='GET')return res.json({conversations:[],permissions:req.may});
 res.status(403).json({message:'這個帳號的角色不能使用 Agent。',code:'ROLE_NO_AGENTS'});
}catch(e){next(e);}});
const adminOnly=(req,res,next)=>req.role==='admin'?next():res.status(403).json({message:'Admin only'});
// The peer link (docs/PEER-LINK.md): pairing this machine with another, and an
// agent opened to it. Whatever widens it asks for the admin's password and code again;
// pausing does not.
{
const auth=require('./controllers/authController');
const again=how=>async(req,res,next)=>{try{if(await auth.adminAgain(req,res,how,'peer-link'))next();}catch(e){next(e);}};
const done=(req,res,v)=>{auth.adminGranted(req,'peer-link');res.json(v);};
const kept=(req,next)=>e=>{auth.adminKept(req);next(e);};
const peerRoutes=[verifyToken,adminOnly,(req,res,next)=>{res.set('Cache-Control','private, no-store');next();}];
app.get('/api/peer-link',...peerRoutes,(req,res)=>res.json(agents.peerLink.list()));
app.post('/api/peer-link/invite',...peerRoutes,again('peer-invite'),(req,res,next)=>{try{done(req,res,agents.peerLink.invite(req.username));}catch(e){kept(req,next)(e);}});
app.post('/api/peer-link/join',...peerRoutes,again('peer-join'),(req,res,next)=>{agents.peerLink.join({code:req.body?.code,name:req.body?.name,by:req.username}).then(v=>done(req,res,v),kept(req,next));});
app.post('/api/peer-link/:pairId/enable',...peerRoutes,again('peer-enable'),(req,res,next)=>{try{done(req,res,agents.peerLink.setState(req.params.pairId,'active',req.username));}catch(e){kept(req,next)(e);}});
app.post('/api/peer-link/:pairId/pause',...peerRoutes,(req,res,next)=>{try{res.json(agents.peerLink.setState(req.params.pairId,'paused',req.username));}catch(e){next(e);}});
app.post('/api/peer-link/:pairId/rename',...peerRoutes,(req,res,next)=>{try{res.json(agents.peerLink.rename(req.params.pairId,req.body?.name,req.username));}catch(e){next(e);}});
// A POST, since a DELETE carries no body here for the password.
app.post('/api/peer-link/:pairId/remove',...peerRoutes,again('peer-remove'),(req,res,next)=>{try{done(req,res,agents.peerLink.remove(req.params.pairId,req.username));}catch(e){kept(req,next)(e);}});
// An agent: on or off, which agents of paired machines, replies sent back at once.
app.post('/api/conversations/:id/peer-link',adminOnly,async(req,res,next)=>{try{
 const c=agents.get(req.params.id,req.userId);
 const next_=agents.peerConfig(c,req.body||{});
 if(agents.peerWidens(c,next_)){if(!(await auth.adminAgain(req,res,'peer-agent',c.id)))return;}
 try{agents.setPeerConfig(c,next_);}catch(e){auth.adminKept(req);throw e;}
 auth.adminGranted(req,c.id);
 require('./services/audit').audit({source:'peer-link',action:'agent',agentId:c.id,on:next_.on,allow:next_.allow.length,autoReply:next_.autoReply,by:req.username});
 res.json(agents.publicView(c,true));
}catch(e){next(e);}});
// The owner sends a reply draft on to the other machine, or drops it.
app.post('/api/conversations/:id/peer-draft/:messageId',adminOnly,(req,res,next)=>{try{
 const c=agents.get(req.params.id,req.userId);
 res.json(agents.peerDraft(c,req.params.messageId,req.body?.send===true));
}catch(e){next(e);}});
}
// Group chats are an admin's.
app.use('/api/groups',adminOnly);
app.use('/api/preferences',adminOnly);
app.get('/api/preferences',(req,res)=>res.json(agents.getPreferences(req.userId)));
// What an admin sees, and who a role lets see it, by the role as it is now.
const viewer=permission=>(req,res,next)=>{try{if(req.role==='admin'||roles.forAccount(req.userId)?.[permission])return next();res.status(403).json({message:'你的角色看不到這一項。'});}catch(e){next(e);}};
// How much each account uses CC Agent (usageStats.js). An admin has every active account's totals
// and, for one account, its days, times and agents; whom a role lets see the statistics has the
// other members' totals, and no admin's: up to the last midnight, so that asking again does not
// tell when somebody is at it, and by the name they chose, never the one they sign in with (null).
// While times in use are not recorded, a row has the agents' time at work in their place. Who is
// shown is read again after counting.
const chosenName=u=>u?.name&&u.name!==u.username?u.name:null;
const {isActiveUser}=require('./services/userLifecycle');
const accountNow=id=>require('./stores').usersDB.getAllData().find(u=>u._id===id);
// Counting takes a moment: whether who asked still may see it is asked again after it.
const stillMay=(req,permission)=>{const u=accountNow(req.userId);if(!isActiveUser(u)||u.role!==req.role||u.role!=='admin'&&!roles.forAccount(req.userId)?.[permission])throw agents.error('你的角色看不到這一項。',403);};
app.get('/api/usage-stats',verifyToken,viewer('usageStats'),async(req,res,next)=>{try{
 const admin=req.role==='admin';
 const shown=()=>require('./stores').usersDB.getAllData().filter(u=>isActiveUser(u)&&(admin||u.role!=='admin'&&u._id!==req.userId));
 const table=await agents.usageTable(shown().map(u=>u._id),req.query.days,!admin),recorded=agents.usageKept(),{range=null,since=null}=[...table.values()][0]||{};
 stillMay(req,'usageStats');
 const rows=shown().filter(u=>table.has(u._id)).map(u=>{
  const use=table.get(u._id);
  return {...(admin?{id:u._id,name:u.name||u.username}:{name:chosenName(u)}),messages:use.messages,...(recorded?{minutes:use.minutes,days:use.daysUsed,last:use.last}:{work:use.work})};
 }).sort((a,b)=>(recorded?b.minutes-a.minutes:b.work-a.work)||b.messages-a.messages||(a.name||'').localeCompare(b.name||''));
 res.set('Cache-Control','private, no-store');res.json({recorded,daily:!admin,range,since,rows});
}catch(e){next(e);}});
// Whether times in use are recorded, for what everybody's Settings page says about it, whatever
// their role allows: what is kept about an account is its own to know.
app.get('/api/auth/activity',verifyToken,(req,res)=>res.json({recorded:agents.usageKept()}));
// The host's Claude subscription usage (claudeUsage.js).
const claudeUsage=require('./claudeUsage').create({ratioFile:require('node:path').join(agents.stateRoot,'claude-usage-ratio.json'),keepFile:require('node:path').join(agents.stateRoot,'claude-usage-last.json'),live:()=>agents.claudeLimits(),loginFailed:()=>agents.loginFailed()});
app.get('/api/claude-usage',verifyToken,viewer('claudeUsage'),async(req,res,next)=>{try{
 res.set('Cache-Control','private, no-store');const answer=await claudeUsage({fresh:req.query.fresh==='1'});
 if(!answer.error&&!answer.stale)agents.loginProven(answer.checkedAt);
 res.json(answer);
}catch(e){next(e);}});
// Signing Claude in again from the chat (claudeLogin.js): the machine's login, so an
// admin's. The code goes to Claude Code and is kept nowhere here.
// A card on screen also asks whether the login works again by now.
// Not waited for: the sign-in's state should not lag behind the Keychain or Anthropic.
app.get('/api/claude-login',verifyToken,adminOnly,(req,res)=>{
 res.set('Cache-Control','private, no-store');
 const view=agents.loginView();
 if(agents.loginFailed()&&!['starting','waiting','checking'].includes(view.status))claudeUsage().then(answer=>{if(!answer.error&&!answer.stale)agents.loginProven(answer.checkedAt);}).catch(()=>{});
 res.json(view);
});
app.post('/api/claude-login/start',verifyToken,adminOnly,(req,res,next)=>{try{res.set('Cache-Control','private, no-store');res.json(agents.loginStart());}catch(e){next(e);}});
app.post('/api/claude-login/code',verifyToken,adminOnly,(req,res,next)=>{try{res.set('Cache-Control','private, no-store');res.json(agents.loginCode(req.body?.code));}catch(e){next(e);}});
app.post('/api/claude-login/cancel',verifyToken,adminOnly,(req,res,next)=>{try{res.set('Cache-Control','private, no-store');res.json(agents.loginCancel());}catch(e){next(e);}});
// Stay awake with the lid closed (macSleep.js): the Mac's own setting, so an admin's; it runs
// only the two fixed pmset commands a sudoers rule the owner installed allows.
const macSleep=require('./macSleep').create({audit:(...a)=>{try{require('./services/audit').audit(...a);}catch{}}});
app.get('/api/mac-sleep',verifyToken,adminOnly,async(req,res,next)=>{try{res.set('Cache-Control','private, no-store');res.json(await macSleep.status());}catch(e){next(e);}});
app.put('/api/mac-sleep',verifyToken,adminOnly,async(req,res,next)=>{try{res.set('Cache-Control','private, no-store');res.json(await macSleep.set(req.body?.on,{userId:req.userId,name:req.username}));}catch(e){next(e);}});
// How one's own Agents list is ordered: everyone's own choice, not an admin setting.
app.get('/api/agent-list',(req,res)=>res.json(agents.listPreferences(req.userId)));
// Schedules: everyone sees their own agents'
// schedules, an admin every agent's; only an admin adds, approves or changes one.
const scheduleRoutes=[verifyToken,(req,res,next)=>{res.set('Cache-Control','private, no-store');next();}];
// Who made, changed, approved, ran or deleted one, and on whose agent, is in the audit log.
const scheduleAudit=(req,action,x,more={})=>{try{require('./services/audit').audit({source:'schedule',action,by:req.userId,byName:req.username,schedule:x.id,name:x.name,agent:x.conversationId,owner:x.owner,...more});}catch(e){console.error('schedule audit:',e.message);}};
app.get('/api/schedules',...scheduleRoutes,(req,res)=>res.json(agents.schedulesFor(req.userId,req.role)));
app.post('/api/schedules',...scheduleRoutes,adminOnly,(req,res,next)=>{try{const x=agents.addSchedule(req.body||{});scheduleAudit(req,'create',x);res.status(201).json({schedule:x});}catch(e){next(e);}});
app.patch('/api/schedules/:id',...scheduleRoutes,adminOnly,(req,res,next)=>{try{const x=agents.updateSchedule(req.params.id,req.body||{});scheduleAudit(req,'change',x,{fields:Object.keys(req.body||{})});res.json({schedule:x});}catch(e){next(e);}});
app.post('/api/schedules/:id/approve',...scheduleRoutes,adminOnly,(req,res,next)=>{try{const x=agents.approveSchedule(req.params.id,req.body||{});scheduleAudit(req,'approve',x);res.json({schedule:x});}catch(e){next(e);}});
app.post('/api/schedules/:id/reject',...scheduleRoutes,adminOnly,(req,res,next)=>{try{scheduleAudit(req,'reject',agents.rejectSchedule(req.params.id));res.json({ok:true});}catch(e){next(e);}});
app.post('/api/schedules/:id/run',...scheduleRoutes,adminOnly,async(req,res,next)=>{try{const x=agents.runScheduleNow(req.params.id,{ownerActive:await require('./scheduleOwners').activeOwners()});scheduleAudit(req,'run',x);res.json({schedule:x});}catch(e){next(e);}});
app.get('/api/schedule-checks',...scheduleRoutes,adminOnly,(req,res)=>res.json({checks:agents.scheduleCheckList()}));
app.post('/api/schedules/:id/test',...scheduleRoutes,adminOnly,async(req,res,next)=>{try{res.json({result:await agents.testSchedule(req.params.id)});}catch(e){next(e);}});
app.delete('/api/schedules/:id',...scheduleRoutes,adminOnly,(req,res,next)=>{try{scheduleAudit(req,'delete',agents.removeSchedule(req.params.id));res.json({ok:true});}catch(e){next(e);}});
app.patch('/api/agent-list',(req,res,next)=>{try{res.json(agents.setListPreferences(req.userId,req.body));}catch(e){next(e);}});
app.patch('/api/preferences',async(req,res,next)=>{try{res.json(await agents.savePreferences(req.userId,req.body));}catch(e){next(e);}});
// The admin page's subagent setting put into effect now on the agents it lists (still pending only).
app.post('/api/preferences/subagents-apply',(req,res,next)=>{try{res.json(agents.applySubagentDefault(req.body?.ids));}catch(e){next(e);}});
// The same for the admin page's auto-compact timing (issue #12): the admin's own agents only.
app.post('/api/preferences/auto-compact-apply',(req,res,next)=>{try{res.json(agents.applyAutoCompactDefault(req.body?.ids,req.userId));}catch(e){next(e);}});
// Out-of-scope attempts by every agent, for the admin's review: the list, one
// report, dismissing it, or widening that agent's scope from it. Admin only,
// every route.
const reviewer=[verifyToken,(req,res,next)=>req.role==='admin'?next():res.status(403).json({message:'Admin only'}),(req,res,next)=>{res.set('Cache-Control','private, no-store');next();}];
const ownerNames=()=>new Promise((ok,no)=>require('./stores').usersDB.find({},(e,users)=>e?no(e):ok(new Map((users||[]).map(u=>[u._id,u.name||u.username])))));
const named=async list=>{const names=await ownerNames();return list.map(r=>({...r,ownerName:names.get(r.owner)||''}));};
app.get('/api/access-reports',...reviewer,async(req,res,next)=>{try{res.json({reports:await named(agents.accessReports())});}catch(e){next(e);}});
app.get('/api/access-reports/:id',...reviewer,async(req,res,next)=>{try{res.json((await named([agents.accessReport(req.params.id)]))[0]);}catch(e){next(e);}});
// The reports the admin saw as not needed, by id and the label's time: those still open and
// still carrying that label.
app.post('/api/access-reports/dismiss-not-needed',...reviewer,async(req,res,next)=>{try{
 res.json(await agents.dismissNotNeeded(req.body?.items,{id:req.userId,name:req.username}));
}catch(e){next(e);}});
// The reports reopened from an old self-resolve that the admin saw listed, by id.
app.post('/api/access-reports/dismiss-formerly-self-resolved',...reviewer,async(req,res,next)=>{try{
 res.json(await agents.dismissFormerlySelfResolved(req.body?.ids,{id:req.userId,name:req.username}));
}catch(e){next(e);}});
app.post('/api/access-reports/:id/resolve',...reviewer,async(req,res,next)=>{try{
 const resolution=req.body?.resolution;if(!['dismissed','reopen'].includes(resolution))throw agents.error('Unknown resolution');
 agents.accessReport(req.params.id);
 const patch=resolution==='reopen'?{status:'open',resolution:null,resolvedAt:null,resolvedBy:null}:{status:'resolved',resolution:'dismissed',resolvedAt:new Date().toISOString(),resolvedBy:req.username};
 res.json((await named([await agents.decideReport(req.params.id,patch,{id:req.userId,name:req.username},req.body?.seen,req.body?.seenVersion)]))[0]);
}catch(e){next(e);}});
// Where a typed folder leads (links followed), shown in the grant's confirmation for
// information only: what is granted is the folder as typed.
app.post('/api/access-reports/:id/resolve-folder',...reviewer,(req,res,next)=>{try{
 agents.accessReport(req.params.id);
 const value=req.body?.folder;if(typeof value!=='string'||!value.trim())throw agents.error('folder is required');
 res.json({folder:value.trim(),resolved:agents.resolvedFolder(value)});
}catch(e){next(e);}});
app.post('/api/access-reports/:id/grant',...reviewer,async(req,res,next)=>{try{
 const {folder,website,readOnly}=req.body||{};
 if([folder,website,readOnly].filter(v=>typeof v==='string').length!==1)throw agents.error('Grant exactly one folder, read-only folder or website');
 agents.accessReport(req.params.id);
 // A website's address is checked here, at the grant (server/siteCheck.js); never taken from the page.
 const privateSite=typeof website==='string'&&website.trim()?await require('./siteCheck').resolvesPrivately(website.trim()):false;
 const body={...(typeof folder==='string'?{folder}:typeof readOnly==='string'?{readOnly}:{website}),confirmRisky:req.body.confirmRisky===true,...(privateSite?{privateSite:true}:{})};
 res.json((await named([await agents.grantFromReport(req.params.id,body,req.role,{id:req.userId,name:req.username},req.body?.seen,req.body?.seenVersion)]))[0]);
}catch(e){next(e);}});
// Diagnostics sent from Agent Profile's 「回報診斷」. Anyone
// signed in sends one, only for an agent of their own (agents.get, as every conversation
// route); only an admin lists, reads, marks or deletes them. The body has its own parser,
// up to 512 KB of text, read only once the sender is signed in (app.js leaves it to this
// route, after the rate limit and the CSRF check); sending and deleting are in the audit log.
{
const diag=agents.diagnosticReports;
const noStore=(req,res,next)=>{res.set('Cache-Control','private, no-store');next();};
const UUID_=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const fromNamed=async list=>{const names=await ownerNames();return list.map(r=>({...r,fromName:names.get(r.from)||''}));};
const auditDiag=entry=>{try{require('./services/audit').audit({source:'diagnostic-report',...entry});}catch(e){console.error('diagnostic audit:',e.message);}};
const diagJson=express.json({limit:'640kb'});
const diagBody=(req,res,next)=>diagJson(req,res,e=>e?jsonBodyErrorHandler(e,req,res,next):next());
app.post(DIAGNOSTIC_REPORTS_PATH,verifyToken,diagBody,noStore,(req,res,next)=>{try{
 const {conversationId,text,build}=req.body||{};
 if(typeof conversationId!=='string'||!UUID_.test(conversationId))throw agents.error('找不到這個對話',404);
 const c=agents.get(conversationId,req.userId);
 if(c.archived)throw agents.error('找不到這個對話',404);
 const r=diag.add({from:req.userId,conversationId:c.id,agentTitle:c.title,build,text});
 auditDiag({action:'create',id:r.id,by:req.userId,agent:c.id,bytes:r.bytes,build:r.build});
 res.status(201).json({id:r.id,at:r.at});
}catch(e){next(e);}});
app.get('/api/diagnostic-reports',...reviewer,async(req,res,next)=>{try{res.json({reports:await fromNamed(diag.list())});}catch(e){next(e);}});
app.get('/api/diagnostic-reports/:id',...reviewer,async(req,res,next)=>{try{res.json((await fromNamed([diag.get(req.params.id)]))[0]);}catch(e){next(e);}});
app.post('/api/diagnostic-reports/:id/status',...reviewer,async(req,res,next)=>{try{diag.setStatus(req.params.id,req.body?.status,req.username);res.json((await fromNamed([diag.get(req.params.id)]))[0]);}catch(e){next(e);}});
app.delete('/api/diagnostic-reports/:id',...reviewer,(req,res,next)=>{try{const r=diag.remove(req.params.id);auditDiag({action:'delete',id:r.id,by:req.userId,from:r.from,agent:r.conversationId});res.json({ok:true});}catch(e){next(e);}});
}
// permissions: what the account may do now, so an open page follows a changed role; null for an admin.
// templates: what they may make an agent from.
app.get('/api/conversations',(req,res,next)=>{try{res.json({conversations:agents.list(req.userId),permissions:req.may,templates:agents.openTemplates(req.userId)});}catch(e){next(e);}});
// Deleted agents, which only an admin can delete:
// the list with when each is purged, restoring one to the Agents list, and
// keeping one past the retention setting.
app.use('/api/archived-agents',verifyToken,adminOnly);
const deletedAgents=async()=>({retentionDays:agents.archiveRetentionDays(),agents:await named(agents.archivedList())});
app.get('/api/archived-agents',async(req,res,next)=>{try{res.json(await deletedAgents());}catch(e){next(e);}});
app.post('/api/archived-agents/:id/restore',(req,res,next)=>{try{const c=agents.restoreArchived(req.params.id);const {id,title,phase,access}=agents.publicView(c);res.json({id,title,phase,access});}catch(e){next(e);}});
app.post('/api/archived-agents/:id/purge',async(req,res,next)=>{try{const {left}=agents.purgeArchived(req.params.id);res.json({...await deletedAgents(),left});}catch(e){next(e);}});
app.post('/api/archived-agents/:id/keep',async(req,res,next)=>{try{agents.keepArchived(req.params.id,req.body?.keep);res.json(await deletedAgents());}catch(e){next(e);}});
// Agents are an admin's to create and delete: an account's agents listed,
// archived and scoped from Manage Users.
const adminOnlyChain=[verifyToken,(req,res,next)=>req.role==='admin'?next():res.status(403).json({message:'Admin only'})];
// The MCP servers an admin can pick for a scoped agent, from this computer's Claude
// setup: the local ones, and the claude.ai
// connectors the account has used. Names only.
app.get('/api/agent-mcp-options',...adminOnlyChain,(req,res)=>{
 let conf={};try{conf=JSON.parse(require('node:fs').readFileSync(require('node:path').join(require('node:os').homedir(),'.claude.json'),'utf8'));}catch{}
 const ok=n=>/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(n)&&n!=='executive';
 const local=Object.keys(conf.mcpServers||{}).filter(ok).map(name=>({name,label:name,kind:'local'}));
 const cloud=(Array.isArray(conf.claudeAiMcpEverConnected)?conf.claudeAiMcpEverConnected:[]).filter(x=>typeof x==='string'&&x.startsWith('claude.ai ')).map(x=>x.slice(10)).map(label=>({name:'claude_ai_'+label.replace(/[^A-Za-z0-9_-]/g,'_'),label,kind:'claude.ai'})).filter(x=>ok(x.name));
 res.json({options:[...cloud,...local]});
});
// :uid names a real account, or nothing happens: it becomes a directory name.
const account=(needActive)=>(req,res,next)=>{
 if(!/^[A-Za-z0-9_-]{1,64}$/.test(req.params.uid))return res.status(404).json({message:'User not found'});
 require('./stores').usersDB.findOne({_id:req.params.uid},(e,u)=>{
  if(e)return next(e);
  const status=u?.lifecycleStatus||'active';
  if(!u||status==='deleted_tombstone')return res.status(404).json({message:'User not found'});
  if(needActive&&status!=='active')return res.status(409).json({message:'這個帳號不是啟用狀態'});
  req.account=u;
  next();
 });
};
// What that page shows of them and nothing else, another admin's too; what is said in them, and
// how their work stands, is read below, where it is audited.
const agentsOfAccount=uid=>agents.list(uid).map(({id,title,phase,access})=>({id,title,phase,access}));
app.get('/api/agent-admin/users/:uid/agents',...adminOnlyChain,account(false),(req,res)=>res.json({conversations:agentsOfAccount(req.params.uid)}));
// One account's use, for admins alone; another admin's agents are not named (their own to see).
app.get('/api/agent-admin/users/:uid/usage',...adminOnlyChain,account(false),async(req,res,next)=>{try{
 const {agents:mine,...use}=(await agents.usageTable([req.account._id],req.query.days)).get(req.account._id);
 stillMay(req);
 const now=accountNow(req.account._id);if(!now)throw agents.error('User not found',404);
 const theirs=now.role==='admin'&&now._id!==req.userId;
 res.set('Cache-Control','private, no-store');res.json({name:now.name||now.username,...use,agents:theirs?null:mine});
}catch(e){next(e);}});
// An admin at a member's agent: reading it, writing into it, starting and pausing it. Only a
// member's, by the role its account has now: another admin's stays theirs, and one's own is on
// one's own list. What is written is marked as the admin's from the sign-in (agentStore sentBy);
// reading marks nothing read and nobody present. Each is in the audit log (source admin-view);
// the page reads again while it is open, so reading, and each file, is one line for ten
// minutes, when the agent notes it too for its member (noteAdminView).
const ADMIN_VIEW='/api/agent-admin/agents/:id',LOOK_MS=10*60_000,looks=new Map();
const adminAudit=(req,action,x={})=>{const c=req.conversation;require('./services/audit').audit({source:'admin-view',action,by:req.userId,byName:req.username,owner:c.owner,ownerName:req.account?.username,agent:c.id,...x});};
const memberAgent=needActive=>[...adminOnlyChain,(req,res,next)=>{
 try{req.conversation=agents.agentOfAnyone(req.params.id);}catch(e){return next(e);}
 req.params.uid=req.conversation.owner;next();
},account(needActive),(req,res,next)=>next(req.conversation.owner===req.userId?agents.error('這是你自己的 Agent，請從自己的清單打開。',409):req.account.role==='admin'?agents.error('其他管理員的 Agent 只有他自己能看。',403):undefined)];
function looked(req,action,x){
 const key=[req.userId,req.conversation.id,action,x?.fileId].join(' '),now=Date.now();
 if(now-(looks.get(key)||0)<LOOK_MS)return;
 for(const [k,at] of looks)if(now-at>=LOOK_MS)looks.delete(k);
 agents.noteAdminView(req.conversation,{id:req.userId,name:adminName(req)});
 adminAudit(req,action,x);looks.set(key,now);
}
// The name they chose to be shown by, never the one they sign in with (which an account without
// a display name has for its name).
const adminName=req=>chosenName(req.principal)||'Admin';
app.get(ADMIN_VIEW,...memberAgent(false),(req,res,next)=>{try{
 const limit=req.query.limit===undefined?undefined:Number(req.query.limit);
 if(limit!==undefined&&!Number.isInteger(limit))throw agents.error('limit 必須是整數',400);
 looked(req,'view');
 const v=agents.adminView(req.conversation,{limit,before:typeof req.query.before==='string'&&req.query.before?req.query.before:undefined});
 res.set('Cache-Control','private, no-store');
 res.json({...v,avatar:v.avatar&&v.avatar.replace('/api/conversations/','/api/agent-admin/agents/'),owner:{id:req.account._id,name:req.account.name||req.account.username}});
}catch(e){next(e);}});
app.post(ADMIN_VIEW+'/messages',...memberAgent(true),(req,res,next)=>{try{
 const sent=agents.sendByAdmin(req.conversation,req.body?.text,req.body?.requestId,{id:req.userId,name:adminName(req)});
 adminAudit(req,'send',{messageId:sent.id});
 res.json({id:sent.id});
}catch(e){next(e);}});
// What the member's own start and pause do; audited when they fail too, since a start may
// have stopped a session first. One that runs is not started over. A paused one the member may start again.
const control=(action,run)=>(req,res,next)=>{
 let failed=null;
 try{run(req.conversation);agents.noteAdminControl(req.conversation,action,adminName(req));}catch(e){failed=e;}
 adminAudit(req,action,failed?{failed:failed.status||500}:{});
 if(failed)return next(failed);
 res.json({ok:true});
};
app.post(ADMIN_VIEW+'/start',...memberAgent(true),control('start',agents.startStopped));
app.post(ADMIN_VIEW+'/pause',...memberAgent(false),control('pause',c=>{agents.stop(c);c.pausedByOwner=true;agents.save(c);}));
// Templates (agentStore.js saveTemplate, provision): an admin's to keep; an agent made from one
// for an account by an admin, or for oneself where the template is open to one's role.
const templateAudit=(req,action,x)=>require('./services/audit').audit({source:'agent-template',action,by:req.userId,byName:req.username,...x});
app.get('/api/agent-templates',adminOnly,(req,res)=>res.json({templates:agents.templateList()}));
app.put('/api/agent-templates/:id',adminOnly,(req,res,next)=>{try{const t=agents.saveTemplate(req.params.id,req.body);templateAudit(req,'save',{template:t.id,name:t.title,access:t.access,autoProvision:t.autoProvision,roles:t.roles,files:t.files});res.json({template:t});}catch(e){next(e);}});
app.delete('/api/agent-templates/:id',adminOnly,(req,res,next)=>{try{const t=agents.deleteTemplate(req.params.id);templateAudit(req,'delete',{template:t.id,name:t.title});res.json({templates:agents.templateList()});}catch(e){next(e);}});
const make=(own,ownerOf)=>(req,res,next)=>{try{
 const owner=ownerOf(req),c=agents.provision(owner,own?req.params.id:req.body?.templateId,{own:own&&req.role!=='admin'});
 templateAudit(req,'make',{template:c.templateId,owner,agent:c.id});
 res.status(201).json(agents.publicView(c,own));
}catch(e){next(e);}};
app.post('/api/agent-templates/:id/agents',make(true,req=>req.userId));
app.post('/api/agent-admin/users/:uid/agents',...adminOnlyChain,account(true),make(false,req=>req.params.uid));
app.post('/api/agent-admin/users/:uid/agents/:cid/archive',...adminOnlyChain,account(false),(req,res,next)=>{try{req.conversation=agents.archiveFor(req.params.uid,req.params.cid);adminAudit(req,'delete');res.json({conversations:agentsOfAccount(req.params.uid)});}catch(e){next(e);}});
// Setting any agent's scope outright: how a grant is narrowed or taken back.
app.put('/api/agent-admin/users/:uid/agents/:cid/access',...adminOnlyChain,account(false),(req,res,next)=>{try{const {access}=agents.setAccessFor(req.params.uid,req.params.cid,req.body?.access,req.role);req.conversation=agents.get(req.params.cid,req.params.uid);adminAudit(req,'scope',{access});res.json({conversations:agentsOfAccount(req.params.uid)});}catch(e){next(e);}});
app.post('/api/conversations',(req,res,next)=>{try{const c=req.role==='admin'?agents.create(req.userId,req.body,req.role):agents.createOwn(req.userId,req.body);
 // start:false makes the agent without running it: a session carried over can be created while it is still open
 // elsewhere and started later, from the profile.
 if(req.body.start!==false)agents.launch(c);
 res.status(201).json(agents.publicView(c,true));}catch(e){next(e);}});
// Group chats: the owner's own agents in one room.
app.get('/api/groups',(req,res,next)=>{try{res.json({groups:agents.groupList(req.userId)});}catch(e){next(e);}});
app.post('/api/groups/reorder',(req,res,next)=>{try{res.json({groups:agents.reorderGroups(req.userId,req.body?.ids)});}catch(e){next(e);}});
app.post('/api/groups',(req,res,next)=>{try{res.status(201).json(agents.createGroup(req.userId,req.body||{}));}catch(e){next(e);}});
app.get('/api/groups/:id',(req,res,next)=>{try{const x=agents.groupFor(req.params.id,req.userId);if(req.query.viewing==='1')agents.markViewing(req.userId,x.id);const limit=Number.parseInt(req.query.limit,10),pad=Number.parseInt(req.query.pad,10),from=typeof req.query.from==='string'?req.query.from:undefined;res.json(agents.groupView(x,true,{limit:Number.isInteger(limit)?limit:undefined,from,pad:Number.isInteger(pad)?pad:undefined}));}catch(e){next(e);}});
app.patch('/api/groups/:id',(req,res,next)=>{try{res.json(agents.updateGroup(req.userId,req.params.id,req.body||{}));}catch(e){next(e);}});
app.delete('/api/groups/:id',(req,res,next)=>{try{agents.removeGroup(req.userId,req.params.id);res.json({ok:true});}catch(e){next(e);}});
app.post('/api/groups/:id/messages',(req,res,next)=>{try{agents.sendToGroup(req.userId,req.params.id,req.body?.text,req.body?.requestId,req.body?.mentions,req.body?.replyTo);res.json(agents.groupView(agents.groupFor(req.params.id,req.userId),true));}catch(e){next(e);}});
app.post('/api/groups/:id/checklist',(req,res,next)=>{try{res.json(agents.updateGroupChecklist(req.userId,req.params.id,req.body||{}));}catch(e){next(e);}});
// A member's terminal command, from the group: the terminal is an admin's.
app.post('/api/groups/:id/command',(req,res,next)=>{try{if(req.role!=='admin')throw agents.error('Admin only',403);res.json(agents.commandInGroup(req.userId,req.params.id,req.body?.agentId,req.body?.command,req.body?.text,req.body?.mentions));}catch(e){next(e);}});
// Whether a message whose answer was lost was stored (GroupRoomPage, after a reload).
app.get('/api/groups/:id/requests/:key',(req,res,next)=>{try{res.json(agents.groupRequestStatus(req.userId,req.params.id,req.params.key));}catch(e){next(e);}});
app.post('/api/groups/:id/search',(req,res,next)=>{try{res.json(agents.searchGroup(req.userId,req.params.id,req.body?.q));}catch(e){next(e);}});
// Searching one's own conversations, or one of them. A POST, so what was searched
// for stays out of the audit log, which records each request's address.
app.post('/api/conversations/search',(req,res,next)=>{try{
 const conversationId=typeof req.body?.conversationId==='string'&&req.body.conversationId?req.body.conversationId:undefined;
 res.json(agents.searchMessages(req.userId,req.body?.q,{conversationId}));
}catch(e){next(e);}});
// Every one of the caller's own agents read at once.
app.post('/api/conversations/read-all',(req,res,next)=>{try{res.json(agents.markAllRead(req.userId));}catch(e){next(e);}});
app.post('/api/conversations/reorder',(req,res,next)=>{try{res.json({conversations:agents.reorder(req.userId,req.body.ids,req.body.groups)});}catch(e){next(e);}});
// ?limit= and ?before= page the bubbles: the newest ones on open, older ones when
// the reader scrolls back; ?around= opens a window at one message, ?after= the page below it.
app.get('/api/conversations/:id',(req,res,next)=>{try{
 const limit=req.query.limit===undefined?undefined:Number(req.query.limit);
 if(limit!==undefined&&!Number.isInteger(limit))throw agents.error('limit 必須是整數',400);
 const id=name=>typeof req.query[name]==='string'&&req.query[name]?req.query[name]:undefined;
 const before=id('before'),around=id('around'),after=id('after');
 const c=agents.get(req.params.id,req.userId);
 if(req.query.viewing==='1')agents.markViewing(req.userId,c.id);
 res.json(agents.publicView(c,true,{limit,before,around,after}));
}catch(e){next(e);}});
// The raw model input and output behind one bubble. Two gates, both server-side:
// the role comes from the verified live principal, and get() still requires the
// caller to own the conversation.
app.get('/api/conversations/:id/commands',(req,res,next)=>{try{res.json(agents.commandsFor(agents.get(req.params.id,req.userId),req.role));}catch(e){next(e);}});
app.get('/api/conversations/:id/messages/:messageId/transcript',(req,res,next)=>{try{
 if(req.role!=='admin')throw agents.error('Admin only',403);
 res.set('Cache-Control','private, no-store');
 res.json(agents.messageTranscript(agents.get(req.params.id,req.userId),req.params.messageId));
}catch(e){next(e);}});
// The subagents an agent started, for the Transcript column (admin, its owner).
app.get('/api/conversations/:id/subagents',(req,res,next)=>{try{
 if(req.role!=='admin')throw agents.error('Admin only',403);
 res.set('Cache-Control','private, no-store');
 res.json(agents.subagentList(agents.get(req.params.id,req.userId)));
}catch(e){next(e);}});
const own=(req,res,next)=>{try{req.conversation=agents.get(req.params.id,req.userId);next();}catch(e){next(e);}};
// A command agent is given words alone: refused before anything is read or kept.
const takesFiles=(req,res,next)=>next(req.conversation.mode==='command'?agents.error('指令型 Agent 只收文字，不收附件。',400):undefined);
app.post('/api/conversations/:id/attachments',own,takesFiles,express.raw({type:()=>true,limit:attachments.MAX_BYTES}),(req,res,next)=>{try{res.status(201).json(attachments.put(agents.stateRoot,req.conversation,req.query.name,req.body,{max:agents.uploadMaxBytes()}));}catch(e){next(e);}});
// A file in parts (attachments.startUpload): start with its name
// and size, send the parts in order (PUT ?offset=), ask where it got to after a dropped connection
// (GET), or let it go (DELETE). The last part answers with the attachment.
const uploadError=(res,e,next)=>{if(e&&e.status===409&&e.received!==undefined)return res.status(409).json({message:e.message,received:e.received});if(e&&e.status===413&&e.maxBytes)return res.status(413).json({message:e.message,maxBytes:e.maxBytes});next(e);};
app.post('/api/conversations/:id/uploads',own,takesFiles,(req,res,next)=>{try{res.status(201).json(attachments.startUpload(agents.stateRoot,req.conversation,req.body?.name,req.body?.size,{max:agents.uploadMaxBytes()}));}catch(e){uploadError(res,e,next);}});
app.get('/api/conversations/:id/uploads/:uploadId',own,(req,res,next)=>{try{res.set('Cache-Control','private, no-store');res.json(attachments.uploadStatus(agents.stateRoot,req.conversation,req.params.uploadId));}catch(e){next(e);}});
// The part is marked as arriving before its body is read, so a slow one is never taken for a dropped upload.
const partArriving=(req,res,next)=>{const done=attachments.partArriving(req.conversation,String(req.params.uploadId));res.on('close',done);res.on('finish',done);next();};
app.put('/api/conversations/:id/uploads/:uploadId',own,takesFiles,partArriving,express.raw({type:()=>true,limit:attachments.CHUNK_BYTES}),async(req,res,next)=>{try{const r=await attachments.uploadPart(agents.stateRoot,req.conversation,req.params.uploadId,req.query.offset,req.body);res.status(r.done?201:200).json(r);}catch(e){uploadError(res,e,next);}});
app.delete('/api/conversations/:id/uploads/:uploadId',own,(req,res,next)=>{try{attachments.cancelUpload(agents.stateRoot,req.conversation,req.params.uploadId);res.json({ok:true});}catch(e){next(e);}});
// A video asked for as one (?as=video, the file list's preview) is served as its kind,
// inline and in ranges, so a phone draws its first frame; an iPhone draws nothing for
// application/octet-stream. Only the video kinds; nosniff keeps it from being read as
// anything else. Every other request is the download it always was.
const VIDEO_TYPES={'.mp4':'video/mp4','.m4v':'video/mp4','.mov':'video/quicktime','.webm':'video/webm'};
// A file on a message of a member's agent, for an admin: the same answers as its owner's own.
const fileSeen=(req,res,next)=>{try{
 const {fileId}=req.params;
 if(!req.conversation.messages.some(m=>(m.attachments||[]).some(a=>a.id===fileId&&a.removed!==true)))throw agents.error('Attachment not found',404);
 looked(req,'file',{fileId});next();
}catch(e){next(e);}};
const both=(tail,run)=>{app.get('/api/conversations/:id'+tail,own,run);app.get(ADMIN_VIEW+tail,...memberAgent(false),fileSeen,run);};
both('/attachments/:fileId',(req,res,next)=>{try{const file=attachments.location(agents.stateRoot,req.conversation,req.params.fileId);res.set('Cache-Control','private, no-store');
 const kind=req.query.as==='video'&&VIDEO_TYPES[require('node:path').extname(String(file.meta.name||'')).toLowerCase()];
 if(kind){res.set('X-Content-Type-Options','nosniff');res.set('Content-Disposition','inline');return res.sendFile(file.path,{headers:{'Content-Type':kind}});}
 res.set('Content-Type','application/octet-stream');res.download(file.path,file.meta.name);}catch(e){next(e);}});
// A small still of a sent picture or video for the file list (fileThumbs.js): made once and kept on the server; the browser keeps no copy, so a
// file deleted for good leaves none behind. Only a file a message holds and the list shows; none to give is a 404 and the list shows the icon.
const fileThumbs=require('./fileThumbs').create({denyRead:[agents.stateRoot,require('node:path').resolve(__dirname,'..')]});
app.get('/api/conversations/:id/attachments/:fileId/thumb',own,async(req,res,next)=>{try{
 const c=req.conversation,fileId=req.params.fileId;
 if(!c.messages.some(m=>(m.attachments||[]).some(a=>a.id===fileId&&a.removed!==true)))throw agents.error('Attachment not found',404);
 const file=attachments.location(agents.stateRoot,c,fileId);
 const out=await fileThumbs.still({dir:attachments.directory(agents.stateRoot,c),folder:attachments.thumbsDirectory(agents.stateRoot,c),id:fileId,name:file.meta.name,source:file.path});
 if(!out)throw agents.error('No preview',404);
 res.set('Cache-Control','private, no-store');res.set('X-Content-Type-Options','nosniff');
 res.sendFile(out,{headers:{'Content-Type':'image/jpeg'}});
}catch(e){next(e);}});
// A HEIC or HEIF as a JPEG every browser draws (fileThumbs.js), for a file a message
// holds: this chat's, or one this agent posted to a group. None to give (not a Mac, unreadable) is a
// 404, and the page shows the file itself where the browser can.
both('/attachments/:fileId/picture',async(req,res,next)=>{try{
 const c=req.conversation,fileId=req.params.fileId,file=attachments.location(agents.stateRoot,c,fileId);
 if(file.meta.posted!==true&&!c.messages.some(m=>(m.attachments||[]).some(a=>a.id===fileId&&a.removed!==true)))throw agents.error('Attachment not found',404);
 const out=await fileThumbs.picture({dir:attachments.directory(agents.stateRoot,c),folder:attachments.thumbsDirectory(agents.stateRoot,c),id:fileId,name:file.meta.name,source:file.path});
 if(!out)throw agents.error('No picture',404);
 res.set('Cache-Control','private, no-store');res.set('X-Content-Type-Options','nosniff');
 res.sendFile(out,{headers:{'Content-Type':'image/jpeg'}});
}catch(e){next(e);}});
// An .html attachment shown as the page it is, inside the preview's frame (one self-contained file). The page is
// someone's or an agent's own HTML, so it is served as a document with no origin: the
// sandbox header (no allow-same-origin) takes away this site's cookies, storage and
// API whether it is framed or opened by its address, its scripts may run but nothing
// is fetched, posted or loaded from anywhere (inline code and data: images only), and
// only this site may frame it. It is given to a frame and to nothing else: opened by
// its address in a tab it would have no page around it whose policy keeps it from
// walking off to another site with what it holds, and would show someone's HTML
// full-page under this site's name. What stays open,
// told to the owner: Chrome does not act on webrtc 'block' (a
// sandboxed page still gathers candidates through a STUN server), and a link's
// dns-prefetch makes the browser look up a host name; through either a page's script
// can send out what the page itself holds or what is typed into it, nothing of this site.
const PAGE_CSP=["sandbox allow-scripts","default-src 'none'","script-src 'unsafe-inline'","style-src 'unsafe-inline'","img-src data: blob:","media-src data: blob:","font-src data:","form-action 'none'","base-uri 'none'","webrtc 'block'","frame-ancestors 'self'"].join('; ');
const PAGE_MAX=8*1024*1024,pageFs=require('node:fs');
both('/attachments/:fileId/page',(req,res,next)=>{try{
 if(req.get('sec-fetch-dest')!=='iframe')return res.status(403).json({message:'This page is shown inside the preview only'});
 const file=attachments.location(agents.stateRoot,req.conversation,req.params.fileId);
 if(!/\.html?$/i.test(file.meta.name))return res.status(415).json({message:'Not an HTML file'});
 if(pageFs.statSync(file.path).size>PAGE_MAX)return res.status(413).json({message:'Too large to show as a page'});
 // The page's own headers only once the file is open, so an error keeps the site's.
 const stream=pageFs.createReadStream(file.path);
 stream.on('error',e=>res.headersSent?res.destroy(e):next(e));
 stream.on('open',()=>{res.set('Cache-Control','private, no-store, no-transform');res.set('Content-Security-Policy',PAGE_CSP);res.set('X-Frame-Options','SAMEORIGIN');res.set('Content-Type','text/html; charset=utf-8');stream.pipe(res);});
}catch(e){next(e);}});
// Where a file just uploaded for the agent's terminal lies, to type there:
// the terminal is an admin's, the conversation the caller's own (own),
// and only where the agent can read it (agentStore.attachTerminalFile). A POST, since it marks
// the file (the origin and CSRF checks apply).
app.post('/api/conversations/:id/attachments/:fileId/terminal-path',own,(req,res,next)=>{try{if(req.role!=='admin')throw agents.error('Admin only',403);res.set('Cache-Control','private, no-store');res.json(agents.attachTerminalFile(req.conversation,req.params.fileId));}catch(e){next(e);}});
// The conversation's file list (agentStore.conversationFiles):
// whoever owns the conversation sees it. Deleting a sent file is for good, so it is an admin's,
// as deleting an agent is ('archive' below); a member keeps removing only unsent drafts.
app.get('/api/conversations/:id/files',own,(req,res,next)=>{try{res.set('Cache-Control','private, no-store');res.json({files:agents.conversationFiles(req.conversation)});}catch(e){next(e);}});
app.delete('/api/conversations/:id/files/:fileId',own,(req,res,next)=>{try{
 if(req.role!=='admin')throw agents.error('檔案由管理員刪除。',403);
 const r=agents.removeSentFile(req.conversation,req.params.fileId);
 try{require('./services/audit').audit({action:'conversation-file-delete',by:req.userId,agent:req.conversation.id,file:r.id,name:r.name,size:r.size,already:r.already});}catch(e){console.error('file delete audit:',e.message);}
 res.json({ok:true,file:r});
}catch(e){next(e);}});
app.delete('/api/conversations/:id/attachments/:fileId',own,(req,res,next)=>{try{attachments.remove(agents.stateRoot,req.conversation,req.params.fileId);res.json({ok:true});}catch(e){next(e);}});
// An agent's picture: whoever can open the agent sees it, only an admin changes it. The address carries a version, so it is kept.
const avatarOf=(req,res,next)=>{try{const file=agents.avatarLocation(req.conversation);res.set('Cache-Control','private, max-age=31536000, immutable');res.set('X-Content-Type-Options','nosniff');res.type(file.type);res.sendFile(file.path);}catch(e){next(e);}};
app.get('/api/conversations/:id/avatar',own,avatarOf);
app.get(ADMIN_VIEW+'/avatar',...memberAgent(false),avatarOf);
app.post('/api/conversations/:id/avatar',adminOnly,own,express.raw({type:()=>true,limit:agents.AVATAR_MAX_BYTES}),(req,res,next)=>{try{agents.setAvatar(req.conversation,req.body);res.json(agents.publicView(req.conversation,true));}catch(e){next(e);}});
app.delete('/api/conversations/:id/avatar',adminOnly,own,(req,res,next)=>{try{agents.clearAvatar(req.conversation);res.json(agents.publicView(req.conversation,true));}catch(e){next(e);}});
app.post('/api/conversations/:id/messages',(req,res,next)=>{try{const c=agents.get(req.params.id,req.userId);const mentions=agents.mentionsFor(req.userId,req.body.mentions,req.body.text,c);const sent=agents.send(c,req.body.text,req.body.requestId,req.body.attachmentIds,{...(mentions.length?{mentions}:{}),...(req.body.replyTo!==undefined?{replyTo:req.body.replyTo}:{})});
 res.json(sent);}catch(e){next(e);}});
// The Terminal tab: this computer's and other machines' terminals and files (server/hostRoutes.js).
require('./hostRoutes')(app);
// The terminal page's shell tabs (server/terminalShells.js): an admin's, for an agent of
// their own, as the Claude terminal is. Each open and close is audited.
const shellAgent=(req,listing=false)=>{if(req.role!=='admin')throw agents.error('Admin only',403);if(!listing&&!agents.shellTabsOn())throw agents.error('終端機分頁已在管理頁關閉',403);const c=agents.get(req.params.id,req.userId);if(c.archived)throw agents.error('找不到這個 Agent',404);if(c.mode!=='claude')throw agents.error('只有 Claude agent 有終端機',409);return c;};
const shellAudit=(req,c,action,n)=>{try{require('./services/audit').audit({source:'terminal',action,by:req.userId,agent:c.id,shell:n});}catch(e){console.error('shell audit:',e.message);}};
app.get('/api/conversations/:id/shells',(req,res,next)=>{try{const c=shellAgent(req,true);const on=agents.shellTabsOn()&&agents.shells.available;res.json({shells:on?agents.shells.list(c):[],available:on,folder:agents.shells.folder(c,agents.active(c))});}catch(e){next(e);}});
app.post('/api/conversations/:id/shells',(req,res,next)=>{try{const c=shellAgent(req);const s=agents.shells.open(c,agents.active(c));
 // Demoted while this request was on its way (its role was read before):: the shell goes at once.
 if(!agents.ownerIsActiveAdmin(req.userId)){agents.shells.close(c,s.n);throw agents.error('Admin only',403);}
shellAudit(req,c,'shell-open',s.n);res.json(s);}catch(e){next(e);}});
app.delete('/api/conversations/:id/shells/:n',(req,res,next)=>{try{const c=shellAgent(req),n=Number(req.params.n);if(!agents.shells.close(c,n))throw agents.error('找不到這個終端機',404);shellAudit(req,c,'shell-close',n);res.json({ok:true});}catch(e){next(e);}});
// This computer's terminal theme for the web terminal (server/terminalTheme.js); admin-only
// as the terminal is (the /api/preferences guard above).
const terminalTheme=require('./terminalTheme').create();
app.get('/api/preferences/terminal-theme',(req,res,next)=>{terminalTheme().then(t=>res.json({theme:t})).catch(next);});
app.post('/api/conversations/:id/:action',(req,res,next)=>{try{
 const c=agents.get(req.params.id,req.userId);
 // A member's Agent Profile is read-only: the admin who set the agent up owns its
 // name, instructions, memory and scope. One they made themselves is theirs, while their
 // role lets them make agents.
 const manages=req.role==='admin'||agents.mayManage(c);
 if(['profile','rename','memory'].includes(req.params.action)&&!manages)throw agents.error('Agent 設定由管理員調整。',403);
 let extra={};
 switch(req.params.action){
 // A change of model, effort or scope relaunches a live Claude: waiting on its
 // workspace or channel prompt too, or it would keep the old scope and mcp.json, as a scope set from the admin pages does.
 // Not running is not stopped: a run in the error phase may still have Claude alive under
 // the old scope, so it is stopped too and started again only if it was live.
 // The subagents' setting, the auto-compact timing, the threshold and the wrap-up switch
 // are saved with it; what they still need is answered once, after any relaunch here.
 case 'profile':{const {changedModel,settings,rotated,warning}=agents.updateProfile(c,req.body,req.role),phase=agents.active(c).phase;if(changedModel&&!rotated&&c.mode==='claude'&&phase!=='stopped'){agents.stop(c);if(['ready','awaiting-workspace','awaiting-confirmation'].includes(phase))agents.launch(c);}extra.restartNeeds=agents.profileRestartNeeds(c,settings);if(warning)extra.warning=warning;break;}
 // The yes to the one question asked after saving: the same restart for whatever is pending.
 case 'profile-apply':{if(req.role!=='admin')throw agents.error('Admin only',403);extra.profileApply=agents.applyAgentRestart(c);break;}
 case 'permission':agents.decidePermission(c,req.body);break;
 case 'confirm-workspace':agents.confirmWorkspace(c);break;
 case 'confirm-channel':agents.confirmChannel(c);break;
 case 'compact':agents.compact(c);break;
 case 'wrap-up':{if(req.role!=='admin')throw agents.error('Admin only',403);agents.setWrapUp(c,req.body.wrapUp);break;}
 case 'threshold':{if(req.role!=='admin')throw agents.error('Admin only',403);agents.setThreshold(c,req.body.threshold===null?null:req.body.threshold);break;}
 case 'rename':c.title=agentProfile.titleOf(req.body.title);c.profileVersion=(c.profileVersion||0)+1;c.updatedAt=new Date().toISOString();agents.save();break;
 case 'archive':if(!manages)throw agents.error('Agent 由管理員刪除。',403);agents.stop(c);try{agents.shells.closeAll(c);}catch(e){console.error('shells at archive:',e.message);}c.archived=true;c.archivedAt=new Date().toISOString();agents.save(c);break;
 case 'interrupt':agents.interrupt(c);break;
 // 立即送出: keys into the agent's terminal, which is an admin's.
 case 'send-now':if(req.role!=='admin')throw agents.error('Admin only',403);agents.sendNow(c);break;
 // The owner's own changes to the agent's checklists; the agent sees who made them.
 case 'checklist':agents.updateChecklist(c,req.body,'owner');break;
 // A choice in a menu waiting in the agent's terminal: the terminal is an admin's.
 case 'terminal-choice':if(req.role!=='admin')throw agents.error('Admin only',403);agents.chooseTerminalOption(c,req.body);break;
 // The terminal is an admin's, and so are the commands typed into it.
 case 'command':if(req.role!=='admin')throw agents.error('Admin only',403);extra={command:agents.runCommand(c,req.body.command)};break;
 case 'login-resend':agents.loginResend(c,req.body?.card);break;
 // The counts travel with the answer: the page holds only a window of bubbles, so
 // it cannot tell what changed by counting them.
 case 'import-history':{const imported=agents.importHistory(c);res.set('X-Imported',String(imported.added));extra={imported};break;}
 // By the owner's own hand, so what CC Agent had given up trying is tried once more (byHand).
 case 'start':agents.reconnect(c);agents.byHand(c);break;
 // 重啟 and 重新連線 in one step, so what waited is kept for the new session.
 case 'restart':agents.restartByOwner(c);agents.byHand(c);break;
 // Paused by hand: schedules wait for it rather than starting it again.
 case 'stop':agents.stop(c);c.pausedByOwner=true;agents.save(c);break;
 case 'rotate':agents.rotate(c,req.body?.recent);break;
 // A command agent's next message starts a new conversation with its program.
 case 'fresh-start':agents.restartCommand(c);break;
 case 'memory':if(typeof req.body.text!=='string'||req.body.text.length>20000)throw agents.error('記憶最多 20000 字');c.memory=req.body.text;c.profileVersion=(c.profileVersion||0)+1;agents.save();break;
 case 'simulate-compact':if(c.mode!=='demo')throw agents.error('只有模擬模式可測試 compact',403);agents.bridge(c,'postcompact',{eventKey:require('node:crypto').randomUUID()});if(c.pendingRotation)agents.rotate(c);break;
 default:throw agents.error('Unknown action',404);
 }res.json({...agents.publicView(c,true),...extra});
}catch(e){next(e);}});

};