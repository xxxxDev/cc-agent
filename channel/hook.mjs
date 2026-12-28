import fs from 'node:fs';import path from 'node:path';import {execFileSync} from 'node:child_process';import {bridge} from './client.mjs';import statusLine from './statusLine.cjs';
const config=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
let raw='';for await(const chunk of process.stdin)raw+=chunk;
const data=JSON.parse(raw||'{}');
// Which conversation the terminal is in, for a wake after a usage limit or a passing error
// (server/agentStore.js terminalAt): when this run's own was opened (start), left for another (left)
// or showed that it goes on (own), and when another was opened and how (resume, clear, other). One
// file each in this start's own folder, its name saying when this process began: by the machine's
// running count (process.hrtime, one for all processes), which orders them however slow a hook is and
// whatever is done to the clock, then by the clock. Only the newest of a kind is kept. In the control
// folder, not a call, so what is said while the service is down is still known. The launch is the one
// this hook's own command names: runtime.json is already the next one's when a hook of a session that
// was just ended runs late. No session id is kept,
// and nothing is printed: Claude would read what a SessionStart hook prints.
const own=data.session_id===config.sessionId,control=path.dirname(path.resolve(process.argv[2]));
const say=word=>{try{
 const dir=path.join(control,'said',process.argv[3]||String(config.launchId||'none')),order=Math.round(Number(process.hrtime.bigint())/1e3-performance.now()*1e3);
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 if(!statusLine.write(dir,`${word}.${order}.${Math.round(performance.timeOrigin)}.${process.pid}`,{}))return;
 for(const n of fs.readdirSync(dir)){const [w,t]=n.split('.');if(w===word&&Number(t)<order)fs.rmSync(path.join(dir,n),{force:true});}
}catch{}};
// Whether this hook surely belongs to another Claude than the one this launch started (claude.pid,
// channel/runner.mjs). False too when that cannot be told: a parent gone, no such list of processes
// (Windows).
function elsewhere(){try{
 const pid=Number(fs.readFileSync(path.join(control,'claude.pid'),'utf8'));
 const parents=new Map(execFileSync('ps',['-axo','pid=,ppid='],{encoding:'utf8',timeout:2000,stdio:['ignore','pipe','ignore'],maxBuffer:8e6}).trim().split('\n').map(l=>l.trim().split(/\s+/).map(Number)));
 if(!parents.has(pid)||process.ppid<=1)return false;
 let p=process.ppid;for(let i=0;i<100&&p>1&&p!==pid;i++)p=parents.get(p);
 return p===0||p===1;
}catch{return false;}}
if(data.hook_event_name==='SessionStart'){
 // Its own is opened in this terminal only by this Claude, and a compaction opens nothing: one that was
 // moved to the background goes on there. Another process that starts afresh is not this terminal's; any
 // other opening it reports may still be where this one went, or its copy, so it leaves a doubt.
 if(own)say(data.source==='compact'||elsewhere()?'own':'start');
 else if(typeof data.session_id==='string'){const outside=elsewhere();if(!outside||data.source!=='startup')say(!outside&&['resume','clear'].includes(data.source)?data.source:'other');}
}else if(data.hook_event_name==='SessionEnd'){if(own&&['resume','clear'].includes(data.reason))say('left');}
// Any other event of its own: the conversation went on, here or in the background. Not a subagent's.
else if(own&&!data.agent_id)say('own');
if(['SessionStart','SessionEnd'].includes(data.hook_event_name))process.exit(0);
if(!own)process.exit(0);
// A turn that ends on an API error (a usage limit, an overload) fires StopFailure,
// not Stop; without it the page waited on a reply that was never coming.
const action=({PreCompact:'precompact',PostCompact:'postcompact',Stop:'result',StopFailure:'failure'})[data.hook_event_name];
// A subagent's API error fires it too, with the main session's id: that turn goes on.
if(!action||data.hook_event_name==='StopFailure'&&data.agent_id)process.exit(0);
let boundary='';
if(data.transcript_path){try{const st=fs.statSync(data.transcript_path);boundary=String(st.size);}catch{}}
const eventKey=boundary||!['result','failure'].includes(action)?boundary+':'+(data.compact_summary||''):undefined;
const result=await bridge(config,action,{compact_summary:data.compact_summary,eventKey,trigger:data.trigger,error:data.error,error_details:data.error_details,
 // Which API errors CC Agent continues after is told by Claude Code's words for it (agentStore retryableError).
 ...(action==='failure'&&typeof data.last_assistant_message==='string'?{last_assistant_message:data.last_assistant_message.slice(0,2000)}:{}),
 checkFinal:action==='result',stopHookActive:data.stop_hook_active===true});
// The server decides whether a final delivery is still owed; terminal or reasoning content is never read or reposted.
if(action==='result'&&result.decision==='block')process.stdout.write(JSON.stringify({decision:'block',reason:result.reason})+'\n');
