import http from 'node:http';import https from 'node:https';
// node:http, not fetch: on a connection reset before its first write, which a busy server's full
// queue does, Node 24's fetch throws setTypeOfService EINVAL from a socket event, where no catch
// of the caller's reaches it, and the whole process ended: agents went offline with nothing said.
// Here every failure of a call is that call's own rejection. One connection a call,
// so none is taken up again just as the server lets go of it. signal: the caller's own end to a call.
export async function bridge(config,action,data,{timeout=8000,signal}={}){
 const url=new URL(`${config.server}/bridge/${config.conversationId}/${action}`),body=JSON.stringify(data||{});
 const {status,text}=await new Promise((resolve,reject)=>{
  const req=(url.protocol==='https:'?https:http).request(url,{method:'POST',agent:false,signal:signal?AbortSignal.any([AbortSignal.timeout(timeout),signal]):AbortSignal.timeout(timeout),
   headers:{authorization:`Bearer ${config.token}`,'content-type':'application/json','content-length':Buffer.byteLength(body)}},res=>{
   const parts=[];res.on('data',d=>parts.push(d));res.on('error',reject);
   res.on('end',()=>resolve({status:res.statusCode,text:Buffer.concat(parts).toString('utf8')}));
   res.on('close',()=>{if(!res.complete)reject(new Error('The connection closed before the answer ended'));});
  });
  // An answer that is none (101) would leave the call open.
  req.on('upgrade',(res,socket)=>{socket.destroy();reject(new Error(`bridge ${action}: ${res.statusCode}`));});
  req.on('error',reject);req.end(body);
 });
 if(status<200||status>299){let why='';try{why=JSON.parse(text).message||'';}catch{}throw new Error(`bridge ${action}: ${status}${why?' '+why:''}`);}
 return JSON.parse(text);
}
