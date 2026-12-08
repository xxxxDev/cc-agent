// Two fingers swept sideways on a trackpad over a list row with swipe buttons (Agents,
// Groups, Schedules, Terminal hosts) open or close those buttons, as a finger swipe does on
// a phone. Framework7's swipeout follows touch and the mouse only; a
// trackpad gives wheel events, so this reads those: a mostly sideways sweep towards the
// left opens the row's buttons, one towards the right closes them. Momentum never acts twice;
// vertical scrolling and pinch (ctrlKey) are left alone.
import {f7} from 'framework7-vue';

const OPEN_AT = 18;   // px of sideways sweep before acting
const GAP = 300;      // ms without wheel events that ends a sweep

// A sweep is judged on its running total, not event by event: a finger sweep on a trackpad
// carries some up-down drift, and its first events are small (40 px judged per event
// felt unresponsive). One sweep acts once; its momentum never acts again.
let row = null, sumX = 0, sumY = 0, spent = false, last = 0;

function onWheel(e) {
  if (e.ctrlKey) return;
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
  const dx = e.deltaX * unit, dy = e.deltaY * unit;
  const now = performance.now();
  const li = e.target?.closest?.('li.swipeout');
  if (now - last > GAP || li !== row) { row = li; sumX = 0; sumY = 0; spent = false; }
  last = now;
  if (!li) return;
  // Once the sweep has acted, or points where there is nothing to do, its momentum is not
  // summed any more: each event is judged alone, so an up-down scroll that follows at once
  // is not held back by what the sideways one left.
  if (spent) { if (Math.abs(dx) > Math.abs(dy)) e.preventDefault(); return; }
  sumX += dx; sumY += dy;
  if (Math.abs(sumX) <= Math.abs(sumY)) return;
  // Sideways over a swipe row: keep the browser from turning it into back/forward.
  e.preventDefault();
  if (Math.abs(sumX) < OPEN_AT) return;
  const dir = Math.sign(sumX);
  const opened = li.classList.contains('swipeout-opened');
  if (dir > 0 && !opened) {
    document.querySelectorAll('li.swipeout-opened').forEach(other => { if (other !== li) f7.swipeout.close(other); });
    f7.swipeout.open(li, 'right');
  } else if (dir < 0 && opened) f7.swipeout.close(li);
  spent = true; sumX = 0; sumY = 0;
}

export function bindTrackpadSwipe() {
  if (typeof document === 'undefined') return;
  document.addEventListener('wheel', onWheel, {passive: false});
}
