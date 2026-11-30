// Double-submit CSRF: the server mints a JS-readable csrf_token cookie on any
// /api request that lacks one (server/middlewares/requestGuards.js), and every
// unsafe method has to echo it back in this header. This module is the single
// fetch client for mutations and deliberately has no Vue/browser-startup side effects.
import { directCall } from './directLink.js';

const UNSAFE_METHOD = /^(?:POST|PUT|PATCH|DELETE)$/i;

function csrfToken() {
  const match = document.cookie.match(/(?:^|;\s*)csrf_token=([^;]*)/);
  return match ? decodeURIComponent(match[1]) : '';
}

// By the direct link when it is open (directLink.js), else by fetch. Only the
// plain calls go that way: a method, JSON headers, a string body and a signal.
// A read goes the usual way at least every half hour: the browser's sign-in cookie is renewed
// only by an answer it receives itself (authController touchActivity), never one by the link.
const COOKIE_RENEW_MS = 30 * 60_000;
let lastFetchAt = Date.now();
async function viaDirect(endpoint, options, headers) {
  if (Object.keys(options).some((key) => !['method', 'body', 'headers', 'signal'].includes(key))) return null;
  if (!UNSAFE_METHOD.test(options.method || 'GET') && Date.now() - lastFetchAt > COOKIE_RENEW_MS) return null;
  const asked = directCall(endpoint, { method: options.method || 'GET', headers, body: options.body, signal: options.signal });
  if (!asked) return null;
  try {
    const r = await asked;
    // Not signed in by the link's sign-in (the socket's): asked again with the browser's own.
    if (r.status === 401) return null;
    return { ok: r.status >= 200 && r.status < 300, status: r.status, text: r.text };
  } catch (error) {
    // Never sent, or a read lost on the way: asked again the usual way. A change the link
    // lost after sending may have been made, so it fails as a lost fetch would.
    if (error?.notSent || (error?.lostAfterSending && !UNSAFE_METHOD.test(options.method || 'GET'))) return null;
    throw error;
  }
}

export async function api(endpoint, options = {}) {
  const method = options.method || 'GET';
  const headers = {
    'Content-Type': 'application/json',
    ...(UNSAFE_METHOD.test(method) ? { 'X-CSRF-Token': csrfToken() } : {}),
    ...(options.headers || {}),
  };
  let res = await viaDirect(endpoint, options, headers);
  let text;
  if (res) text = res.text;
  else {
    res = await fetch(`/api${endpoint}`, {
      credentials: 'include',
      headers,
      ...Object.fromEntries(Object.entries(options).filter(([key])=>key!=='headers')),
    });
    text = await res.text();
    lastFetchAt = Date.now();
  }
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    // non-JSON body (proxy/CORS error pages): fall through to status error
  }
  if (!res.ok) {
    const error = new Error(data.message || `Request failed: ${res.status}`);
    error.status = res.status;
    error.code = data.code;
    // The rest of the answer, for a page that reads more than the message (the
    // agents a disable could not stop, UserEditPage).
    error.data = data;
    throw error;
  }
  return data;
}

// A file sent as the body of a POST, with its upload progress (a message with
// attachments looked stuck while they went up). fetch()
// reports no upload progress, so this one request goes by XMLHttpRequest, with what
// api() sends (the cookie, the CSRF header) and the same answer and error.
export function apiUpload(endpoint, body, { method = 'POST', headers = {}, onProgress } = {}) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, `/api${endpoint}`);
    xhr.withCredentials = true;
    for (const [name, value] of Object.entries({ 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken(), ...headers })) xhr.setRequestHeader(name, value);
    if (onProgress) xhr.upload.onprogress = (event) => { if (event.lengthComputable && event.total) onProgress(event.loaded / event.total); };
    // As fetch() rejects when the request never got an answer.
    xhr.onerror = () => reject(new TypeError('Failed to fetch'));
    xhr.onabort = () => reject(new TypeError('Failed to fetch'));
    xhr.onload = () => {
      const text = xhr.responseText;
      let data = {};
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        // non-JSON body: fall through to status error, as api() does
      }
      if (xhr.status < 200 || xhr.status >= 300) {
        const error = new Error(data.message || `Request failed: ${xhr.status}`);
        error.status = xhr.status;
        error.code = data.code;
        error.data = data;
        // How long the server asks to wait (a 429), for an upload to try again then.
        const wait = Number(xhr.getResponseHeader?.('Retry-After'));
        if (wait > 0) error.retryAfter = wait;
        reject(error);
        return;
      }
      resolve(data);
    };
    xhr.send(body);
  });
}
