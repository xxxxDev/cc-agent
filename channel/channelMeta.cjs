// Who sent a channel message and what it replies to, as the channel event's meta: shared by
// the channel server (server.mjs) and CC Agent's server, which pastes the owner's own words into a
// busy agent's terminal in the same tag the channel would have carried (agentStore pasteIntoTerminal).
// Who sent it comes from CC Agent's server (agentStore senderOf), never from its words: the
// known kinds only, and a name only when it is plain text.
const plain=v=>typeof v==='string'&&/^[^<>"'&\p{C}]{1,64}$/u.test(v);
const senderMeta=m=>({...(['owner','automatic','peer','admin'].includes(m.sender)?{sender:m.sender}:{}),...(plain(m.senderUsername)?{sender_username:m.senderUsername}:{}),...(['owner','admin'].includes(m.sender)&&plain(m.senderName)?{sender_name:m.senderName}:{}),...(m.sender==='peer'&&plain(m.senderMachine)?{sender_machine:m.senderMachine}:{}),...(m.sender==='peer'&&plain(m.senderAgent)?{sender_agent:m.senderAgent}:{})});
// What a message replies to (agentStore replyMeta): its id, and its first words only when
// they are plain text.
const replyMeta=m=>typeof m.replyTo==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(m.replyTo)?{reply_to:m.replyTo,...(typeof m.replyPreview==='string'&&/^[^<>"'&\p{C}]{1,80}$/u.test(m.replyPreview)?{reply_preview:m.replyPreview}:{})}:{};
// The tag Claude Code wraps a channel event in: <channel source="executive" message_id="…" …>,
// the content on lines of its own. Every value above is plain text, so none needs escaping.
function tag(message){
 const meta={message_id:message.id,...senderMeta(message),...replyMeta(message)};
 return '<channel source="executive" '+Object.entries(meta).map(([k,v])=>k+'="'+v+'"').join(' ')+'>\n'+message.text+'\n</channel>';
}
module.exports={plain,senderMeta,replyMeta,tag};
