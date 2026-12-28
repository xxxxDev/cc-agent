// Who may change a file: the checks a command agent's program is held to (agentStore.js), and the
// walk through everything beneath the folders it loads from. The walk takes as long as the folders
// are large, so it runs in a process of its own (this file, started with `walk`), which is ended when
// its time is up; the service goes on meanwhile (look).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile, execFileSync, spawnSync } = require('node:child_process');
const runtimeTools = require('../channel/runtimeTools.cjs');
const commandVolumes = require('./commandVolumes');

// The most a walk goes through, files and folders of all its folders together, and the longest it
// takes for all it does. A moment more, and the process is ended from outside.
const MOST = 200_000, LIMIT_MS = 10_000, GRACE_MS = 2000;

// This account's or root's, and nobody else's to write. On macOS the admin group may, as in
// Homebrew's own folders: its members can become root anyway.
function ours(st) {
  const uid = process.getuid?.();
  return (uid === undefined || [uid, 0].includes(st.uid)) && !(st.mode & 0o002) && (!(st.mode & 0o020) || (process.platform === 'darwin' && st.gid === 80));
}
const upTo = (p) => { const out = [p]; while (path.dirname(p) !== p) out.push(p = path.dirname(p)); return out; };
// The first of these files and folders, or of the folders above them, that another account may
// change: by its owner or mode (in a folder like /tmp only what is one's own can be replaced), or
// on macOS by an access control list, which the mode says nothing of. On Linux the mode's group
// part shows the most such a list gives.
function openTo(paths) {
  const all = [...new Set(paths.flatMap(upTo))];
  return all.find((p) => { const st = fs.statSync(p); return !ours(st) && !(st.mode & 0o1000 && ours({ uid: st.uid, mode: 0 })); }) || (process.platform === 'darwin' ? listOpens(all) : null);
}
const LIST_WRITES = ['write', 'append', 'add_file', 'add_subdirectory', 'delete', 'delete_child', 'writesecurity', 'chown'];
// Whether an entry of these files' lists lets anyone but these write (at first this account, root and
// the admin group, as in ours); what cannot be read counts as if it did.
const OURS = ['user:root', 'user:' + os.userInfo().username, 'group:admin'];
function listed(paths, known = OURS) {
  let said;
  try { said = execFileSync('/bin/ls', ['-lde', ...paths], { encoding: 'utf8', env: { LC_ALL: 'C' }, timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return true; }
  // An entry only for what is made in the folder later (only_inherit) opens nothing itself.
  return said.split('\n').some((l) => { const m = /^ \d+: (.+) allow (\S+)$/.exec(l), gives = m?.[2].split(',') || []; return m && !known.includes(m[1].replace(/ inherited$/, '')) && !gives.includes('only_inherit') && gives.some((p) => LIST_WRITES.includes(p)); });
}
// The first of them that one does, or null; so many at a time, as a command line holds.
function listOpens(paths, known) {
  for (let i = 0; i < paths.length; i += 500) { const some = paths.slice(i, i + 500); if (listed(some, known)) return some.find((p) => listed([p], known)) || some[0]; }
  return null;
}
// A file with a name nobody knows of does no harm when only root can write it. This account may not
// be able to either, nor the admin group, which it is often in: the agents run as this account, and
// one that is given the folder of the other name writes by it. By owner and mode (rootsAlone), and
// the first of them with a list that lets another write (rootsOpen).
const rootsAlone = (st) => st.uid === 0 && process.getuid() !== 0 && !(st.mode & 0o022);
const rootsOpen = (paths) => (process.platform === 'darwin' ? listOpens(paths, ['user:root']) : null);
// The folders that decide where a path ends: the file's own, each one a link on the way sits in,
// and each one left again by `..`; and the names the file itself goes by on the way. As far as it
// goes: one that ends nowhere is for the caller to find.
function wayTo(file) {
  const folders = new Set(), names = [path.basename(file)], rest = file.split('/').filter(Boolean); let at = '/', links = 0;
  while (rest.length) {
    const part = rest.shift(), next = path.join(at, part); let link;
    try { link = fs.lstatSync(next).isSymbolicLink(); } catch { break; }
    if (part === '..') folders.add(at);
    if (!link) { if (rest.length) at = next; continue; }
    if (++links > 40) break;
    const to = fs.readlinkSync(next); folders.add(at);
    if (!rest.length) names.push(path.basename(to));
    if (path.isAbsolute(to)) at = '/';
    rest.unshift(...to.split('/').filter(Boolean));
  }
  folders.add(at);
  return { names, folders: new Set([...folders].map((d) => runtimeTools.realpath(d))) };
}

const absent = (e) => ['ENOENT', 'ENOTDIR'].includes(e.code);
// What lies beneath these folders. places: where agents may write. The first thing that does not do:
//   {open, more}      another account may change it, and so many more
//   {twin, names, more}  a file that has other names (hard links) than those found in these folders:
//                     whoever may write in one of the others' folders changes this one, and the system
//                     does not say where they are. Not one that only root can write
//   {link, to, by}    a link that leads out to where an agent (by) or another account may write, or goes
//                     there by way of such a place
//   {odd}             a disk mounted in it, or one a link leads to, that is not supported (commandVolumes.js)
//   {slow} {big}      it takes longer than limit, or is more than most
// or {fine}. What a link leads to is looked at, not walked. Throws when something cannot be read; what
// a program at work there takes away meanwhile is not there any more, and is left out.
function walk({ dirs, places, limit = LIMIT_MS, most = MOST }) {
  const end = Date.now() + limit, left = () => { const ms = end - Date.now(); if (ms <= 0) throw Object.assign(new Error('slow'), { slow: true }); return ms; };
  const under = (a, b) => a === b || b === '/' || a.startsWith(b + path.sep), folded = runtimeTools.canonical;
  const tops = dirs.filter((d, i) => !dirs.some((o, j) => (o !== d || j < i) && under(d, o)));
  const seen = new Set(), links = [], mounted = [], open = [], twins = new Map();
  for (const top of tops) {
    for (const go = [[top, fs.lstatSync(top).dev]]; go.length;) {
      const [dir, dev] = go.pop(); let names;
      try { names = dir === top ? ['', ...fs.readdirSync(dir)] : fs.readdirSync(dir); } catch (e) { if (absent(e)) continue; throw e; }
      for (const name of names) {
        const p = path.join(dir, name); let st;
        try { st = fs.lstatSync(p); } catch (e) { if (absent(e)) continue; throw e; }
        if (seen.size + links.length >= most) return { big: top };
        if (!(seen.size % 500)) left();
        if (st.isSymbolicLink()) { links.push(p); if (!ours({ uid: st.uid, mode: 0 })) open.push(p); continue; }
        seen.add(p);
        if (!ours(st)) open.push(p);
        if (st.isDirectory()) { if (name) go.push([p, st.dev]); if (st.dev !== dev) mounted.push(p); } else if (st.isFile() && st.nlink > 1) {
          const id = st.dev + ' ' + st.ino, had = twins.get(id); if (had) had.found++; else twins.set(id, { p, names: st.nlink, found: 1, root: rootsAlone(st) });
        }
      }
    }
  }
  if (process.platform === 'darwin' && !open.length) {
    const r = spawnSync('/usr/bin/find', [...tops, '-acl', '-print0'], { encoding: 'utf8', env: { LC_ALL: 'C' }, timeout: left(), killSignal: 'SIGKILL', maxBuffer: 1 << 28 });
    if (r.error?.code === 'ETIMEDOUT') left();
    const wrong = String(r.stderr || '').split('\n').filter((l) => l && !l.endsWith(': No such file or directory'));
    if (r.error || r.signal || wrong.length) throw new Error(wrong[0] || r.error?.message || 'find');
    const withList = r.stdout.split('\0').filter((p) => p && fs.lstatSync(p, { throwIfNoEntry: false }));
    for (let i = 0; i < withList.length && !open.length; i += 500) { left(); const p = listOpens(withList.slice(i, i + 500)); if (p) open.push(p); }
  }
  if (open.length) return { open: open[0], more: open.length - 1 };
  left();
  const others = [...twins.values()].filter((t) => t.found < t.names), opened = rootsOpen(others.filter((t) => t.root).map((t) => t.p)), elsewhere = others.filter((t) => !t.root || t.p === opened);
  if (elsewhere.length) return { twin: elsewhere[0].p, names: elsewhere[0].names, more: elsewhere.length - 1 };

  const own = tops.map(folded), theirs = places.map(folded), within = (p) => own.some((d) => under(p, d)), out = [];
  for (const l of links) {
    left();
    // Most stay inside, without another link on the way: what the walk itself came by.
    let said; try { said = fs.readlinkSync(l); } catch (e) { if (absent(e)) continue; throw e; }
    const plain = said.replace(/^(\.\.?\/)+/, '');
    if (!plain.split('/').includes('..') && seen.has(path.resolve(path.dirname(l), said))) continue;
    // The folders where a link on the way could be turned elsewhere, and where it ends.
    const to = runtimeTools.located(l), at = folded(l), way = [...wayTo(l).folders].filter((d) => !within(folded(d))), inside = within(at);
    if (inside && !way.length) continue;
    const by = way.find((d) => theirs.some((p) => under(folded(d), p)));
    if (by || (!inside && theirs.some((p) => under(at, p) || under(p, at)))) return { link: l, to, by: by || to };
    // For one that leads nowhere yet, the folder where somebody could put something.
    let there = to, st;
    for (;;) try { st = fs.statSync(there); break; } catch (e) { if (!absent(e) || there === '/') throw e; there = path.dirname(there); }
    if (!ours(st)) return { link: l, to };
    const more = there === to && st.isFile() && st.nlink > 1;
    if (more && !rootsAlone(st)) return { twin: `${l} -> ${to}`, names: st.nlink, more: 0 };
    out.push({ l, to, on: [there, ...way], more });
  }
  if (out.length) {
    const bad = openTo(out.flatMap((o) => o.on));
    if (bad) { const o = out.find((x) => x.on.some((p) => under(p, bad))); return { link: o.l, to: o.to }; }
    const opened = rootsOpen(out.filter((o) => o.more).map((o) => o.to)); if (opened) return { twin: `${out.find((o) => o.to === opened).l} -> ${opened}`, more: 0 };
  }
  const disks = [...new Set([...out.flatMap((o) => o.on), ...mounted].flatMap(upTo))];
  for (let i = 0; i < disks.length; i += 1000) { left(); const odd = commandVolumes.problem(disks.slice(i, i + 1000), []); if (odd) return { odd }; }
  left();
  return { fine: true };
}

function heard(e, out, err, dirs) {
  if (e?.code === 'ENOENT') return { gone: process.execPath };
  if (e?.killed || e?.code === 'ETIMEDOUT') return { slow: dirs[0] };
  // Its word counts only when it ended well.
  try { if (e) throw e; return Object(JSON.parse(out)); } catch { return { unread: String(err || '').trim().split('\n')[0] || e?.code || e?.message || 'walk' }; }
}
// The walk in a process of its own. Never throws: {unread: why} when it could not be done, {gone} when
// there is no such Node any more to do it with. signal: ends it, when the run it is for is stopped.
function look(ask, signal) {
  const options = { encoding: 'utf8', env: { PATH: '/usr/bin:/bin', HOME: os.homedir() }, timeout: (ask.limit || LIMIT_MS) + GRACE_MS, killSignal: 'SIGKILL', maxBuffer: 1 << 28, signal };
  return new Promise((done) => {
    const child = execFile(process.execPath, [__filename, 'walk'], options, (e, out, err) => done(heard(e, out, err, ask.dirs)));
    child.stdin.on('error', () => {}); child.stdin.end(JSON.stringify(ask));
  });
}

if (require.main === module && process.argv[2] === 'walk') {
  const ask = JSON.parse(fs.readFileSync(0, 'utf8')); let said;
  try { said = walk(ask); } catch (e) { said = e.slow ? { slow: ask.dirs[0] } : { unread: e.message }; }
  process.stdout.write(JSON.stringify(said));
}

module.exports = { MOST, LIMIT_MS, ours, upTo, openTo, wayTo, rootsAlone, rootsOpen, walk, look };
