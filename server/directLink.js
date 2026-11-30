'use strict';
// The direct link: a WebRTC data channel between an open page and this service,
// beside its live-update socket (liveUpdates.js), so the page's API calls and its terminals go the
// short way between the two devices rather than through the tunnel. Public STUN only, no relay, so a network that allows no direct
// path (most phone networks) simply never opens it and the page goes on as before.
//
// Trust: the channel is set up over the live socket, which was signed in; what comes over it is
// sent on to this service as an ordinary request from outside, with the sign-in of that socket,
// the page's Origin and Host and the address it came from (cf-connecting-ip), and cdn-loop set,
// so every check a tunnelled request meets it meets too (the bridge refuses it, rate limits
// count it against that address, CSRF is checked). Only /api/ paths and /terminal/ sockets, never
// /api/auth/ (sign-in cookies are the browser's own), a few headers and methods. The link ends
// with its socket, and so with the sign-in.
//
// Messages are cut into pieces a browser takes in one data-channel message (Safari's is 64 KiB):
// each piece is [flags:1][bytes], flags bit 0 "more follows", bit 1 "JSON".
const http = require('node:http');
const WebSocket = require('ws');

const CHUNK = 60 * 1024;
// The page's messages: an API call's body (the site takes 100 KB of JSON) with room to spare.
const MAX_IN = 1024 * 1024 + 64 * 1024;
const ICE = ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'];
const MAX_SDP = 16 * 1024;
// Per link: calls in flight and terminals open at once.
const MAX_CALLS = 24, MAX_SOCKETS = 8;
// Longer than Cloudflare's 100 s, so a slow change is not reported lost while it goes on.
const CALL_TIMEOUT_MS = 120_000;
// An answer goes to the page piece by piece as it comes (never whole in memory): reading from the
// service waits while the channel holds more than HIGH_WATER unsent. A read's answer that is not
// JSON, or larger than ANSWER_MAX, is not taken here (the page fetches it the usual way).
const HIGH_WATER = 1024 * 1024, ANSWER_MAX = 16 * 1024 * 1024, BODY_PIECE = 48 * 1024;
// Calls in flight for one account, over all its links.
const MAX_CALLS_PERSON = 48;
const perPerson = new Map();
const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
// Each request header the page may set, with the value checked.
const HEADERS = {
  'content-type': (v) => v === 'application/json',
  'x-csrf-token': (v) => /^[a-f0-9]{64}$/.test(v),
};
// The answer's headers the page reads.
const ANSWER_HEADERS = ['content-type', 'retry-after'];

let lib;
function load() {
  if (lib === undefined) { try { lib = require('node-datachannel'); } catch { lib = null; } }
  return lib;
}
const available = () => !!load();

const MORE = 1, JSON_KIND = 2;
function pieces(buf) {
  const out = [];
  for (let at = 0; at < buf.length || at === 0; at += CHUNK) {
    const end = Math.min(buf.length, at + CHUNK);
    out.push(Buffer.concat([Buffer.from([(end < buf.length ? MORE : 0) | JSON_KIND]), buf.subarray(at, end)]));
    if (buf.length === 0) break;
  }
  return out;
}

// A path the page may call: /api/… already in its plain form (what new URL() would make of it),
// not /api/auth/…, with no characters a request line should not carry.
function pathAllowed(p) {
  if (typeof p !== 'string' || p.length > 2048 || !/^\/api\/[\x21-\x7e]*$/.test(p)) return false;
  let u;
  try { u = new URL(p, 'http://x'); } catch { return false; }
  if (u.pathname + u.search !== p || /%2e|%2f|%5c|\\/i.test(u.pathname)) return false;
  return !/^\/api\/auth(\/|$)/i.test(u.pathname) && u.pathname.startsWith('/api/');
}
// A terminal the page may open, as terminal.js names them.
const socketAllowed = (p) => typeof p === 'string' && p.length <= 300 && /^\/terminal\/[A-Za-z0-9/_-]+$/.test(p) && !p.includes('//');

// Every link open now, for closeAll() when an admin turns the link off: each takes no new call,
// and ends once the answers in flight are sent (the one that turned it off among them), or
// after graceMs.
const links = new Set();
function closeAll(graceMs = 0) { const n = links.size; for (const l of [...links]) l.drain(graceMs); return n; }

// One page's link. who: what the live socket was signed in and opened with
// ({token, origin, host, ip, port}). sendSignal(msg): to the page over that socket.
function createLink({ who, sendSignal, onOpen = () => {}, onClose = () => {}, iceServers = ICE }) {
  const d = load();
  if (!d) return null;
  let pc;
  try { pc = new d.PeerConnection('cc-agent', { iceServers, maxMessageSize: 256 * 1024 }); } catch { return null; }
  let dc = null, open = false, done = false, draining = false, flushing = false, inParts = [], inLength = 0, self = null;
  const calls = new Map(), sockets = new Map();
  pc.onLocalDescription((sdp, type) => { if (!done) sendSignal({ type: 'rtc-answer', sdp, sdpType: type }); });
  pc.onLocalCandidate((candidate, mid) => { if (!done) sendSignal({ type: 'rtc-candidate', candidate, mid }); });
  // What waits for the channel to empty: answers and terminals paused at HIGH_WATER.
  const paused = new Set();
  const full = (times = 1) => { try { return dc.bufferedAmount() > HIGH_WATER * times; } catch { return false; } };
  const hold = (stream) => { if (full()) { paused.add(stream); try { stream.pause(); } catch { /* gone */ } } };
  pc.onDataChannel((ch) => {
    if (dc || ch.getLabel() !== 'cc-agent') { try { ch.close(); } catch { /* gone */ } return; }
    dc = ch;
    try { ch.setBufferedAmountLowThreshold(HIGH_WATER / 4); } catch { /* older library */ }
    ch.onBufferedAmountLow(() => {
      for (const x of [...paused]) { paused.delete(x); try { x.resume(); } catch { /* gone */ } }
    });
    const opened = () => { if (open || done) return; open = true; onOpen(); };
    ch.onOpen(opened);
    if (ch.isOpen()) opened();
    ch.onClosed(() => end());
    ch.onError(() => end());
    ch.onMessage((m) => {
      // A page that sends and never reads ends its link (8 MB waiting: past what paused answers and terminals leave): what waits for it would only grow.
      if (done || typeof m === 'string' || full(8)) return end();
      const flags = m[0];
      if (!(flags & JSON_KIND) || ((flags & MORE) && m.length < 1 + CHUNK)) return end();
      inParts.push(m.subarray(1)); inLength += m.length - 1;
      if (inLength > MAX_IN) return end();
      if (flags & MORE) return;
      const whole = inParts.length === 1 ? inParts[0] : Buffer.concat(inParts, inLength);
      inParts = []; inLength = 0;
      let msg;
      try { msg = JSON.parse(whole.toString('utf8')); } catch { return end(); }
      if (!msg || typeof msg !== 'object') return end();
      handle(msg);
    });
  });
  links.add(link());
  function send(obj) {
    if (!open || done) return false;
    try { for (const p of pieces(Buffer.from(JSON.stringify(obj)))) dc.sendMessageBinary(p); return true; } catch { end(); return false; }
  }
  // What the service is told about who asks: the live socket's sign-in, page and address.
  function headersFor(extra = {}) {
    return {
      host: who.host, origin: who.origin,
      cookie: `session_id=${who.token}` + (extra.csrf ? `; csrf_token=${extra.csrf}` : ''),
      'cf-connecting-ip': who.ip, 'cdn-loop': 'cc-agent-direct',
      'user-agent': who.userAgent || 'cc-agent-direct',
      ...(who.language ? { 'accept-language': who.language } : {}),
    };
  }
  function handle(msg) {
    const id = msg.id;
    if (!Number.isSafeInteger(id) || id < 1) return end();
    if (msg.k === 'req') return call(id, msg);
    if (msg.k === 'ws') return draining ? send({ k: 'wsx', id }) : openSocket(id, msg.path);
    if (msg.k === 'wsm') { const s = sockets.get(id); if (s && typeof msg.d === 'string' && msg.d.length <= 64 * 1024 && s.readyState === 1) s.send(msg.d); return; }
    if (msg.k === 'wsc') { const s = sockets.get(id); if (s) { sockets.delete(id); try { s.close(); } catch { /* gone */ } } return; }
    end();
  }
  // A call's slot, counted for the link and the account.
  const take = () => { const n = perPerson.get(who.owner) || 0; if (n >= MAX_CALLS_PERSON) return false; perPerson.set(who.owner, n + 1); return true; };
  const give = () => { const n = (perPerson.get(who.owner) || 1) - 1; if (n > 0) perPerson.set(who.owner, n); else perPerson.delete(who.owner); };
  // A call done: its last word to the page (if any) first, then its slot freed.
  function finish(id, last) { if (!calls.has(id)) return false; if (last) send(last); calls.delete(id); give(); if (draining && !calls.size) endWhenSent(); return true; }
  // Answered by the page itself the usual way: nothing was done here (or only a read).
  const notTaken = (id) => send({ k: 'nt', id });
  function call(id, msg) {
    const method = typeof msg.method === 'string' ? msg.method.toUpperCase() : '';
    const body = msg.body === undefined || msg.body === null ? null : msg.body;
    if (calls.has(id)) return end();
    if (draining || calls.size >= MAX_CALLS || !METHODS.has(method) || !pathAllowed(msg.path) || (body !== null && typeof body !== 'string')) return notTaken(id);
    const asked = msg.headers && typeof msg.headers === 'object' ? msg.headers : {};
    const headers = {};
    for (const [k, v] of Object.entries(asked)) {
      const name = String(k).toLowerCase();
      if (!HEADERS[name] || typeof v !== 'string' || !HEADERS[name](v)) return notTaken(id);
      headers[name] = v;
    }
    if (!take()) return notTaken(id);
    const csrf = headers['x-csrf-token'];
    const read = method === 'GET';
    const req = http.request({
      host: '127.0.0.1', port: who.port, method, path: msg.path,
      headers: { ...headersFor({ csrf }), ...headers, ...(body !== null ? { 'content-length': Buffer.byteLength(body) } : {}) },
      timeout: CALL_TIMEOUT_MS,
    }, (res) => {
      const type = String(res.headers['content-type'] || '');
      const length = Number(res.headers['content-length'] || 0);
      // A read whose answer is a file or too large: the page asks for it the usual way.
      if (read && ((type && !/^application\/json\b/i.test(type)) || length > ANSWER_MAX)) { req.destroy(); finish(id, { k: 'nt', id }); return; }
      const out = {};
      for (const h of ANSWER_HEADERS) if (typeof res.headers[h] === 'string') out[h] = res.headers[h];
      if (!send({ k: 'res', id, status: res.statusCode, headers: out })) { req.destroy(); finish(id); return; }
      res.setEncoding('utf8');
      let size = 0;
      res.on('data', (text) => {
        if (!calls.has(id)) return;
        size += Buffer.byteLength(text);
        if (size > ANSWER_MAX) { req.destroy(); finish(id, { k: 'err', id }); return; }
        for (let at = 0; at < text.length; at += BODY_PIECE) if (!send({ k: 'body', id, d: text.slice(at, at + BODY_PIECE) })) { req.destroy(); finish(id); return; }
        hold(res);
      });
      res.on('end', () => finish(id, { k: 'end', id }));
      res.on('error', () => finish(id, { k: 'err', id }));
    });
    calls.set(id, req);
    req.on('timeout', () => req.destroy());
    req.on('error', () => finish(id, { k: 'err', id }));
    if (body !== null) req.write(body);
    req.end();
  }
  function openSocket(id, path) {
    if (sockets.has(id) || sockets.size >= MAX_SOCKETS || !socketAllowed(path)) return send({ k: 'wsx', id });
    let s;
    try { s = new WebSocket(`ws://127.0.0.1:${who.port}${path}`, { headers: headersFor(), maxPayload: 4 * 1024 * 1024 }); } catch { return send({ k: 'wsx', id }); }
    sockets.set(id, s);
    s.on('open', () => send({ k: 'wso', id }));
    // A terminal that outruns the channel waits; terminal.js ends it once 2 MB back up, as over HTTP.
    s.on('message', (data, binary) => { if (!binary && sockets.get(id) === s) { send({ k: 'wsm', id, d: data.toString('utf8') }); hold(s); } });
    const gone = () => { if (sockets.get(id) === s) { sockets.delete(id); send({ k: 'wsx', id }); } };
    s.on('close', gone);
    s.on('error', gone);
    s.on('unexpected-response', () => { try { s.terminate(); } catch { /* gone */ } gone(); });
  }
  // Switched off: once the last answers are queued the page is told to let the link go, so they
  // arrive (closing here would drop what is still on its way); the grace timer ends it otherwise.
  function endWhenSent() {
    if (done || flushing) return;
    flushing = true;
    if (!send({ k: 'bye' })) end();
  }
  function end() {
    if (done) return;
    done = true;
    links.delete(self);
    const was = open; open = false;
    for (const r of calls.values()) { try { r.destroy(); } catch { /* gone */ } give(); }
    calls.clear();
    paused.clear();
    for (const s of sockets.values()) { try { s.terminate(); } catch { /* gone */ } }
    sockets.clear();
    try { dc?.close(); } catch { /* gone */ }
    try { pc.close(); } catch { /* gone */ }
    if (was) onClose();
  }
  function link() {
    self = {
      get open() { return open; },
      get ended() { return done; },
      offer(sdp) { try { pc.setRemoteDescription(sdp, 'offer'); } catch { end(); } },
      candidate(candidate, mid) { try { pc.addRemoteCandidate(candidate, mid); } catch { /* not one it takes */ } },
      close: end,
      drain(graceMs = 0) {
        if (done || draining) return;
        draining = true;
        for (const s of sockets.values()) { try { s.terminate(); } catch { /* gone */ } }
        if (!graceMs) return end();
        setTimeout(end, graceMs).unref?.();
        if (!calls.size) endWhenSent();
      },
    };
    return self;
  }
  return self;
}

module.exports = { createLink, closeAll, available, pieces, pathAllowed, socketAllowed, MAX_SDP, CHUNK, ICE };
