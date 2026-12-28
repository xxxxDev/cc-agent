// Custom roles: a name, and what an account with it may do. Wherever role is read an account
// is still 'admin' or 'user': one given a custom role keeps role 'user' and carries the role's
// id (roleId), so nothing here can make an account an admin. admin and user are fixed and
// never stored here; user's permissions are USER below, a new role starts with the same, and
// an id that names no role counts as user.
//
// Kept beside the users database (DB_DIR), one small private JSON file, and read from it at
// each check (parsed again only when it changed), never from a session or a request. No file
// is no roles. One that cannot be read is an error (503) for every account with a custom role,
// not "no roles": a role that takes agents away would otherwise give them back. It is left as
// it is, never written over, and read again once it is put right.
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes, createHash } = require('node:crypto');
const { ensurePrivateDirectory, hardenExistingPrivateFile, writeDurablePrivateFile } = require('./privateFiles');
const agentAccess = require('../agentAccess');
const runtimeTools = require('../../channel/runtimeTools.cjs');
const claudeModels = require('../claudeModels');

const MAX_NAME = 30;
const MAX_ROLES = 50;
const MAX_MODELS = 20;
const FIXED = Object.freeze(['admin', 'user']);
const ID = /^r-[0-9a-f]{12}$/;
const MODEL = /^claude-[a-z0-9][a-z0-9.-]{0,80}$/;
const SCOPE = Object.freeze(['allow', 'readOnly', 'domains', 'mcp']);
const FLAGS = Object.freeze(['agents', 'create', 'schedules', 'claudeUsage', 'usageStats']);
// agents: may use agents at all. create: makes agents of their own. models: null for the ones a
// member is offered, or the ids to choose from. scope: the most an agent they made may be given,
// nothing for its workspace alone. schedules: what their agents set up inside its own scope
// starts without an admin's approval. claudeUsage: sees how much of the Claude plan is used.
// usageStats: sees how much each other member uses CC Agent, as totals (usageStats.js).
const USER = Object.freeze({
  agents: true,
  create: false,
  models: null,
  scope: Object.freeze({ allow: Object.freeze([]), readOnly: Object.freeze([]), domains: Object.freeze([]), mcp: Object.freeze([]) }),
  schedules: false,
  claudeUsage: false,
  usageStats: false,
});

// Markup, control and invisible characters: a name is shown in lists and dialogs,
// and one that hides or reorders letters could pass for another.
const NOT_SHOWN = /[<>"&'`\\]|[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Zl}\p{Zp}]/u;
// Letters in other scripts that look like the Latin ones in "admin" and "user".
const LOOKS_LATIN = { 'а': 'a', 'ɑ': 'a', 'α': 'a', 'ԁ': 'd', 'ꓒ': 'd', 'м': 'm', 'ո': 'n', 'η': 'n', 'і': 'i', 'ı': 'i', 'ι': 'i', 'ӏ': 'i', 'ս': 'u', 'υ': 'u', 'ѕ': 's', 'е': 'e', 'ε': 'e', 'г': 'r', 'о': 'o', 'ο': 'o', 'р': 'p', 'с': 'c', 'х': 'x', 'у': 'y' };
// What the two fixed roles are called, in either language (and simplified Chinese), folded.
const FIXED_LOOKALIKES = new Set(['admin', 'admins', 'administrator', 'administrators', 'user', 'users', 'member', 'members',
  '管理員', '管理者', '系統管理員', '使用者', '一般使用者', '用戶', '成員', '會員',
  '管理员', '系统管理员', '用户', '成员', '会员']);

// NFKC, lower case, the look-alike letters above, and nothing but letters and
// digits: "Ａｄｍｉｎ", "ad min", "ADMIN." and "аdmin" (Cyrillic а) all fold to admin.
function fold(value) {
  return String(value || '').normalize('NFKC').toLowerCase()
    .replace(/./gsu, (c) => LOOKS_LATIN[c] || c)
    .replace(/[^\p{L}\p{N}]/gu, '');
}

const refusal = (status, message, code, reason) => Object.assign(new Error(message), { status, code, ...(reason ? { reason } : {}) });
// Why a name cannot be used, a reason the page says in its own words and the same in
// English, or null. others: the names already there (not the one renamed).
const PROBLEMS = {
  empty: 'Enter a role name',
  long: `A role name is at most ${MAX_NAME} characters`,
  characters: 'A role name cannot contain markup, control or invisible characters',
  letters: 'A role name needs a letter or a digit',
  fixed: 'This name looks like admin or user, which are fixed',
  taken: 'There is already a role with this name',
};
function nameProblem(value, others = []) {
  if (typeof value !== 'string' || !value.trim()) return 'empty';
  const name = value.trim();
  if ([...name].length > MAX_NAME) return 'long';
  if (NOT_SHOWN.test(name)) return 'characters';
  const folded = fold(name);
  if (!folded) return 'letters';
  if (FIXED_LOOKALIKES.has(folded)) return 'fixed';
  if (others.some((other) => fold(other) === folded)) return 'taken';
  return null;
}
function goodName(value, others) {
  const reason = nameProblem(value, others);
  if (reason) throw refusal(400, PROBLEMS[reason], 'ROLE_NAME_INVALID', reason);
  return value.trim();
}

const plain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const texts = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string');
const onlyKeys = (v, keys) => Object.keys(v).every((k) => keys.includes(k));
// Whether a whole set of permissions has the one shape that is stored. The folders' own
// checks, which look at the disk, are made when it is saved and when an agent uses it.
const wellFormed = (p) => plain(p) && onlyKeys(p, Object.keys(USER)) && FLAGS.every((k) => typeof p[k] === 'boolean')
  && (p.models === null || (texts(p.models) && p.models.length > 0 && p.models.length <= MAX_MODELS && p.models.every((m) => MODEL.test(m))))
  && plain(p.scope) && onlyKeys(p.scope, SCOPE) && SCOPE.every((k) => texts(p.scope[k]) && p.scope[k].length <= agentAccess.LIMIT);

// A role saved before usageStats was there does not have it.
const complete = (p) => (plain(p) && !Object.hasOwn(p, 'usageStats') ? { ...p, usageStats: false } : p);

// What an admin sends, over what the role has now. A field that is not one of these is
// refused, not ignored: full access, programs outside the sandbox and account management
// are never a role's to give.
function permissionsFrom(input, now = USER) {
  const bad = (message) => refusal(400, message, 'ROLE_PERMISSIONS_INVALID');
  if (!plain(input) || !onlyKeys(input, Object.keys(USER))) throw bad('Unknown role permission');
  const next = { ...now, ...input };
  if (input.scope !== undefined) {
    if (!plain(input.scope) || !onlyKeys(input.scope, SCOPE)) throw bad('Unknown field in a role scope');
    const scope = agentAccess.normalize({ ...now.scope, ...input.scope });
    // Folders are kept as the disk has them now, so one replaced by a link later does not
    // move the limit with it.
    const had = [...now.scope.allow, ...now.scope.readOnly];
    const fixed = (f) => (had.includes(f) ? f : agentAccess.allowedFolder(runtimeTools.located(agentAccess.absolute(f))));
    next.scope = { allow: [...new Set(scope.allow.map(fixed))], readOnly: [...new Set((scope.readOnly || []).map(fixed))], domains: scope.domains, mcp: scope.mcp || [] };
    const [inner, outer] = agentAccess.nested(next.scope) || [];
    if (inner) throw refusal(400, `One folder of the role is inside another it may write: ${inner} in ${outer}`, 'ROLE_FOLDERS_NESTED');
  }
  if (input.models !== undefined && input.models !== null) {
    if (!texts(input.models) || !input.models.length) throw bad('Choose at least one model');
    next.models = [...new Set(input.models)];
    // One the role has already stays, as an agent's own does, after the menu has moved on.
    const known = [...claudeModels.accepted(true), ...(now.models || [])];
    if (!next.models.every((m) => known.includes(m))) throw bad('Unknown model');
  }
  if (!wellFormed(next)) throw bad('Invalid role permissions');
  return next;
}

const versionOf = (ids) => createHash('sha256').update(JSON.stringify(ids)).digest('hex').slice(0, 16);

function create(dir) {
  const file = path.join(dir, 'roles.json');
  let kept = null, told = '';
  const unreadable = (why) => {
    if (told !== why) { told = why; console.error(`roles: ${file} cannot be used (${why}); accounts with a custom role are refused until it is put right`); }
    return refusal(503, 'The roles cannot be read right now; an admin needs to check the roles file', 'ROLES_UNREADABLE');
  };
  function load() {
    let st = null;
    try { st = fs.lstatSync(file); } catch (e) { if (e.code !== 'ENOENT') throw unreadable(e.code || e.message); }
    const key = st ? [st.ino, st.size, st.mtimeMs].join(':') : 'none';
    if (kept?.key === key) return kept.roles;
    if (!st) {
      if (kept?.roles.length) throw unreadable('it is gone');
      kept = { key, roles: [] };
      return kept.roles;
    }
    let stored;
    try { hardenExistingPrivateFile(file); stored = JSON.parse(fs.readFileSync(file, 'utf8')).roles; if (Array.isArray(stored)) stored = stored.map((r) => (plain(r) ? { ...r, permissions: complete(r.permissions) } : r)); } catch (e) { throw unreadable(e.code || 'not JSON'); }
    // One entry that could not have been written here makes the file unusable: left out, its
    // accounts would count as plain users.
    const good = Array.isArray(stored) && stored.length <= MAX_ROLES && stored.every((r, i) => plain(r) && ID.test(r.id) && wellFormed(r.permissions)
      && !nameProblem(r.name, stored.slice(0, i).map((x) => x.name)) && !stored.slice(0, i).some((x) => x.id === r.id));
    if (!good) throw unreadable('an entry is not valid');
    kept = { key, roles: stored.map((r) => ({ id: r.id, name: r.name.trim(), permissions: { ...r.permissions, scope: agentAccess.byOrdinaryName(r.permissions.scope) } })) };
    told = '';
    return kept.roles;
  }
  function save(next) {
    ensurePrivateDirectory(dir);
    writeDurablePrivateFile(file, Buffer.from(JSON.stringify({ roles: next }, null, 1)), `${file}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`);
  }
  const copy = (r) => structuredClone(r);
  const list = () => load().map(copy);
  const get = (id) => load().find((r) => r.id === id) || null;
  function known(id) {
    if (FIXED.includes(id)) throw refusal(400, 'admin and user cannot be changed or deleted', 'ROLE_FIXED');
    const role = get(id);
    if (!role) throw refusal(404, 'No such role', 'ROLE_NOT_FOUND');
    return role;
  }
  function add(name, permissions = {}) {
    const now = load();
    if (now.length >= MAX_ROLES) throw refusal(400, `At most ${MAX_ROLES} roles`, 'TOO_MANY_ROLES');
    const role = { id: '', name: goodName(name, now.map((r) => r.name)), permissions: permissionsFrom(permissions) };
    do { role.id = `r-${randomBytes(6).toString('hex')}`; } while (now.some((r) => r.id === role.id));
    save([...now, role]);
    return copy(role);
  }
  // Its name, its permissions, or both; what is left out stays as it is.
  function update(id, { name, permissions } = {}) {
    const role = known(id), now = load();
    const next = {
      id,
      name: name === undefined ? role.name : goodName(name, now.filter((r) => r.id !== id).map((r) => r.name)),
      permissions: permissions === undefined ? role.permissions : permissionsFrom(permissions, role.permissions),
    };
    save(now.map((r) => (r.id === id ? next : r)));
    return copy(next);
  }
  // inUse: how many accounts have it, read by the caller in the same turn.
  function remove(id, inUse) {
    known(id);
    if (inUse > 0) throw refusal(409, `${inUse} account(s) still have this role; give them another role first`, 'ROLE_IN_USE');
    save(load().filter((r) => r.id !== id));
  }
  // The order the admins dragged them into: the same ids, all of them, each once. version is
  // orderVersion() as the page loaded it; a list changed since is refused, never merged.
  const orderVersion = () => versionOf(load().map((r) => r.id));
  function reorder(ids, version) {
    const now = load();
    const same = Array.isArray(ids) && ids.length === now.length && new Set(ids).size === ids.length && ids.every((id) => now.some((r) => r.id === id));
    if (!same || version !== orderVersion()) throw refusal(409, 'The role list has changed; reload it and try again', 'ROLE_ORDER_STALE');
    save(ids.map((id) => now.find((r) => r.id === id)));
    return list();
  }
  return { list, get, add, update, remove, reorder, orderVersion, file };
}

let shared = null;
function defaultRoles() {
  if (!shared) shared = create(process.env.DB_DIR || path.join(__dirname, '..', 'db'));
  return shared;
}

// The custom role a stored account has, or null: an admin has none, and an id that names no
// role is none. Throws (503) when the roles cannot be read.
const roleOf = (user) => (user?.role === 'user' && typeof user.roleId === 'string' && ID.test(user.roleId) ? defaultRoles().get(user.roleId) : null);
// What an account may do, by its id, read from the users database now; null for an admin,
// whom no role limits. An account that is not there has what a user has: whether it may do
// anything at all is the sign-in's and the account's own check.
function forAccount(id) {
  let user;
  try { user = require('../stores').usersDB.getAllData().find((u) => u._id === id); } catch (e) { console.error('roles: users not read:', e.message); throw refusal(503, 'Accounts cannot be read right now; try again shortly', 'ROLES_UNREADABLE'); }
  return user?.role === 'admin' ? null : roleOf(user)?.permissions || USER;
}

// The same for what runs by itself (schedules, resumes, pushes, the live list), where one account
// must not hold up another: 'on', 'off', or 'unknown' while the role cannot be read. Unknown is
// not off: nothing is started or sent meanwhile, and nothing is given up either.
const agentsOf = (id) => { try { return forAccount(id)?.agents === false ? 'off' : 'on'; } catch { return 'unknown'; } };

module.exports = { agentsOf, create, defaultRoles, roleOf, forAccount, nameProblem, fold, USER, FIXED, MAX_NAME, MAX_ROLES };
