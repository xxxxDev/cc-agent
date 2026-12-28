// A menu Claude Code shows in the terminal and waits on, read from the screen: a
// tool's own question (computer use asking for macOS permissions), a permission
// prompt, a question with choices. The chat did not know one was there and showed
// the agent as still working.
const crypto=require('node:crypto');

// The hint line under every such menu.
const HINT=/(Enter to (confirm|select|continue)|Esc to (cancel|exit|go back|close))/i;
// Claude Code waiting out a usage limit by itself ("Continuing automatically at 9pm · esc to
// cancel") is a status line under the input box, not a menu.
const LIMIT_WAIT=/Continuing automatically\b/i;
// What Claude Code printed under a prompt in the transcript starts with this; no menu's choice does.
const OUTPUT='⎿';
const RULE=/^\s*[─━═╌┄-]{8,}\s*$/;
const POINTER='❯';
const NUMBERED=/^\s*❯ \d+\. \S/;
const CHOICE=/^\s*(?:❯ )?\d+\. \S/;
// The input box's borders too: the top one carries the agent's name.
const BORDER=/^\s*[─━]{3,}(?:.*[─━])?\s*$/;
// What the input box's first line starts with: a pointer, or ! for a command.
const BOX_MARK=/^[❯!]/;

// Whether the lowest thing on the screen is the input box (its lower border may not be drawn
// yet), with `hint`, the lowest line that reads like one, above it, inside it or the status line
// right under it: a menu with that hint is then an older one, or words in the box. A border that
// ends the screen under a menu is no box. One around the hint counts only when its lower border
// is plain, as the box's always is: a question's own last choice can hold the pointer. A menu
// under an earlier command has its own words before its hint.
function boxBelow(lines,hint,end){
 const low=lines.slice(0,end).findLastIndex(l=>BORDER.test(l)),top=lines.slice(0,end).findLastIndex((l,i)=>BORDER.test(l)&&BOX_MARK.test(lines[i+1]));
 return top>=0&&(hint<top||RULE.test(lines[low])&&!lines.slice(low+1,hint).some(l=>l.trim()));
}

// Whether the lowest numbered menu stands whole, with `hint`, the lowest line that reads like a
// hint, not below its choices, so not its own hint: a plain rule, words, then its choices down
// to the end of the screen. A draft in the input box has no words between the border and
// the pointer, or its first line starts with the box's own mark.
// An earlier message or a quoted menu has the box below it, whatever that shows: under the
// choices a plain border leads to a further choice, and one with a name ends the screen.
function standsWhole(lines,hint,end){
 const at=lines.slice(0,end).findLastIndex(l=>NUMBERED.test(l)),rule=lines.slice(0,Math.max(at,0)).findLastIndex(l=>BORDER.test(l));
 if(at<end-20||rule<0||!RULE.test(lines[rule])||BOX_MARK.test(lines[rule+1]))return false;
 const all=lines.slice(rule+1,end),after=i=>all.slice(i+1).find(l=>l.trim())||'',first=all.findIndex(l=>CHOICE.test(l)),last=all.findLastIndex(l=>CHOICE.test(l));
 return first<last&&all.slice(0,first).some(l=>l.trim())&&hint-rule-1<=last
  &&!all.some(l=>!CHOICE.test(l)&&HINT.test(l)&&LIMIT_WAIT.test(l))
  &&!all.some((l,i)=>i>first&&BORDER.test(l)&&(RULE.test(l)?!CHOICE.test(after(i)):after(i)));
}

// {key, title, body, options:[{label}], selected} or null. Only the part of the
// screen above the hint and below the last rule line is read.
function parse(screen){
 const lines=String(screen||'').replace(/\r/g,'').split('\n');
 let hint=-1,fallbackHint=null;
 let end=lines.length;while(end>0&&!lines[end-1].trim())end--;
 for(let i=lines.length-1;i>=0&&i>=lines.length-12;i--)if(HINT.test(lines[i])){hint=i;break;}
 // The menu is the lowest one on the screen: what is above it, the wait or an earlier output
 // that reads like a hint, is not its, nor are such words in its question or a choice ("Dark (esc to cancel)").
 // The wait with no menu below it is none, and neither is a choice of one that is not whole.
 // A numbered menu with another hint under it, as the plan's "Would you like to
 // proceed?" has ("ctrl+g to edit in VS Code"): read to the end of the screen (an agent waiting
 // on one the chat never showed), and only when it stands whole: a draft or an older menu over
 // the input box stays text. So does one with its own hint once the box lies below it.
 if(standsWhole(lines,hint,end)){hint=end;fallbackHint=lines[end-1].trim();}
 else if(hint<0||boxBelow(lines,hint,end)||LIMIT_WAIT.test(lines[hint])||CHOICE.test(lines[hint]))return null;
 let top=hint-1;
 while(top>=0&&!RULE.test(lines[top]))top--;
 // A question's last choice ("Chat about this") sits under a rule of its own:
 // with no pointer below that rule, the menu starts above the next one (an agent's question never reached the chat).
 if(top>0&&!lines.slice(top+1,hint).some(l=>l.trimStart().startsWith(POINTER+' '))){
  let above=top-1;while(above>=0&&!RULE.test(lines[above]))above--;
  if(lines.slice(above+1,top).some(l=>l.trimStart().startsWith(POINTER+' ')))top=above;
 }
 const block=lines.slice(top+1,hint).filter(l=>!RULE.test(l));
 const at=block.findIndex(l=>l.trimStart().startsWith(POINTER+' '));
 if(at<0)return notice(lines,top,hint);
 const column=block[at].indexOf(POINTER)+2;
 const isOption=l=>l.length>column&&/^\s*$/.test(l.slice(0,column))&&l[column]!==' ';
 let first=at,last=at;
 // Neighbouring options start in the pointer's text column; a description under an
 // option is indented further and belongs to it.
 const belongs=l=>isOption(l)||(l.slice(0,column+1).trim()===''&&l.trim()!=='');
 while(first>0&&belongs(block[first-1])&&!block[first-1].includes(POINTER))first--;
 while(first<at&&!isOption(block[first]))first++;
 while(last+1<block.length&&belongs(block[last+1]))last++;
 const options=[];let selected=0;
 for(let i=first;i<=last;i++){
  const l=block[i];
  if(i===at){selected=options.length;options.push({label:l.slice(column).trim()});}
  else if(isOption(l))options.push({label:l.slice(column).trim()});
  else if(options.length)options.at(-1).detail=((options.at(-1).detail||'')+' '+l.trim()).trim();
 }
 if(!options.length||options.length>20||options.some(o=>o.label.startsWith(OUTPUT)))return null;
 const text=block.slice(0,first).map(l=>l.trimEnd()).join('\n').replace(/^\n+|\n+$/g,'').replace(/\n{3,}/g,'\n\n');
 const [title='',...rest]=text.split('\n');
 const indent=Math.min(...rest.filter(l=>l.trim()).map(l=>l.match(/^ */)[0].length),99);
 const body=rest.map(l=>l.slice(Math.min(indent,l.match(/^ */)[0].length))).join('\n').trim();
 const hintText=fallbackHint??lines[hint].trim();
 // A countdown on the menu ("will automatically deny this request in 1:39") changes every
 // second; the menu is the same one, so its clock is left out of what names it, also when
 // the phrase wraps on a narrow screen; anything else, the command itself, still counts. Counted
 // in, a choice made from the chat was refused as for another menu.
 const key=crypto.createHash('sha256').update(text.replace(/(\bwill\s+automatically\s+\w+\s+this\s+request\s+in\s+)(\d{1,3}:\d{2}|\d{1,3}s)\b/gi,'$1#')+'\n'+options.map(o=>o.label).join('\n')).digest('hex').slice(0,24);
 return {key,title:title.trim().slice(0,200),body:body.slice(0,2000),options:options.map(o=>({label:o.label.slice(0,200),...(o.detail?{detail:o.detail.slice(0,300)}:{})})),selected,hint:hintText.slice(0,120)};
}

// A notice with no choices, only "enter to continue · esc to cancel" under it, as Claude
// Code's announcement on auto mode for sessions through a gateway: the agent waited on it
// mid-turn while the chat showed a tool still running. One option, Continue (Enter). Only
// when that hint is the screen's last line under a rule: the same words in a tool's output
// have the input box below them.
// Notices CC Agent answers itself with Enter. The auto mode one comes back once a day and
// Enter is the documented answer (Esc cancels the held action and it returns at once).
// Only its fixed words count: the gateway address and the date in it change.
const AUTO_CONTINUE=[/\bchanging auto mode to no longer charge for classifier requests\b/i];
const NOTICE_HINT=/^\s*Enter to continue\s*·\s*Esc to cancel\s*$/i;
function notice(lines,top,hint){
 let end=lines.length;while(end>0&&!lines[end-1].trim())end--;
 if(top<0||hint!==end-1||!NOTICE_HINT.test(lines[hint]))return null;
 const block=lines.slice(top+1,hint).map(l=>l.trimEnd());
 const text=block.join('\n').replace(/^\n+|\n+$/g,'').replace(/\n{3,}/g,'\n\n');
 if(!text.trim())return null;
 const [title='',...rest]=text.split('\n');
 const indent=Math.min(...rest.filter(l=>l.trim()).map(l=>l.match(/^ */)[0].length),99);
 const body=rest.map(l=>l.slice(Math.min(indent,l.match(/^ */)[0].length))).join('\n').trim();
 const key=crypto.createHash('sha256').update('notice\n'+text).digest('hex').slice(0,24);
 const flat=text.replace(/\s+/g,' ');
 return {...(AUTO_CONTINUE.some(r=>r.test(flat))?{autoContinue:true}:{}),key,title:title.trim().slice(0,200),body:body.slice(0,2000),options:[{label:'Continue'}],selected:0,hint:lines[hint].trim().slice(0,120),notice:true};
}

// The keys that move from the selected option to the chosen one and confirm it.
function keysFor(prompt,index){
 const d=index-prompt.selected;
 return [...Array(Math.abs(d)).fill(d>0?'Down':'Up'),'Enter'];
}
module.exports={parse,keysFor};
