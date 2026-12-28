// What an organization's managed settings say about Claude Code's hooks, as far as they can be read
// on this computer: the scope gate of a scoped agent is a hook, and nothing CC Agent writes takes
// precedence over managed settings (https://code.claude.com/docs/en/managed-settings). Read, never
// changed. Every place is looked at, also one Claude Code would pass over for a higher one: a single
// one that may keep hooks from running is enough not to count on them. What a server or a helper
// program delivers at Claude Code's start is not here to be read; the count of marked calls
// (scopeHooks.js gateArrival) is what notices that.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');

const FOLDER = { darwin: '/Library/Application Support/ClaudeCode', linux: '/etc/claude-code' };
const SIZE_MAX = 4 * 1024 * 1024;
// A plain file's content (a link to one too), up to SIZE_MAX. A pipe or a device at that name is not
// waited on, which would hold the launch, nor read, which may never end.
function readPlain(name) {
  const fd = fs.openSync(name, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
  try {
    const s = fs.fstatSync(fd);
    if (!s.isFile() || s.size > SIZE_MAX) throw Object.assign(new Error('not a plain file of a usual size'), { code: 'EFTYPE' });
    return fs.readFileSync(fd);
  } finally { fs.closeSync(fd); }
}
const digest = (data) => createHash('sha256').update(data).digest('hex');

const on = (v) => v !== undefined && v !== null && v !== false && v !== 'false';
// Whether a setting, at any depth, switches hooks off or keeps them to the organization's own. A
// value that is neither yes nor no counts as yes.
function limitsHooks(settings) {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return false;
  return Object.entries(settings).some(([key, v]) => {
    if (key === 'disableAllHooks' || key === 'allowManagedHooksOnly') return on(v);
    if (key === 'strictPluginOnlyCustomization') return Array.isArray(v) ? v.includes('hooks') : on(v);
    if (key === 'CLAUDE_CODE_SAFE_MODE' || key === 'CLAUDE_CODE_SIMPLE') return on(v) && v !== '' && String(v) !== '0';
    return limitsHooks(v);
  });
}

const parseJson = (data) => (data.length ? JSON.parse(data.toString('utf8')) : {});
const parsePlist = (data) => JSON.parse(execFileSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', '-'], { input: data, encoding: 'utf8', timeout: 5000, stdio: ['pipe', 'pipe', 'ignore'] }));
// {state, print, source}. state: 'clear' (nothing found that keeps hooks from running), 'off' (a
// setting does) or 'unknown' (something is there that cannot be read, or whose settings only a
// program of the organization's gives). print: a fingerprint of all that was read. source: the
// file the state comes from.
function managedPolicy({ home, platform = process.platform, user = os.userInfo().username } = {}) {
  const read = [], found = { off: null, unknown: null };
  const folder = (dir) => {
    file(path.join(dir, 'managed-settings.json'), parseJson);
    const parts = path.join(dir, 'managed-settings.d');
    let names = [];
    try { names = fs.readdirSync(parts); } catch (e) { if (e.code !== 'ENOENT') { found.unknown ||= parts; read.push([parts, e.code]); } }
    for (const n of names.filter((x) => x.endsWith('.json') && !x.startsWith('.')).sort()) file(path.join(parts, n), parseJson);
  };
  const file = (name, parse) => {
    let data;
    try { data = readPlain(name); } catch (e) { if (e.code !== 'ENOENT') { found.unknown ||= name; read.push([name, e.code]); } return; }
    read.push([name, digest(data)]);
    try {
      const settings = parse(data);
      if (!settings || typeof settings !== 'object' || Array.isArray(settings)) throw new Error('not an object');
      if (limitsHooks(settings)) found.off ||= name;
      if (on(settings.policyHelper)) found.unknown ||= name;
    } catch { found.unknown ||= name; }
  };
  if (FOLDER[platform]) folder(FOLDER[platform]); else found.unknown = platform;
  // Under Windows' Linux, Claude Code may take the Windows side's settings too.
  if (platform === 'linux' && /microsoft/i.test(os.release())) folder('/mnt/c/Program Files/ClaudeCode');
  // A configuration profile's settings, for the computer and for this user.
  if (platform === 'darwin') for (const d of ['', user]) file(path.join('/Library/Managed Preferences', d, 'com.anthropic.claudecode.plist'), parsePlist);
  // What an organization's server delivered last, which Claude Code starts on.
  file(path.join(home || os.homedir(), '.claude', 'remote-settings.json'), parseJson);
  const state = found.off ? 'off' : found.unknown ? 'unknown' : 'clear';
  return { state, print: digest(JSON.stringify(read)), source: found.off || found.unknown };
}
module.exports = { managedPolicy, limitsHooks };
