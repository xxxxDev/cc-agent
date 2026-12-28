// The files a template gives to the agents made from it (agentStore saveTemplate, provision).
// They are copied when an admin saves the template, into a folder of CC Agent's own
// (template-files/<template id>.<random>, in its data, which no scoped agent can reach), and
// each agent gets its copy from there: what changes at the source later, or what an agent
// does with its own copy, reaches no other agent. The template names the folder, so a save
// that stops half way leaves the one before in use.
const { execFileSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const agentAccess = require('./agentAccess');
const runtimeTools = require('../channel/runtimeTools.cjs');

const MAX_FILES = 10, MAX_BYTES = 1024 * 1024;
// The file a reason is about comes on a line of its own, for the page to translate the reason.
const fail = (message) => Object.assign(new Error(message), { status: 400 });
// A scoped agent's temporary folder (channel/runner.mjs), wherever it lies.
const AGENT_TEMP = /^cca-(\d+|[0-9a-f]{8}-g\d+)$/;

function create({ stateRoot }) {
  const root = path.join(stateRoot, 'template-files');
  // One source: a plain file of this computer, outside CC Agent's own data and the owner's
  // credentials, and outside every folder an agent may write (writable). Read by where it
  // really is, in a process of its own that follows no link put in the way meanwhile, and only
  // under its one name: a second one may be a file of another folder.
  function read(file, writable) {
    if (typeof file !== 'string' || !path.isAbsolute(agentAccess.absolute(file))) throw fail(`請寫完整路徑：\n${file}`);
    let real;
    try { real = fs.realpathSync(agentAccess.absolute(file)); } catch { throw fail(`找不到這個檔案：\n${file}`); }
    if (agentAccess.protectedRoots().some((dir) => runtimeTools.inside(real, dir))) throw fail(`不能是 CC Agent 自己的程式、資料或憑證資料夾裡的檔案：\n${file}`);
    if (writable.some((dir) => runtimeTools.inside(real, dir)) || real.split(path.sep).some((part) => AGENT_TEMP.test(part))) throw fail(`這個檔案在某個 Agent 可以寫入的資料夾裡，Agent 改得到它：\n${file}`);
    try {
      return execFileSync(process.execPath, [path.join(__dirname, 'readConfined.js'), path.dirname(real), path.basename(real), '1', String(MAX_BYTES)], { maxBuffer: MAX_BYTES + 1, timeout: 10_000, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch (e) { throw fail(e.status === 4 ? `檔案不能是空的，也不能超過 1 MB：\n${file}` : `只能是讀得到的一般檔案，而且不能有第二個檔名（硬連結）：\n${file}`); }
  }
  // Every one of them, or none: a bad file refuses the save. {files, dir} as the template keeps them.
  function take(id, list, writable) {
    if (!Array.isArray(list) || list.length > MAX_FILES || list.some((f) => typeof f !== 'string')) throw fail('參考檔案最多 10 個');
    const files = [...new Set(list.map((f) => f.trim()).filter(Boolean))], names = files.map((f) => path.basename(f));
    if (!files.length) return { files: [], dir: null };
    // As the runner takes a reference folder: plain names, none hidden, none twice (also in another case).
    for (const [i, name] of names.entries()) if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/.test(name)) throw fail(`檔名只能用英文、數字和 . _ -：\n${files[i]}`);
    if (new Set(names.map((n) => n.toLowerCase())).size !== names.length) throw fail('參考檔案不能有同名的');
    const data = files.map((f) => read(f, writable));
    const dir = `${id}.${randomBytes(6).toString('hex')}`;
    fs.mkdirSync(path.join(root, dir), { recursive: true, mode: 0o700 });
    try { names.forEach((name, i) => fs.writeFileSync(path.join(root, dir, name), data[i], { mode: 0o600, flag: 'wx' })); } catch (e) { drop(dir); throw e; }
    return { files, dir };
  }
  const drop = (dir) => fs.rmSync(path.join(root, dir), { recursive: true, force: true });
  // The folders of a template that it does not name: from before this save, or of a deleted one.
  function clear(id, keep = null) {
    let names = [];
    try { names = fs.readdirSync(root); } catch { /* none yet */ }
    for (const name of names) if (name.startsWith(`${id}.`) && name !== keep) drop(name);
  }
  // An agent's own copy.
  function give(dir, to) {
    if (!dir) return;
    fs.mkdirSync(to, { recursive: true, mode: 0o700 });
    for (const name of fs.readdirSync(path.join(root, dir))) fs.copyFileSync(path.join(root, dir, name), path.join(to, name), fs.constants.COPYFILE_EXCL);
  }
  return { take, clear, drop, give };
}

module.exports = { create };
