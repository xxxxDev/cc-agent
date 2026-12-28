// Whose agents a schedule, a resume or a wrap-up check may start: accounts that can still sign
// in, read afresh for every tick and every "run now". What their role lets them do is asked for
// each agent (agentStore).
const {usersDB}=require('./stores');
const {isActiveUser}=require('./services/userLifecycle');
async function activeOwners(){
 const users=await new Promise((ok,no)=>usersDB.find({},(e,x)=>e?no(e):ok(x||[])));
 const active=new Set(users.filter(isActiveUser).map(u=>String(u._id)));
 return id=>active.has(String(id));
}
module.exports={activeOwners};
