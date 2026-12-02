// The group list opened from the Agents page and back (js/agentsSide.js): two views of one tab,
// so on a phone they change as a pushed page does, sliding in over the Agents list, out again with
// the back link, and back under a finger from the left edge, as everywhere else in the app.
import { nextTick } from 'vue';
import { f7 } from 'framework7-vue';
import { activeTab, setActiveTab } from './tab-session.js';
import { AGENTS_TAB, GROUPS_TAB, groupsInAgents } from './agentsSide.js';

const MOTION = { duration: 380, easing: 'cubic-bezier(.32,.72,0,1)' };
const UNDER = -30, EDGE = 30;
const view = (id) => document.getElementById(id);
const slides = () => window.matchMedia?.('(max-width: 767px) and (prefers-reduced-motion: no-preference)').matches;
let moving = false;

// Both views drawn, the groups over the agents, while one moves.
function stack(on) {
  view(AGENTS_TAB)?.classList.toggle('groups-under', on);
  view(GROUPS_TAB)?.classList.toggle('groups-over', on);
}
// From and to: how much of its width the group list is off to the right.
function slide(from, to, duration = MOTION.duration) {
  const over = view(GROUPS_TAB), under = view(AGENTS_TAB);
  const at = (p) => ({ transform: `translate3d(${p * 100}%,0,0)` }), below = (p) => ({ transform: `translate3d(${UNDER * (1 - p)}%,0,0)` });
  const options = { ...MOTION, duration, fill: 'both' };
  return Promise.all([over.animate([at(from), at(to)], options), under.animate([below(from), below(to)], options)].map((a) => a.finished.then(() => a)));
}
async function run(from, to, done, duration) {
  moving = true;
  let ended = [];
  try { stack(true); ended = await slide(from, to, duration); } catch { /* cut off: the end state below is right */ } finally {
    if (to === 1) done();
    await nextTick();
    for (const a of ended) a.cancel();
    stack(false);
    moving = false;
  }
}

export async function enterGroups() {
  if (moving) return;
  if (!slides()) { setActiveTab(GROUPS_TAB); return; }
  moving = true;
  setActiveTab(GROUPS_TAB);
  await nextTick();
  await run(1, 0);
}
export async function leaveGroups() {
  if (moving || activeTab.value !== GROUPS_TAB) return;
  if (!slides()) { setActiveTab(AGENTS_TAB); return; }
  await run(0, 1, () => setActiveTab(AGENTS_TAB));
}

// The finger from the left edge, on the group list itself (a room goes back by Framework7's own).
// Returns what takes it off again.
export function watchEdgeSwipe(el) {
  let touch = null;
  const set = (p) => { view(GROUPS_TAB).style.transform = `translate3d(${p * 100}%,0,0)`; view(AGENTS_TAB).style.transform = `translate3d(${UNDER * (1 - p)}%,0,0)`; };
  const clear = () => { for (const id of [GROUPS_TAB, AGENTS_TAB]) view(id)?.style.removeProperty('transform'); };
  const start = (e) => {
    touch = null;
    if (moving || e.touches.length !== 1 || !groupsInAgents.value || !slides() || e.touches[0].clientX > EDGE) return;
    if (f7.views.get('#' + GROUPS_TAB)?.router?.currentRoute?.path !== '/groups/') return;
    touch = { x: e.touches[0].clientX, y: e.touches[0].clientY, dx: 0, at: Date.now(), on: false };
  };
  const move = (e) => {
    if (!touch) return;
    const dx = e.touches[0].clientX - touch.x, dy = e.touches[0].clientY - touch.y;
    if (!touch.on) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { touch = null; return; }
      if (dx < 6) return;
      touch.on = true; moving = true; stack(true);
    }
    e.preventDefault(); e.stopPropagation();
    touch.dx = Math.max(0, dx);
    set(Math.min(1, touch.dx / window.innerWidth));
  };
  const end = (e) => {
    const t = touch;
    touch = null;
    if (!t?.on) return;
    const at = Math.min(1, t.dx / window.innerWidth), back = e.type === 'touchend' && (at > .5 || (t.dx > 40 && t.dx / Math.max(1, Date.now() - t.at) > .3));
    moving = false;
    const left = back ? 1 - at : at, go = run(at, back ? 1 : 0, () => setActiveTab(AGENTS_TAB), Math.max(120, MOTION.duration * left));
    clear();
    return go;
  };
  el.addEventListener('touchstart', start, { passive: true });
  el.addEventListener('touchmove', move, { passive: false, capture: true });
  el.addEventListener('touchend', end);
  el.addEventListener('touchcancel', end);
  return () => { el.removeEventListener('touchstart', start); el.removeEventListener('touchmove', move, { capture: true }); el.removeEventListener('touchend', end); el.removeEventListener('touchcancel', end); if (touch?.on) { touch = null; clear(); stack(false); moving = false; } };
}
