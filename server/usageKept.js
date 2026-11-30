const fs=require('node:fs');
// The last usage numbers read, for when a question fails (claudeUsage.js):
// shown with the time they were read and why there is nothing newer, never as proof that the
// login works. Only percentages, reset times and model names are kept, in one small file, so
// a restart still has them.
const FILE_MAX=16*1024,MODELS_MAX=6;
// How long a window can still say anything: to its reset time, and never longer than itself.
const LENGTH={fiveHour:5*3600_000,sevenDay:7*24*3600_000};
const iso=v=>typeof v==='string'&&v.length<=40&&Number.isFinite(Date.parse(v))?v:null;
const windowOf=w=>w&&typeof w==='object'&&Number.isFinite(w.percent)?{percent:Math.max(0,Math.min(100,Math.round(w.percent))),resetsAt:iso(w.resetsAt)}:null;
const modelName=v=>typeof v==='string'?Array.from(v.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu,' ').trim()).slice(0,40).join(''):'';
function clean(v){
 if(!v||typeof v!=='object'||!iso(v.checkedAt))return null;
 const out={checkedAt:v.checkedAt};
 for(const k of ['fiveHour','sevenDay']){const w=windowOf(v[k]);if(w)out[k]=w;}
 if(Number.isFinite(v.session?.share))out.session={share:v.session.share};
 const models=(Array.isArray(v.models)?v.models:[]).slice(0,MODELS_MAX).map(m=>({name:modelName(m?.name),...windowOf(m)})).filter(m=>m.name&&Number.isFinite(m.percent));
 if(models.length)out.models=models;
 if(typeof v.plan==='string'&&v.plan.length<=40)out.plan=v.plan;
 return out;
}
function keeper(file){
 let good=null;
 if(file)try{const st=fs.lstatSync(file);if(st.isFile()&&st.size<=FILE_MAX)good=clean(JSON.parse(fs.readFileSync(file,'utf8')));}catch{}
 return {
  get:()=>good,
  set(value){good=clean(value);if(!file||!good)return;try{const tmp=file+'.tmp';fs.rmSync(tmp,{force:true});fs.writeFileSync(tmp,JSON.stringify(good),{mode:0o600,flag:'wx'});fs.renameSync(tmp,file);}catch{}},
 };
}
// What can still be shown: for each window the newer of the kept and the live one (live: the
// agents' status lines), without those whose time is over. Null when nothing is left. A
// window read at another time than the answer as a whole carries its own checkedAt.
function current({good=null,live=null,now}){
 const open=(key,w,checkedAt)=>{const read=Date.parse(w.checkedAt??checkedAt),most=read+LENGTH[key]+60_000,end=w.resetsAt?Math.min(Date.parse(w.resetsAt),most):most;return read<=now+60_000&&end>now?{...w,checkedAt:w.checkedAt??checkedAt}:null;};
 const out={},from={};
 for(const key of ['fiveHour','sevenDay']){
  const kept=good?.[key]?open(key,good[key],good.checkedAt):null,seen=live?.[key]?open(key,live[key]):null;
  const pick=seen&&(!kept||Date.parse(seen.checkedAt)>Date.parse(kept.checkedAt))?seen:kept;
  if(pick){out[key]=pick;from[key]=pick===kept;}
 }
 const models=(good?.models||[]).map(m=>open('sevenDay',m,good.checkedAt)).filter(Boolean);
 if(!out.fiveHour&&!out.sevenDay&&!models.length)return null;
 const all=[out.fiveHour,out.sevenDay,...models].filter(Boolean);
 const checkedAt=all.map(w=>w.checkedAt).reduce((a,b)=>Date.parse(b)>Date.parse(a)?b:a);
 const bare=({checkedAt:at,...w})=>at===checkedAt?w:{...w,checkedAt:at};
 return {...(good?.plan?{plan:good.plan}:{}),...(out.sevenDay?{sevenDay:bare(out.sevenDay)}:{}),...(out.fiveHour?{fiveHour:bare(out.fiveHour)}:{}),
  // The share belongs to both windows as they were read together.
  ...(good?.session&&from.fiveHour&&from.sevenDay?{session:good.session}:{}),...(models.length?{models:models.map(bare)}:{}),checkedAt};
}
module.exports={keeper,current,clean,modelName,MODELS_MAX};
