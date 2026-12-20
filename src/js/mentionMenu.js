// "@" in the composer lists agents: in a group,
// the members, to call on one; in an agent's own chat, the other agents, to name
// the one it should reach across sessions. Picking one writes "@name ".
import {ref,computed,watch,nextTick,getCurrentScope,onScopeDispose} from 'vue';

// Where the caret is in a composer, as an offset into its text (innerText's rules:
// text as is, a <br> or the start of a block after the first is a line break).
function textOffset(editor, node, offset) {
  let n = 0, done = false;
  const walk = (el, first) => {
    for (let i = 0; i < el.childNodes.length && !done; i++) {
      if (el === node && i === offset) { done = true; return; }
      const c = el.childNodes[i];
      if (c.nodeType === 3) { if (c === node) { n += offset; done = true; return; } n += c.data.length; }
      else if (c.nodeName === 'BR') n += 1;
      else if (c.nodeType === 1) { if (/^(DIV|P)$/.test(c.nodeName) && (i > 0 || !first)) n += 1; walk(c, false); }
    }
    if (el === node && !done) done = true;
  };
  walk(editor, true);
  return n;
}
function placeCaret(editor, at) {
  let left = at;
  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    if (left <= t.data.length) { const r = document.createRange(); r.setStart(t, left); r.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(r); return true; }
    left -= t.data.length;
  }
  return false;
}

export function useMentionMenu({draft, agents, scope = null}) {
  const dismissed = ref(null);
  // "@" anywhere, not only at the end: the menu
  // follows the caret in whichever composer holds this draft.
  const caret = ref(null), editorEl = ref(null);
  const readCaret = () => {
    // The composer takes the caret away for a frame on a touch screen (ChatComposer settleCaret)
    // and says where it was meanwhile: that is the caret, not the browser's stand-in at the start.
    // Only no caret, or one at the very start, is taken for that stand-in: a caret anywhere else is
    // the reader's own, typing on.
    const settling = editorEl.value?.isConnected ? editorEl.value.dataset.caretSettling : undefined;
    const sel = typeof getSelection === 'function' ? getSelection() : null;
    const el = sel?.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement)?.closest?.('.chat-editor');
    if (settling !== undefined && (!el || (sel.isCollapsed && textOffset(el, sel.anchorNode, sel.anchorOffset) === 0))) {
      const at = Number(settling);
      if (Number.isInteger(at) && at <= (draft.value || '').length && caret.value !== at) caret.value = at;
      return;
    }
    if (!el || !sel.isCollapsed) return;
    const value = draft.value || '', at = textOffset(el, sel.anchorNode, sel.anchorOffset);
    if ((el.innerText || '').replace(/\r\n?/g, '\n') !== value || at > value.length) return;
    editorEl.value = el; if (caret.value !== at) caret.value = at;
  };
  if (typeof document !== 'undefined') { document.addEventListener('selectionchange', readCaret); if (getCurrentScope()) onScopeDispose(() => document.removeEventListener('selectionchange', readCaret)); }
  // The part of the draft before the caret; all of it when the caret is not known.
  // Read afresh each time: the text has already changed when the caret's own event
  // has not yet come.
  const before = () => { readCaret(); const v = draft.value || ''; return caret.value === null || caret.value > v.length ? v : v.slice(0, caret.value); };
  // The agents picked from the menu, each tied to the place of its name in the draft: {id, title,
  // at}, at the offset of its "@". The text alone could name the wrong one, and a pick for one
  // place says nothing of a name written elsewhere: the server reads each the same way (agentStore
  // groupLeading). Kept per conversation when the page shows one after another (scope: its id), so
  // a draft left with a name in it still has it, blue, on coming back.
  const pickedBy = ref({});
  const key = () => (scope ? scope.value || '' : '');
  const picked = computed({get: () => pickedBy.value[key()] || [], set: v => { pickedBy.value = {...pickedBy.value, [key()]: v}; }});
  // A pick still stands while its place holds "@" and its name, as a whole name.
  const ENDS = /^($|[\s,，。.!！?？:：;；、)）])/;
  const holds = (text, m) => (m.at === 0 || /\s/.test(text[m.at - 1] || '')) && text.startsWith('@' + m.title, m.at) && ENDS.test(text.slice(m.at + 1 + m.title.length));
  const current = computed(() => { const text = draft.value || ''; return picked.value.filter(m => holds(text, m)); });
  // The picks after an edit that replaced old[at, at + gone) with `put` characters: those before it
  // stay, those after it move with the text, and one it cut into goes.
  const moved = (list, at, gone, put) => list.flatMap(m => {
    const end = m.at + 1 + m.title.length;
    if (end <= at) return [m];
    if (m.at >= at + gone) return [{...m, at: m.at - gone + put}];
    return [];
  });
  // Where an edit was, from the text before and after it. Typed or deleted where the text repeats
  // ("@QA @QA", one of them deleted), it could have been in more than one place: the caret says
  // which; not known, a pick whose place differs between them goes, and nothing is guessed.
  function remap(list, was, now) {
    if (was === now || !list.length) return list;
    const min = Math.min(was.length, now.length);
    let p = 0; while (p < min && was[p] === now[p]) p++;
    let s = 0; while (s < min && was[was.length - 1 - s] === now[now.length - 1 - s]) s++;
    if (p + s < min) return moved(list, p, was.length - s - p, now.length - s - p);
    // Only typed in, or only deleted: anywhere from lo to p gives the same text.
    const gone = Math.max(0, was.length - now.length), put = Math.max(0, now.length - was.length), lo = Math.max(0, min - s);
    readCaret();
    const at = caret.value === null ? null : caret.value - put;
    if (at !== null && at >= lo && at <= p) return moved(list, at, gone, put);
    const first = moved(list, lo, gone, put), last = moved(list, p, gone, put);
    return first.filter(m => last.some(n => n.id === m.id && n.at === m.at));
  }
  // The draft set from here (a pick put in): its picks are already where they belong.
  let placed = null;
  watch(() => [key(), draft.value], ([k, v], [was, old]) => {
    if (k !== was) return;
    if (!v) { placed = null; if (picked.value.length) picked.value = []; return; }
    if (placed === v) { placed = null; return; }
    const keep = remap(picked.value, old || '', v).filter(m => holds(v, m));
    if (keep.length !== picked.value.length || keep.some((m, i) => m.at !== picked.value[i].at)) picked.value = keep;
  });
  // A conversation's picks dropped with its kept draft (a send of it confirmed while another was shown).
  function forget(k) { if (pickedBy.value[k]) { const next = {...pickedBy.value}; delete next[k]; pickedBy.value = next; } }
  const query = computed(() => { draft.value; caret.value; const m = /(?:^|\s)@([^\s@]*)$/.exec(before()); return m ? m[1].toLowerCase() : null; });
  const items = computed(() => {
    const q = query.value;
    if (q === null || dismissed.value === draft.value) return [];
    const all = agents.value || [];
    // Nothing typed yet: the list's own order and sections; typed, the best matches first.
    if (!q) return all.slice(0, 60);
    const starts = all.filter(a => a.title.toLowerCase().startsWith(q)), contains = all.filter(a => !starts.includes(a) && a.title.toLowerCase().includes(q));
    // A name in full with the caret right after it still offers it, not only a letter back; a
    // space after it ends the name, and the menu with it.
    return [...starts, ...contains].slice(0, 30);
  });
  const active = ref(0);
  // Back to the top only when the choices change, not each time the list refreshes
  // with the same ones: the pick kept jumping back up.
  watch(() => items.value.map(i => i.id).join('|'), () => { active.value = 0; });
  function complete(item, toEnd) {
    if (item.disabled) return;
    // The rest of the word after the caret goes too, or picked a letter back that letter was left
    // behind after the name; a space already there is used.
    const was = draft.value || '', upto = before(), beyond = was.slice(upto.length);
    // Checked again as it is applied: the "@" being typed must still be just before the caret. The
    // reader may have moved the caret away since the menu opened (to the start of
    // the line, then Tab, and the draft became "@QA @"); then nothing is put in and the menu goes.
    if (!/(?:^|\s)@[^\s@]*$/.test(upto)) { dismissed.value = was; return; }
    const rest = beyond.replace(/^[^\s@]*/, '');
    const at = upto.search(/@[^\s@]*$/);
    const head = upto.slice(0, at) + '@' + item.title + (/^[ \t\u00a0]/.test(rest) ? '' : ' '), tail = rest;
    // Picks before it stay, those after it move; this one is tied to where its name now is.
    // Everyone (a group's All) is kept as 'all': the server then tells it from a member named All.
    const next = [...moved(picked.value, at, upto.length + beyond.length - rest.length - at, head.length - at), {id: item.id, title: item.title, at}];
    placed = head + tail;
    draft.value = head + tail;
    picked.value = next;
    dismissed.value = null;
    // Picked in the middle: the caret goes after the name, not to the end.
    const el = editorEl.value;
    const after = head.length + (/^[ \t\u00a0]/.test(tail) ? 1 : 0);
    if (tail && el?.isConnected) { caret.value = after; nextTick(() => { el.focus(); placeCaret(el, after); }); }
    else { caret.value = head.length; toEnd?.(); }
  }
  function onKeydown(event, caret) {
    if (!items.value.length) return false;
    const n = items.value.length;
    if (event.key === 'ArrowDown') active.value = (active.value + 1) % n;
    else if (event.key === 'ArrowUp') active.value = (active.value - 1 + n) % n;
    else if (event.key === 'Escape') dismissed.value = draft.value;
    // A greyed-out name is not picked, and Enter then sends as usual.
    else if ((event.key === 'Tab' || (event.key === 'Enter' && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey)) && !items.value[active.value]?.disabled) complete(items.value[active.value], caret);
    else return false;
    event.preventDefault();
    return true;
  }
  // Taken back: the name comes out of the text too.
  function drop(m) {
    let text = draft.value || '', list = current.value;
    for (const x of list.filter(x => x.id === m.id).sort((a, b) => b.at - a.at)) {
      const n = 1 + x.title.length + (text[x.at + 1 + x.title.length] === ' ' ? 1 : 0);
      text = text.slice(0, x.at) + text.slice(x.at + n);
      list = moved(list.filter(y => y !== x), x.at, n, 0);
    }
    placed = text; draft.value = text; picked.value = list;
  }
  return {items, active, complete, onKeydown, current, drop, forget};
}

// The caret to the end of a composer, after its text was set from here.
export function caretToEnd(root) {
  const el = root?.querySelector?.('[contenteditable]');
  if (!el) return;
  nextTick(() => { el.focus(); const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); });
}
