const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// What an agent may reach beyond its own workspace: folders it may use, folders
// carved out of those, folders it may only read, and websites. Set per agent by an admin; the default is
// nothing, the workspace alone. The runner turns it
// into Claude's restricted mode plus the OS sandbox: see SECURITY.md.
const LIMIT = 20;
const fail = (message) => Object.assign(new Error(message), { status: 400 });

// Where CC Agent keeps what no agent may reach: its own code and data (signing
// secrets, every user's conversations, other agents' bridge tokens), and the
// owner's credentials. An allowed folder may not be, or contain, any of these, so
// a folder that holds this repository cannot be granted, and an agent cannot talk
// an admin into it through a report's suggestion. Folders inside them can still be excluded.
// Also the folders of the programs agents are run with (node, claude, tmux: an agent
// that could rewrite them would run its own code as every later agent) and any path
// named in CC_AGENT_PROTECTED_PATHS (channel/runtimeTools.cjs).
const ROOT = path.resolve(__dirname, '..');
const runtimeTools = require('../channel/runtimeTools.cjs');
const unsandboxedCommands = require('../channel/unsandboxedCommands.cjs');
function protectedRoots() {
  const home = os.homedir();
  return [...new Set([ROOT, process.env.AGENT_DATA_DIR || path.join(ROOT, '.local'), process.env.DB_DIR, path.join(home, '.ssh'), path.join(home, '.claude'), path.join(home, '.config'), path.join(home, 'Library', 'Keychains'), ...runtimeTools.toolRoots(), ...runtimeTools.extraProtected()]
    .filter(Boolean).map((p) => path.resolve(p)))];
}
// The protected roots as the disk knows them, kept for a few seconds: every scope read
// checks each of its folders against them, and finding them walks PATH and resolves
// each one (about 5 ms a scope uncached).
let cachedRoots = { at: 0, key: '', roots: [] };
function canonicalRoots() {
  const key = [process.env.PATH, process.env.AGENT_DATA_DIR, process.env.DB_DIR, process.env.CC_AGENT_PROTECTED_PATHS, os.homedir()].join('\0');
  if (cachedRoots.key !== key || Date.now() - cachedRoots.at > 5000) cachedRoots = { at: Date.now(), key, roots: [...new Set(protectedRoots().map((r) => runtimeTools.canonical(r)))] };
  return cachedRoots.roots;
}
// The owner's shell startup files and Claude Code's own settings in the home folder.
const HOME_STARTUP = ['.zshrc', '.zprofile', '.zshenv', '.zlogin', '.zlogout', '.bashrc', '.bash_profile', '.bash_login', '.profile', '.claude', '.claude.json'];
const absolute = (entry) => (entry.startsWith('~') ? path.join(os.homedir(), entry.slice(1)) : entry);
const within = (inner, outer) => inner === outer || inner.startsWith(`${outer}/`);

const NUMBERED = '請寫資料夾的一般路徑，不能用 /.vol 或 /.resolve 開頭的寫法：\n';
// Absolute or home-relative, normalised, no "..", never the whole disk.
function folder(value) {
  if (typeof value !== 'string') throw fail('Folders must be text');
  const raw = value.trim();
  if (raw.length > 400 || raw.includes('\0') || !(raw === '~' || raw.startsWith('~/') || raw.startsWith('/'))) {
    throw fail(`A folder must start with / or ~/: ${raw.slice(0, 80)}`);
  }
  // Refused rather than resolved: "~/Desktop/proj/../.." reads as a project and
  // means the whole home directory.
  if (raw.split('/').includes('..')) throw fail(`A folder cannot contain "..": ${raw.slice(0, 80)}`);
  // Claude reads a permission rule's path as a pattern: an excluded folder named with
  // [ ] { } * ? would match nothing, and no escape is honoured.
  if (/[*?[\]{}]/.test(raw)) throw fail(`A folder name cannot contain * ? [ ] { }: ${raw.slice(0, 80)}`);
  // Each folder is written into the agent's CLAUDE.md and scope notice, one to a line in
  // backticks: a line break or a backtick in a name would end it and let the rest read
  // as instructions. Control characters likewise.
  if (/[\p{Cc}\p{Zl}\p{Zp}`]/u.test(raw)) throw fail('A folder name cannot contain a line break, a control character or a backtick');
  const home = raw.startsWith('~');
  const typed = path.posix.normalize(home ? `/${raw.slice(1)}` : raw).replace(/\/+$/, '');
  // Kept by its ordinary name: the sandbox knows a folder by that one alone, so a rule with
  // another (/System/Volumes/Data/Users/me/x) would neither open nor close it.
  const rest = home ? typed : runtimeTools.plain(typed);
  if (runtimeTools.untold(typed)) throw fail(NUMBERED + raw);
  if (!home && !rest) throw fail('The whole disk cannot be granted');
  return (home ? '~' : '') + rest;
}

// What may be granted as an allowed folder: a normalised folder that is not a
// whole home, a whole top-level directory or all volumes, and holds none of
// CC Agent's own data or the owner's credentials.
function allowedFolder(value) {
  const entry = folder(value);
  const abs = path.resolve(absolute(entry));
  // Judged as the disk knows it, so /USERS/Shared is /Users/Shared.
  const real = runtimeTools.canonical(abs), depth = real.split('/').filter(Boolean).length;
  if (runtimeTools.untold(real)) throw fail(NUMBERED + entry);
  // The volumes behind /, the one that holds every home among them.
  if (depth < 2 || (process.platform === 'darwin' && within(real, '/system/volumes')) || (real.startsWith('/users/') && depth < 3) || real === runtimeTools.canonical(os.homedir())) {
    throw fail(`Too broad to grant: ${entry}. Name the project folder itself.`);
  }
  // A file is not a folder: a startup file granted "as a
  // folder" would be the agent's to write.
  try { if (!fs.statSync(abs).isDirectory()) throw fail(`Not a folder: ${entry}`); } catch (e) { if (e.status) throw e; }
  // The files Claude Code itself reads outside the sandbox when it starts, or starts an
  // agent's commands: the owner's shell startup files and Claude's own settings. An
  // agent that could write one would run what it wrote outside the sandbox.
  if (HOME_STARTUP.some((f) => runtimeTools.inside(abs, path.join(os.homedir(), f)))) throw fail(`A file the shell or Claude reads at start cannot be granted: ${entry}`);
  // Compared as the disk knows them: links followed, case folded (macOS volumes ignore
  // case, so /USERS/ME/.ssh is ~/.ssh).
  for (const root of canonicalRoots()) {
    if (root === '/' || real === root || real.startsWith(root + '/') || root.startsWith(real + '/')) throw fail(`Holds CC Agent's own data or credentials: ${entry}. Name a folder outside it.`);
  }
  return entry;
}

// A host name, optionally with a leading wildcard label. A wildcard must sit on a
// name one organisation owns: *.example.org, not *.co.uk or *.github.io, where
// anyone can have a subdomain.
const SHARED_SUFFIXES = new Set(['github.io', 'githubusercontent.com', 'vercel.app', 'netlify.app', 'pages.dev', 'workers.dev', 'herokuapp.com', 'web.app', 'firebaseapp.com', 'appspot.com', 'blogspot.com', 'cloudfront.net', 'amazonaws.com', 'azurewebsites.net', 'onrender.com', 'fly.dev', 'ngrok.io', 'trycloudflare.com']);
function website(value) {
  const host = String(value).trim().toLowerCase();
  if (!/^(\*\.)?([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)) throw fail(`Not a website name: ${host.slice(0, 80)}`);
  if (host.startsWith('*.')) {
    const base = host.slice(2), labels = base.split('.');
    const countrySecondLevel = labels.length === 2 && labels[1].length === 2 && ['co', 'com', 'org', 'net', 'gov', 'edu', 'ac'].includes(labels[0]);
    if (labels.length < 2 || countrySecondLevel || SHARED_SUFFIXES.has(base)) throw fail(`Too broad a wildcard: ${host}`);
  }
  return host;
}

// An MCP server the agent may use: its name as in
// its tools' names, mcp__<name>__…, e.g. claude_ai_Example or excel. None by default.
function mcpServer(value) {
  const name = String(value).trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(name) || name === 'executive') throw fail(`Not an MCP server name: ${name.slice(0, 80)}`);
  return name;
}

function list(values, each, label) {
  if (values === undefined || values === null) return [];
  if (!Array.isArray(values)) throw fail(`${label} must be a list`);
  const out = [...new Set(values.filter((v) => String(v ?? '').trim()).map(each))];
  if (out.length > LIMIT) throw fail(`At most ${LIMIT} ${label}`);
  return out;
}

function normalize(input) {
  if (input === undefined || input === null) input = {};
  if (typeof input !== 'object' || Array.isArray(input)) throw fail('Invalid access');
  return {
    allow: list(input.allow, allowedFolder, 'folders'),
    exclude: list(input.exclude, folder, 'excluded folders'),
    // Folders it may read and never write (what a program
    // run outside the sandbox saves, in a folder of that program's project). Checked as an
    // allowed folder is; agentStore.js refuses one over another folder of the same scope or
    // over a project folder of a program run outside the sandbox (its .env sits there), and
    // the runner keeps it out of every writable list. Present only when some are listed, so
    // every scope stored before reads the same. Only an admin sets them, like the folders.
    ...(() => { const readOnly = list(input.readOnly, allowedFolder, 'read-only folders'); return readOnly.length ? { readOnly } : {}; })(),
    domains: list(input.domains, website, 'websites'),
    // Present only when some are chosen, so every scope stored before reads the same.
    ...(() => { const mcp = list(input.mcp, mcpServer, 'MCP servers'); return mcp.length ? { mcp } : {}; })(),
    // Programs it may run outside the OS sandbox:
    // {program, folder, args}, checked as data here (channel/unsandboxedCommands.cjs)
    // and against the disk when saved and at every launch (agentStore.js); the runner
    // runs each through a wrapper of its own. Present only when some are listed, so every scope stored
    // before reads the same. Only an admin sets them, like the MCP ticks.
    ...(() => { const unsandboxed = unsandboxedCommands.list(input.unsandboxed); return unsandboxed.length ? { unsandboxed } : {}; })(),
    // Full access: no scope at all, the agent runs
    // like the owner's own terminal. Present only when on, so every scope stored
    // before it reads the same. Only on an agent an admin owns, and in a
    // template only one an admin alone makes agents from (agentStore.js enforces both).
    ...(input.full === true ? { full: true } : {}),
  };
}

// The access an agent runs with. Anything stored that no longer validates falls
// back to the workspace alone rather than to more.
function of(conversation) {
  try { return normalize(conversation?.access); } catch { return normalize({}); }
}

// The same scope entry by entry, as it is stored, for checking other agents against this one: a
// session may still run with a scope of which one entry no longer passes, and an agent can bring
// that about by what it does to one of its folders. What no longer passes is kept as it was
// written; only an excluded folder, which takes away, has to pass.
const asStored = (access) => (access && typeof access === 'object' && !Array.isArray(access) ? access : {});
const listed = (v) => (Array.isArray(v) ? v : []);
function entries(conversation) {
  const { exclude, readOnly = [], domains, mcp = [], unsandboxed = [], ...rest } = written(conversation);
  const passing = (list, check) => list.filter((v) => { try { check(v); return true; } catch { return false; } });
  return { ...rest, exclude: passing(exclude, folder), readOnly, domains: passing(domains, website).map(website), mcp: passing(mcp, mcpServer).map(mcpServer), unsandboxed: passing(unsandboxed, unsandboxedCommands.parse) };
}
// Everything in it as it is written, in the shape of a scope that passes.
function written(conversation) {
  const a = asStored(conversation?.access), texts = (v) => listed(v).filter((x) => typeof x === 'string' && !!x.trim());
  const folders = (v) => texts(v).map((x) => { try { return folder(x); } catch { return x; } });
  const readOnly = folders(a.readOnly), mcp = texts(a.mcp), unsandboxed = listed(a.unsandboxed).filter((x) => x && typeof x === 'object');
  return { allow: folders(a.allow), exclude: folders(a.exclude), ...(readOnly.length ? { readOnly } : {}), domains: texts(a.domains), ...(mcp.length ? { mcp } : {}), ...(unsandboxed.length ? { unsandboxed } : {}), ...(a.full === true ? { full: true } : {}) };
}
// What a page shows and a save is compared with: the scope it runs with (of) or, when an entry
// keeps that from being used, all that is written, for it to be put right rather than lost.
const shown = (conversation) => { try { return normalize(conversation?.access); } catch { return written(conversation); } };
const asWritten = (access, conversation) => JSON.stringify(written({ access })) === JSON.stringify(written(conversation));
// Which entries of a stored scope keep the whole of it from being used (of), as written.
function broken(conversation) {
  let why;
  try { normalize(conversation?.access); return []; } catch (e) { why = e.message; }
  const a = asStored(conversation?.access), out = [];
  for (const [kind, check] of [['allow', allowedFolder], ['exclude', folder], ['readOnly', allowedFolder], ['domains', website], ['mcp', mcpServer], ['unsandboxed', unsandboxedCommands.parse]]) {
    for (const v of listed(a[kind])) if (String(v ?? '').trim()) try { check(v); } catch { out.push(typeof v === 'object' ? String(v.program) : String(v)); }
  }
  // Or what is wrong with the whole of it.
  return out.length ? out : [why];
}

// Whether one website of a list takes a name in, itself perhaps a wildcard: *.example.org
// takes in www.example.org and *.www.example.org, never example.org or a wider wildcard.
const covers = (domains, name) => domains.some((d) => name === d || (d.startsWith('*.') && name.replace(/^\*/, '').endsWith(d.slice(1))));

// A role's folders and an admin's additions stored before folders were kept by their ordinary name
// (folder) are read by it.
const byOrdinaryName = (scope) => scope && { ...scope, allow: listed(scope.allow).map(runtimeTools.plain), readOnly: listed(scope.readOnly).map(runtimeTools.plain) };

// What of a scope lies within a role's limit (services/roles.js), whose folders are stored
// as the disk has them. A folder must be one the role lists, judged by where it really is now
// and given back as the role has it. One inside it is refused: another agent of theirs that may
// write there could put a link in its place after this look and before the agent starts.
// added: what an admin granted on top (agentStore.planGrant), a folder by where it really was
// then: it stands while it is still there, and is left out once a link leads elsewhere.
// Excluded folders only take away. Full access and programs outside the sandbox are never
// within a limit. lost takes what was left out.
function capped(access, limit, added, lost = []) {
  limit = byOrdinaryName(limit); added = byOrdinaryName(added);
  const keep = (kind, entries, find) => [...new Set((entries || []).map((entry) => {
    const stands = added?.[kind]?.includes(entry) && (kind === 'domains' || runtimeTools.located(absolute(entry)) === entry);
    const kept = stands ? entry : find(entry);
    if (kept === undefined) lost.push(entry);
    return kept;
  }).filter((kept) => kept !== undefined))];
  const among = (folders) => (entry) => { const at = runtimeTools.located(absolute(entry)); return folders.find((f) => f === at); };
  const allow = keep('allow', access.allow, among(limit.allow));
  const readOnly = keep('readOnly', access.readOnly, among([...limit.allow, ...limit.readOnly]));
  const domains = keep('domains', access.domains, (d) => (covers(limit.domains, d) ? d : undefined));
  const mcp = keep('mcp', access.mcp, (m) => (limit.mcp.includes(m) ? m : undefined));
  if (access.full) lost.push('full');
  if (access.unsandboxed) lost.push('unsandboxed');
  return { allow, exclude: access.exclude, ...(readOnly.length ? { readOnly } : {}), domains, ...(mcp.length ? { mcp } : {}) };
}

// Whether a scope a member sends asks for a folder neither its role (none: no limit it may set
// one within) nor the agent's scope now holds, as it is written: a link elsewhere that leads to
// one of the role's is not one of them. Asked before anything looks at the folder itself, so what
// is on this computer outside the role answers the same whatever it is and wherever it leads.
function beyond(input, limit, held) {
  limit = byOrdinaryName(limit);
  const list = (v) => (Array.isArray(v) ? v : []).filter((e) => String(e ?? '').trim()).map(folder);
  const known = [...held.allow, ...(held.readOnly || [])], folders = limit ? [...limit.allow, ...limit.readOnly] : [];
  return [...list(input?.allow), ...list(input?.readOnly)].some((f) => !known.includes(f) && !folders.includes(absolute(f)));
}

// Whoever may write a folder may put a link in place of one inside it, so a role or a template
// lists none inside (or the same as) one it may write: [inner, outer] of the first such pair.
function nested({ allow, readOnly = [] }) {
  const listed = [...allow, ...readOnly];
  for (const [i, inner] of listed.entries()) {
    const outer = allow.find((f, j) => j !== i && runtimeTools.inside(inner, f));
    if (outer) return [inner, outer];
  }
  return null;
}

const same = (a, b) => JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));

module.exports = { normalize, of, entries, broken, shown, asWritten, byOrdinaryName, same, nested, covers, capped, beyond, allowedFolder, website, mcpServer, protectedRoots, absolute, within, LIMIT };
