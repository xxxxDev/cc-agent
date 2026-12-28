import { ref, computed } from 'vue';
import { setLang } from './i18n.js';
import { api } from './api.js';
export { api } from './api.js';

export const currentUser = ref(null);
export const authLoading = ref(true);
export const authError = ref(null);
// The server could not be reached while the app shows the account it last saw signed in;
// App.vue says so above the page until a check gets through.
export const connectionTrouble = ref(false);

export const isAuthenticated = computed(() => Boolean(currentUser.value));
// What the account's role lets it do (server/services/roles.js), for what the page shows;
// the server asks for itself each time. An admin has no permissions field: everything.
const isAdmin = computed(() => currentUser.value?.role === 'admin');
export const agentsOn = (user = currentUser.value) => user?.permissions?.agents !== false;
export const mayCreate = computed(() => isAdmin.value || Boolean(agentsOn() && currentUser.value?.permissions?.create));
// Whether this agent's name, profile and deletion are theirs: any for an admin, the ones
// they made for someone whose role lets them make agents.
export const manages = (agent) => isAdmin.value || Boolean(mayCreate.value && agent?.selfMade);

// The account this device last saw signed in (the server's public fields only: id, name,
// role, language and the like, no token), so a start with no network opens the app instead
// of a blank or a spinner. Only the server saying so (401/403) or signing out forgets it.
const REMEMBER_KEY = 'cc-agent-signed-in';
// The group rooms' sends whose answer never came (pages/GroupRoomPage.vue): request ids kept for a
// retry in this tab. They are the account's, so signing out (or the server saying the sign-in is
// gone) drops them here, whether a group room is open or not.
export const GROUP_UNSENT_STORE = 'cc-group-unsent';
function remember(user) {
  try { if (user) localStorage.setItem(REMEMBER_KEY, JSON.stringify(user)); else localStorage.removeItem(REMEMBER_KEY); } catch { /* storage is optional */ }
  if (!user) { try { sessionStorage.removeItem(GROUP_UNSENT_STORE); } catch { /* storage is optional */ } }
}
function remembered() {
  try { const user = JSON.parse(localStorage.getItem(REMEMBER_KEY) || 'null'); return user && user.id ? user : null; } catch { return null; }
}

function applyUser(user, { keep = true } = {}) {
  currentUser.value = user;
  if (keep) remember(user);
  if (user?.language) setLang(user.language, { persist: false });
}

const VERIFY_TIMEOUT_MS = 8000, VERIFY_RETRY_FOR_MS = 90 * 1000;

// Only the server saying so signs the page out. A check that fails any other way, the
// service restarting for a new version, a proxy answering 502, a network that just
// changed, is asked again instead of showing the sign-in screen; a sign-in still valid on
// the server was otherwise lost at every restart. Each check keeps its own time limit.
// A device that remembers an account opens the app with it at once and checks behind it;
// while checks fail, a note says the connection is down and they keep being asked until
// one gets through, so a weak network still shows the app. Only a device never signed in
// waits on the start page, and after 90 s shows the sign-in. Signing out while the checks
// go on ends them: nothing puts the account back.
const signedOut = (e) => e?.status === 401 || e?.status === 403;
let checking = null, wake = null;
// Bumped by every sign-in and sign-out on this page. A request sent before one of them answers
// for the session it was sent with: its 200 or 401 is dropped and the check asks again, instead
// of putting the earlier account back on screen or signing the new one out. Judged per
// request, so a check running across a sign-in still ends on the new answer.
let turn = 0;
const nap = (ms) => new Promise((resolve) => {
  const done = () => { clearTimeout(timer); if (wake === done) wake = null; resolve(); };
  const timer = setTimeout(done, ms);
  wake = done;
});
export function verifyAuth() {
  if (!checking) checking = check().finally(() => { checking = null; });
  return checking;
}
async function check() {
  let shown = Boolean(currentUser.value);
  if (!shown) {
    const fallback = remembered();
    if (fallback) { applyUser(fallback, { keep: false }); authLoading.value = false; shown = true; }
    else authLoading.value = true;
  }
  authError.value = null;
  try {
    let data;
    const until = Date.now() + VERIFY_RETRY_FOR_MS;
    for (let wait = 1000; ; wait = Math.min(wait * 2, 8000)) {
      const sent = turn;
      try {
        data = await api('/auth/verify', { signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS) });
        if (sent !== turn) continue;
        break;
      } catch (e) {
        if (sent !== turn) continue;
        if (signedOut(e)) throw e;
        // Shown, or signed in meanwhile from another tab: kept, with the note.
        if (shown || currentUser.value) {
          if (!currentUser.value) { connectionTrouble.value = false; return; }
          if (!shown) { shown = true; authLoading.value = false; }
          connectionTrouble.value = true;
        } else if (Date.now() + wait > until) throw e;
        await nap(wait);
      }
    }
    // Signed out while this check was on its way: its answer does not sign back in.
    if (shown && !currentUser.value) { connectionTrouble.value = false; return; }
    applyUser(data.user);
    connectionTrouble.value = false;
  } catch (e) {
    connectionTrouble.value = false;
    currentUser.value = null;
    if (signedOut(e)) remember(null);
  } finally {
    authLoading.value = false;
  }
}

// The device says it has lost or got back its network: say so at once, and check again
// (back online, without waiting out the pause between checks).
if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('offline', () => { if (currentUser.value) { connectionTrouble.value = true; void verifyAuth(); } });
  window.addEventListener('online', () => { if (currentUser.value && connectionTrouble.value) { wake?.(); void verifyAuth(); } });
}

export async function login(username, password) {
  authError.value = null;
  const data = await api('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
  // Two-step sign-in is on for the account: no session yet, a ticket to hand back
  // with the code (loginCode below).
  if (data.step === 'code') return { step: 'code', ticket: data.ticket };
  turn++;
  applyUser(data.user);
  return data.user;
}
export async function loginCode(ticket, code) {
  const data = await api('/auth/login/code', { method: 'POST', body: JSON.stringify({ ticket, code }) });
  turn++;
  applyUser(data.user);
  return data.user;
}

// Signed in by a phone approving this page's QR request (src/js/qrLogin.js).
export function signedInByQr(user) { authError.value = null; turn++; applyUser(user); }

export async function logout() {
  try {
    await api('/auth/logout', { method: 'POST' });
  } finally {
    turn++;
    currentUser.value = null;
    remember(null);
  }
}

export async function updateCurrentUser(patch) {
  const sent = turn;
  const data = await api('/auth/me', {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
  // Signed out or in as someone else meanwhile: the answer is the earlier account's.
  if (sent === turn) applyUser(data.user);
  return data.user;
}

export async function changePassword(oldPassword, newPassword, code) {
  return api('/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ oldPassword, newPassword, ...(code ? { code } : {}) }),
  });
}
