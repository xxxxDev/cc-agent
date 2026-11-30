// The direct link (server/directLink.js): a WebRTC data channel to the service,
// offered over the live-update socket once it is open, that the page's API calls (api.js) and
// terminals (TerminalPane.vue) use while it is open. Public STUN only: where no direct path can
// be found (most phone networks) it never opens and everything goes the usual way. A call that
// was never sent goes the usual way too; one the channel lost after sending fails as a lost
// fetch would (a GET is simply asked again the usual way).
const ICE = [{urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302']}];
const CHUNK = 60 * 1024, MORE = 1, JSON_KIND = 2;
// How long the offer may take to gather its addresses, and the link to open.
const GATHER_MS = 3000, OPEN_MS = 15000;
// A call the page may send this way: its body at most this long.
const MAX_BODY = 1024 * 1024;

let pc = null, dc = null, state = 'off', nextId = 1, sendSignal = null, openTimer = null;
let inParts = [], inLength = 0;
// Links that never opened in a row: after three the page stops offering until it is reloaded.
let failures = 0;
const calls = new Map(), sockets = new Map(), listeners = new Set();
const encoder = new TextEncoder(), decoder = new TextDecoder();

export const directState = () => state;
export function onDirectState(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function setState(next) { if (state === next) return; state = next; for (const fn of listeners) { try { fn(next); } catch { /* a listener's own */ } } }

function send(obj) {
  if (state !== 'open' || !dc || dc.readyState !== 'open') return false;
  const buf = encoder.encode(JSON.stringify(obj));
  try {
    for (let at = 0; at < buf.length || at === 0; at += CHUNK) {
      const end = Math.min(buf.length, at + CHUNK);
      const piece = new Uint8Array(1 + end - at);
      piece[0] = (end < buf.length ? MORE : 0) | JSON_KIND;
      piece.set(buf.subarray(at, end), 1);
      dc.send(piece);
      if (buf.length === 0) break;
    }
    return true;
  } catch { stopDirect(); return false; }
}

function received(event) {
  const m = new Uint8Array(event.data);
  if (!m.length || !(m[0] & JSON_KIND)) return stopDirect();
  inParts.push(m.subarray(1)); inLength += m.length - 1;
  if (m[0] & MORE) return;
  const whole = new Uint8Array(inLength);
  let at = 0; for (const p of inParts) { whole.set(p, at); at += p.length; }
  inParts = []; inLength = 0;
  let msg; try { msg = JSON.parse(decoder.decode(whole)); } catch { return stopDirect(); }
  // The link was switched off: what came before this has arrived; let it go.
  // Nothing is in flight on the server then: a call still waiting was refused unsent.
  if (msg.k === 'bye') { failures = 3; stopDirect({tell: true, unsent: true}); return; }
  // An answer: its status and headers, its text in pieces, then its end (server/directLink.js).
  const c = calls.get(msg.id);
  if (c) {
    if (msg.k === 'res') { c.head = msg; c.text = []; return; }
    if (msg.k === 'body' && c.head && typeof msg.d === 'string') { c.text.push(msg.d); return; }
    if (msg.k === 'end' && c.head) { calls.delete(msg.id); c.done({k: 'res', status: c.head.status, headers: c.head.headers, body: c.text.join('')}); return; }
    if (msg.k === 'nt' || msg.k === 'err') { calls.delete(msg.id); c.done(msg); return; }
  }
  const s = sockets.get(msg.id);
  if (!s) return;
  if (msg.k === 'wso') s._opened();
  else if (msg.k === 'wsm') s._message(msg.d);
  else if (msg.k === 'wsx') { sockets.delete(msg.id); s._closed(); }
}

// Called with the live socket's send once it is open (liveUpdates.js).
export async function startDirect(signal) {
  stopDirect();
  if (!globalThis.RTCPeerConnection || failures >= 3) return;
  sendSignal = signal;
  setState('connecting');
  const mine = pc = new RTCPeerConnection({iceServers: ICE});
  const channel = dc = mine.createDataChannel('cc-agent', {ordered: true});
  channel.binaryType = 'arraybuffer';
  channel.onopen = () => { if (dc !== channel) return; clearTimeout(openTimer); failures = 0; setState('open'); };
  channel.onclose = () => { if (dc === channel) stopDirect(); };
  channel.onerror = () => { if (dc === channel) stopDirect(); };
  channel.onmessage = received;
  mine.onconnectionstatechange = () => { if (pc === mine && ['failed', 'closed'].includes(mine.connectionState)) stopDirect(); };
  openTimer = setTimeout(() => { if (pc === mine && state !== 'open') { failures++; stopDirect(); } }, OPEN_MS);
  try {
    await mine.setLocalDescription(await mine.createOffer());
    // Every address in the one offer: the socket takes a few messages a second.
    await new Promise((resolve) => {
      if (mine.iceGatheringState === 'complete') return resolve();
      const t = setTimeout(resolve, GATHER_MS);
      mine.addEventListener('icegatheringstatechange', () => { if (mine.iceGatheringState === 'complete') { clearTimeout(t); resolve(); } });
    });
    if (pc !== mine) return;
    sendSignal({type: 'rtc-offer', sdp: mine.localDescription.sdp});
  } catch { if (pc === mine) { failures++; stopDirect(); } }
}

// The server's side of the setting up, from the live socket.
export async function directSignal(msg) {
  if (!pc) return;
  const mine = pc;
  try {
    if (msg.type === 'rtc-none') { failures = 3; stopDirect(); }
    else if (msg.type === 'rtc-answer' && typeof msg.sdp === 'string') await mine.setRemoteDescription({type: 'answer', sdp: msg.sdp});
    else if (msg.type === 'rtc-candidate' && typeof msg.candidate === 'string') await mine.addIceCandidate({candidate: msg.candidate, sdpMid: msg.mid});
  } catch { /* a candidate it does not take; the open timer decides */ }
}

// The live socket closed, or the page let the link go: what was in flight is told.
export function stopDirect({tell = false, unsent = false} = {}) {
  clearTimeout(openTimer); openTimer = null;
  const hadPc = pc;
  if (tell && hadPc && sendSignal) { try { sendSignal({type: 'rtc-close'}); } catch { /* socket gone */ } }
  const channel = dc; pc = null; dc = null; inParts = []; inLength = 0;
  try { channel?.close(); } catch { /* gone */ }
  try { hadPc?.close(); } catch { /* gone */ }
  for (const c of calls.values()) c.done({k: unsent ? 'nt' : 'err'});
  calls.clear();
  for (const s of sockets.values()) s._closed();
  sockets.clear();
  setState('off');
}
// The live socket was refused the link for good (rtc-none): no more offers in this page.
export const directRefused = () => failures >= 3;

// An API call by the link, or null when it cannot go this way (api.js then fetches).
// Resolves {status, headers, text}; rejects as fetch would when the link lost it after sending
// (error.lostAfterSending) or the caller's signal aborted it.
export function directCall(endpoint, {method = 'GET', headers = {}, body, signal} = {}) {
  if (state !== 'open') return null;
  if (body !== undefined && body !== null && (typeof body !== 'string' || body.length > MAX_BODY)) return null;
  if (/^\/auth(\/|$|\?)/.test(endpoint)) return null;
  const sentHeaders = {};
  for (const [k, v] of Object.entries(headers)) {
    const name = k.toLowerCase();
    if (name === 'content-type' && v === 'application/json') sentHeaders[name] = v;
    else if (name === 'x-csrf-token' && /^[a-f0-9]{64}$/.test(v)) sentHeaders[name] = v;
    else if (name === 'x-csrf-token' && !v) continue;
    else return null;
  }
  if (signal?.aborted) return Promise.reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const onAbort = () => { if (calls.delete(id)) reject(signal.reason ?? new DOMException('Aborted', 'AbortError')); };
    calls.set(id, {done(msg) {
      signal?.removeEventListener?.('abort', onAbort);
      if (msg.k === 'res') return resolve({status: msg.status, headers: msg.headers || {}, text: typeof msg.body === 'string' ? msg.body : ''});
      // Not taken by the link (nothing done, or a read whose answer goes the usual way).
      if (msg.k === 'nt') { const error = new TypeError('Failed to fetch'); error.notSent = true; return reject(error); }
      const error = new TypeError('Failed to fetch'); error.lostAfterSending = true; reject(error);
    }});
    signal?.addEventListener?.('abort', onAbort, {once: true});
    if (!send({k: 'req', id, method, path: '/api' + endpoint, headers: sentHeaders, ...(body !== undefined && body !== null ? {body} : {})})) {
      calls.delete(id);
      const error = new TypeError('Failed to fetch'); error.notSent = true; reject(error);
    }
  });
}

// A terminal's socket by the link, shaped as the WebSocket TerminalPane.vue uses (text only).
class DirectSocket {
  constructor(path) {
    this.readyState = 0; this.onopen = null; this.onmessage = null; this.onclose = null; this.onerror = null;
    this.id = nextId++; sockets.set(this.id, this);
    if (!send({k: 'ws', id: this.id, path})) setTimeout(() => this._closed(), 0);
  }
  _opened() { if (this.readyState !== 0) return; this.readyState = 1; this.onopen?.({}); }
  _message(d) { if (this.readyState === 1) this.onmessage?.({data: d}); }
  _closed() { if (this.readyState === 3) return; const was = this.readyState; this.readyState = 3; sockets.delete(this.id); if (was === 0) this.onerror?.({}); this.onclose?.({code: 1006}); }
  send(d) { if (this.readyState === 1 && typeof d === 'string') send({k: 'wsm', id: this.id, d}); }
  close() { if (this.readyState === 3) return; send({k: 'wsc', id: this.id}); this._closed(); }
}
// The terminal at path (/terminal/…): by the link when it is open, else a WebSocket.
export function openSocket(path) {
  if (state === 'open') return new DirectSocket(path);
  return new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${path}`);
}
