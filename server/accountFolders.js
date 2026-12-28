// Each account's own folder for the projects its agents work in: <root>/<username>, where the
// root is the full path in CC_AGENT_WORK_ROOT (a leading ~ is the home folder). Off while that
// is not set. A folder is made with its account and, for every account, when the service starts.
// It is never removed: a deleted account's work stays for an admin to look at. Only this
// computer's user may open it (0700).
//
// It grants nothing. An agent reaches a folder only when an admin lists it in the agent's
// folders (agentAccess.allowedFolder). A name that is not a plain folder name, or a link or a
// file already in its place, is left alone and logged.
//
// Whose each folder is, by the account's id, is kept beside the users database (DB_DIR), which
// no agent can reach; nothing in the folder itself is read, since an agent may write there. A
// folder that is there and not recorded as the account's is left alone, so an account made later
// under a freed name never takes over someone else's work, nor one an admin made by hand.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { ensurePrivateDirectory, hardenExistingPrivateFile, writeDurablePrivateFile } = require('./services/privateFiles');

const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
// A place for what the accounts share.
const RESERVED = new Set(['shared']);

function root() {
  const set = (process.env.CC_AGENT_WORK_ROOT || '').trim();
  if (!set) return null;
  const full = set.replace(/^~(?=$|[\\/])/, () => os.homedir());
  if (path.isAbsolute(full)) return path.resolve(full);
  console.error('account folders: CC_AGENT_WORK_ROOT is not a full path; none are made');
  return null;
}

// {folder: account id}. No file is none yet; one that is not a plain file of this shape throws.
const recordFile = () => path.join(process.env.DB_DIR || path.join(__dirname, 'db'), 'account-folders.json');
function recorded() {
  const file = recordFile();
  if (!hardenExistingPrivateFile(file)) return {};
  const { folders } = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!folders || typeof folders !== 'object' || Array.isArray(folders) || !Object.values(folders).every((id) => typeof id === 'string')) throw new Error('not a list of folders');
  return folders;
}
function record(folders) {
  const file = recordFile();
  ensurePrivateDirectory(path.dirname(file));
  writeDurablePrivateFile(file, Buffer.from(JSON.stringify({ folders }, null, 1)), `${file}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`);
}

// The account's folder, made if missing; null when there is none to give.
function ensure(username, id) {
  const top = root();
  if (!top) return null;
  const left = why => { console.error(`account folder for ${JSON.stringify(username)}: ${why}`); return null; };
  if (typeof id !== 'string' || !id) return left('no account id');
  const name = typeof username === 'string' ? username.trim() : '';
  if (!NAME.test(name) || name.endsWith('.') || name.includes('..') || RESERVED.has(name.toLowerCase())) return left('not made, the name is not a plain folder name');
  let known;
  try { known = recorded(); } catch (e) { return left(`left as it is, ${recordFile()} cannot be used (${e.code || e.message})`); }
  fs.mkdirSync(top, { recursive: true, mode: 0o700 });
  if (!plain(top)) return left(`not made, ${top} is not a plain folder`);
  const dir = path.join(top, name);
  try { fs.mkdirSync(dir, { mode: 0o700 }); } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    if (!plain(dir)) return left(`${dir} is a link or a file; left alone`);
    return Object.hasOwn(known, dir) && known[dir] === id ? dir : left(`${dir} is there and not recorded as this account's; left alone`);
  }
  // Not recorded, it would be nobody's: taken away again, empty as it is.
  try { record({ ...known, [dir]: id }); } catch (e) { try { fs.rmdirSync(dir); } catch { /* left */ } throw e; }
  return dir;
}
function plain(p) { const st = fs.lstatSync(p); return st.isDirectory() && !st.isSymbolicLink(); }

// Every account's, at start ({username, id} each). One that fails is logged; the rest go on.
function ensureAll(accounts) {
  const made = [];
  for (const a of accounts) { try { const d = ensure(a.username, a.id); if (d) made.push(d); } catch (e) { console.error(`account folder for ${JSON.stringify(a.username)}: ${e.message}`); } }
  return made;
}

module.exports = { ensure, ensureAll, root };
