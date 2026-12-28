// The copy of a command agent's program that is started in its place (agentStore.js runCommandAgent).
// The system opens a program by its path, and a script once more by its interpreter, so what a check
// found there is not surely what is started a moment later. So the bytes that are compared with what an
// admin approved are, as they are read, written to a new file, and that file is the one that is started.
// It lies in CC Agent's data, in a folder made for that one run: a tool that looks after the program's
// folder, and rewrites or removes whatever lies there, hidden files too, does not come by it.
// The copy has the program's own name, and its place there is the program's whole path: the folders on
// the way from / are made anew, each with a link for every other entry of the real one. So by its own
// location the program finds what is beside it and, by `..`, what is in its project folder. What is above
// that is there as well, but only while it is little (ABOVE).
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomBytes } = require('node:crypto');
const { openTo } = require('./commandFolders');

// The most a program may hold. It is read, compared and written while the service waits: under half a
// second at this size, and larger than what the usual tools make of a program and all it needs. And the
// most links in the program's folder and its project folder, which take over half a
// second to make and as long to take away; and in the folders above those, which may hold anything, from the
// nearest up.
const MOST = 256 * 1024 * 1024, LINKS = 10_000, ABOVE = 1000;
// A run's folder. Nothing else in the folder that holds them is ever touched.
const NAME = /^[0-9a-f]{24}$/;
const { O_RDONLY, O_WRONLY, O_APPEND, O_CREAT, O_EXCL, O_NOFOLLOW = 0, O_NONBLOCK = 0, O_DIRECTORY = 0 } = fs.constants, O_PATH = 0x200000;
const KINDS = { EACCES: 'locked', EPERM: 'locked', EROFS: 'locked', ENOSPC: 'space', EDQUOT: 'space' };

const look = (p) => fs.lstatSync(p, { bigint: true }), closed = (st) => st.isFile() && Number(st.uid) === process.getuid() && (st.mode & 0o7777n) === 0o500n;
const marks = (st) => [st.dev, st.ino, st.size, st.mtimeNs, st.mode, st.nlink, st.uid].join(' ');
// Which object it is; a folder is the one that was made whatever has come into it since. And how it is now, so
// that a second look tells whether anything of it has changed.
const which = (st) => st.dev + ' ' + st.ino, seen = (p) => { const st = look(p); return marks(st) + ' ' + st.ctimeNs; };
// Opens a folder to its owner alone, unless it is so, when it is still that one: by a descriptor, so that nothing
// put in its place meanwhile is changed. One that may not be read cannot be opened so: Linux has a way by the
// descriptor all the same, and on macOS the system's chmod -h sets the mode of what is there, without following a link.
const opened = (dir, its) => {
  const no = () => { throw new Error('not the folder that was made'); }, how = O_NOFOLLOW | O_DIRECTORY, st = look(dir); if (which(st) !== its) no(); if ((st.mode & 0o7777n) === 0o700n) return;
  let fd, closed = false; try { fd = fs.openSync(dir, O_RDONLY | how); } catch (e) { if (e.code !== 'EACCES') throw e; if (process.platform === 'darwin') { require('node:child_process').execFileSync('/bin/chmod', ['-h', '700', dir], { stdio: 'ignore', env: {} }); return; } fd = fs.openSync(dir, O_PATH | how); closed = true; }
  try { if (which(fs.fstatSync(fd, { bigint: true })) !== its) no(); if (closed) fs.chmodSync('/proc/self/fd/' + fd, 0o700); else fs.fchmodSync(fd, 0o700); } finally { fs.closeSync(fd); }
};
// macOS looks at a compiled program it has not started before, by its path, on its own time: while the program is
// started and shortly after. One that is gone by then can bring down the system's service for that (syspolicyd),
// and for minutes nothing new starts on the whole computer. So such a copy and its folder stay where they are, as
// they are, for this long after the start. The looks took about 1 second at most when measured, and one may wait
// 3 seconds for an answer from the network. It looks at a new script too, but its service was only ever seen to
// stop over a compiled file, so a script's folder does not wait. The time counts from a moment that is surely
// not before the start: this service's own, or the one written down once the system had been asked to start it
// (started). When none is known, it counts from when this service first found the folder, never from an earlier
// time that may have been before the start, such as when the copy was made.
// WAITING: how many folders of compiled programs there may be, those of runs under way and those that wait; no other
// compiled program is started then, so that copies do not pile up.
const STAY_MS = 30_000, WAITING = 8, COMPILED = new Set([0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe, 0xcafebabe, 0xcafebabf, 0xbebafeca, 0xbfbafeca]);
const compiled = (head) => process.platform === 'darwin' && head.length >= 4 && COMPILED.has(head.readUInt32BE(0));
const headOf = (file) => { const fd = fs.openSync(file, O_RDONLY | O_NOFOLLOW | O_NONBLOCK); try { const b = Buffer.alloc(4); return b.subarray(0, fs.readSync(fd, b, 0, 4, 0)); } finally { fs.closeSync(fd); } };
// Whether a run's folder of which nothing is known holds a compiled file; what cannot be read may be one.
const mayHold = (run) => {
  if (process.platform !== 'darwin') return false;
  let n = 0; const any = (dir) => fs.readdirSync(dir, { withFileTypes: true }).some((e) => { if (e.isSymbolicLink()) return false; if (++n > LINKS) throw new Error('too many'); const p = path.join(dir, e.name); return e.isDirectory() ? any(p) : e.isFile() && compiled(headOf(p)); });
  try { return look(run).isDirectory() && any(run); } catch { return true; }
};
const holdsCompiled = (file) => { try { return compiled(headOf(file)); } catch { return false; } };
// Since when, on this process's own clock. A time that lies ahead (the clock was set back) counts as now.
const since = (time) => performance.now() - Math.max(0, Date.now() - time);
// Whether there is something, whatever it is; what cannot be told counts as there.
const there = (p) => { try { return fs.lstatSync(p, { throwIfNoEntry: false }) !== undefined; } catch { return true; } };
// What fails in here is about our own folder, not the program's.
const here = (go) => { try { return go(); } catch (e) { e.here = true; throw e; } };

// What ends a search upwards from the copy at the top of a run's folder, not at CC Agent's own: Node's for a
// package.json, and git's for a repository, which stops with an error that names this file. No repository is
// linked on the way there either: version control would take the links for the files, and commit them.
const ENDS = { 'package.json': '{}\n', '.git': 'This is a copy made for one run. The real folder is in the environment variable CC_AGENT_PROGRAM_DIR.\n' };
const REPOSITORY = /^\.(git|hg|svn|jj)$/i;
// One form of a name: Mac OS Extended stores a letter with an accent in another than it was given.
const one = (p) => p.normalize('NFC');
const holds = (p, text) => look(p).size === BigInt(Buffer.byteLength(text)) && fs.readFileSync(p, 'utf8') === text;
// Whether the copy is as it was written (still); to be taken away it has to hold what was written too (same): read
// again once anything of the file has changed since.
const keeps = (file, { marks: as, ctime, hash }) => { const still = () => { try { return marks(look(file)) === as; } catch { return false; } }; return { still, same: () => still() && (String(look(file).ctimeNs) === ctime || createHash('sha256').update(fs.readFileSync(file)).digest('hex') === hash) }; };

// data: CC Agent's data folder. The runs' folders in it are the record of which there are: one that no
// run of this process has is what a crash left, or could not be taken away when its run was over.
// Of what is in a run's folder only what was made here, and is still that object and unchanged, is taken away, one
// by one, each looked at again right before; no name or kind says that. A folder with anything else in it, or
// that cannot be looked at, is moved to the kept ones, which nothing here touches again, and so is one that a
// process of the run may still write in. What stays open is the instant between that look and the removal, for
// a process that has left the run's group or that a crash of the service left running. What was made is written
// down for each run (made), in a file beside its folder too (note), for the service after this one: a line when the
// copy is ready, one when the start of a compiled one was asked for, and one when the run is over. Without that file,
// or when it does not read cleanly or lacks something (full), nothing in the folder can be told to be ours, whatever
// it looks like: then nothing of it is taken away, and it is moved to the kept ones as it is, the copy with it.
// The file also keeps what is still to be said of a folder that was ended later (told).
function create(data) {
  const real = fs.realpathSync.native(data), root = path.join(real, 'command-runs'), kept = path.join(real, 'command-kept'), live = new Map(), moved = []; let waiting = null;
  const noteOf = (id) => path.join(root, id + '.json'), drop = (id) => { try { fs.unlinkSync(noteOf(id)); } catch (e) { if (e.code !== 'ENOENT') console.error('command agent run list not deleted:', noteOf(id), e.message); } };
  // Nothing else in its place is read, added to or waited for: a pipe, or another name of somebody's file.
  const noteFile = (id, flags, go) => { const fd = fs.openSync(noteOf(id), flags | O_NOFOLLOW | O_NONBLOCK, 0o600); try { const st = fs.fstatSync(fd); if (!st.isFile() || st.nlink !== 1) throw new Error('something else is at ' + noteOf(id)); return go(fd); } finally { fs.closeSync(fd); } };
  const note = (id, what) => { try { noteFile(id, O_WRONLY | O_APPEND | O_CREAT, (fd) => fs.writeFileSync(fd, JSON.stringify(what) + '\n')); } catch (e) { console.error('command agent run not written down:', e.message); } };
  const noted = (id) => { try { return Object.assign({}, ...noteFile(id, O_RDONLY, (fd) => fs.readFileSync(fd, 'utf8')).split('\n').filter(Boolean).map((l) => JSON.parse(l))); } catch { return {}; } };
  const texts = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
  // Whether a list says all that is needed to tell what in the folder is ours.
  const word = (v) => typeof v === 'string' && v !== '';
  const full = (its) => ['file', 'dev', 'marks', 'ctime', 'hash'].every((k) => word(its[k])) && typeof its.compiled === 'boolean' && Array.isArray(its.names) && its.names.every(word) && Array.isArray(its.made) && its.made.every((m) => Array.isArray(m) && m.length === 2 && typeof m[0] === 'string' && word(m[1]));
  // What is known of a run before this process. The number of a disk may be another after a restart of the computer.
  // A copy that is compiled stays its time, also where the list says that it is not.
  const before = (id) => {
    const run = path.join(root, id), its = noted(id), found = performance.now(), file = full(its) ? path.join(run, its.file) : '';
    if (!file.startsWith(run + path.sep)) return { over: true, agent: its.agent, compiled: mayHold(run), born: found };
    const dev = String(look(root).dev), now = (v) => (v.startsWith(its.dev + ' ') ? dev + v.slice(its.dev.length) : v);
    return { file, made: new Map(its.made.map(([p, v]) => [one(run) + p, now(v)])), names: its.names, over: true, whole: its.whole, late: its.late, agent: its.agent, compiled: its.compiled || holdsCompiled(file), born: Number.isFinite(its.started) ? since(its.started) : found, ...keeps(file, { ...its, marks: now(its.marks) }) };
  };
  const isFolder = (dir) => { const st = fs.lstatSync(dir, { throwIfNoEntry: false }); if (st && !st.isDirectory()) throw new Error('not a folder: ' + dir); return !!st; };
  // What is in a run's folder as it was made (ours, in the order it can be taken away) and what else is (odd).
  // From the top there is one entry in each folder that is no link: the next folder on the way to the copy,
  // then the copy. Each with what it is now. file: where the copy is, and made: which object was made where.
  const looked = (run, { file, same, made }) => {
    const ours = [], way = [], odd = [], put = (at) => made.get(one(at)) === marks(look(at)), folder = (at) => { const st = look(at); return st.isDirectory() && made.get(one(at)) === which(st); };
    let dir = run; if (!folder(run)) throw new Error('not the folder that was made');
    for (;;) {
      const rest = []; way.unshift([dir, which(look(dir))]);
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const at = path.join(dir, e.name), as = seen(at);
        if (put(at) && (e.isSymbolicLink() ? one(fs.readlinkSync(at)) === one(at.slice(run.length)) : dir === run && e.isFile() && Object.hasOwn(ENDS, e.name) && holds(at, ENDS[e.name]))) ours.push([at, as]); else rest.push(at);
      }
      const next = rest.find((p) => one(file + path.sep).startsWith(one(p + path.sep))); odd.push(...rest.filter((p) => p !== next)); if (!next) break;
      if (one(next) !== one(file) && folder(next)) { dir = next; continue; }
      const as = seen(next); if (look(next).isFile() && same()) ours.push([next, as]); else odd.push(next); break;
    }
    return { ours, way, odd };
  };
  // Ends the folder of a run that is over: {odd, by the real folders' names; kept: where it is now; stuck: the
  // folder, when it can be neither taken away nor moved}. whole: something of the run may still write in it.
  // lost: what was taken away beside the copy or above it, as it was before anything was taken away here. Nothing is done, and nothing said, while a compiled copy
  // has to stay: stays() is for how long yet (STAY_MS), and later() comes back for it. born: the moment it counts
  // from, on this process's own clock, the same at every look; none yet: all of the time is left.
  // A folder of which it is not known what was made in it (no file) is moved as it is.
  const stays = (its) => (its.compiled ? STAY_MS - (its.born === undefined ? 0 : performance.now() - its.born) : 0);
  const later = (ms) => { waiting ??= setTimeout(() => { waiting = null; tidy(false); }, Math.ceil(ms) + 10); waiting.unref?.(); };
  const ended = (id, its) => {
    const { file, same, made, whole, names = [] } = its, run = path.join(root, id), others = () => { const found = looked(run, its); odd = found.odd.map((p) => p.slice(run.length)); return found; }; let odd = [];
    const wait = stays(its); if (wait > 0) { later(wait); return { odd, lost: [], wait }; }
    const lost = its.lost ??= names.filter((p) => !there(run + p));
    try {
      if (!file) throw new Error('nothing is known of it'); const { ours, way } = others(), still = (p, as, of) => { if (of(p) !== as) throw new Error('not what was made: ' + p); };
      if (!odd.length && !whole) { for (const [d, as] of way) opened(d, as); for (const [p, as] of ours) { still(p, as, seen); fs.unlinkSync(p); } for (const [d, as] of way) { still(d, as, (p) => which(look(p))); fs.rmdirSync(d); } }
    } catch { if (file) try { others(); } catch { /* it cannot be told what */ } }
    if (!there(run)) { live.delete(id); return { odd, lost }; }
    const to = path.join(kept, id);
    try {
      // The copy is the one thing in it that may be large, and there is another of it. But a link put
      // in the place of its folder would lead to one that lies elsewhere. Only in the folder that was made.
      try { const as = !whole && file && made.get(one(run)) === which(look(run)) && seen(file); if (as && same(file) && one(fs.realpathSync.native(path.dirname(file))) === one(path.dirname(file)) && seen(file) === as) fs.unlinkSync(file); } catch { /* it stays */ }
      fs.mkdirSync(kept, { recursive: true, mode: 0o700 }); isFolder(kept); const top = look(run); if (top.isDirectory() && (!made || made.get(one(run)) === which(top))) opened(run, which(top)); fs.renameSync(run, to); live.delete(id);
      console.error('command agent run folder kept, with what the run left in it:', to); return { odd, lost, kept: to };
    } catch { return { odd, lost, stuck: run }; }
  };
  // To be said later, by this process or the next one, to the agent whose run it was ('' when that is not known).
  const tell = (id, { odd, lost, kept: to }, agent = '') => { const told = { odd, lost, kept: to }; moved.push([id, told, agent]); note(id, { told, agent }); };
  // Ends what is left of runs that are over, by what is known of them: the first that stays, if one does.
  const sweep = (all) => (isFolder(root) ? fs.readdirSync(root).filter((n) => NAME.test(n) && (all || !live.has(n) || live.get(n).over)).map((n) => { if (!live.has(n)) live.set(n, before(n)); const its = live.get(n), r = ended(n, its); if (r.kept || (its.late && r.lost.length && !r.stuck && !r.wait)) tell(n, its.said ? { odd: [], lost: [], kept: r.kept } : r, its.agent); else if (!r.stuck && !r.wait) drop(n); return r.stuck; }).find(Boolean) : undefined);
  // What a service before this one had still to say. A folder that is not there any more needs no word.
  const unsaid = () => { if (isFolder(root)) for (const f of fs.readdirSync(root)) { const id = f.slice(0, -5); if (f !== id + '.json' || !NAME.test(id) || there(path.join(root, id))) continue; const was = noted(id), { told } = was, to = path.join(kept, id); if (there(to)) moved.push([id, { odd: texts(told?.odd), lost: texts(told?.lost), kept: to }, was.agent]); else if (told && !told.kept) moved.push([id, { odd: [], lost: texts(told.lost) }, was.agent]); else drop(id); } };

  // A copy of this program (a real path), whose content has to have this hash (SHA-256); folder: its
  // project folder, or its own; agent: the id of the agent whose run it is. {file, still, started, end}; start: whether
  // it is to be started, not only tried;
  // still(): whether the copy is as it was written; started(): the system has just been asked to start it, whatever
  // came of that; end(gone, ran): ends the run's folder, gone: no process of the
  // run is left, ran: it was started; one that has to stay is ended later, and told by moved(): {kept, stuck} (ended),
  // odd: what was made or replaced beside the copy or above it, and lost: what was taken away there, by the real
  // folders' names. Or
  // {problem: {kind, at, detail}}, and then nothing more is left than there was, or is named as stuck:
  //   content  it holds something else     moved  it, or its folder, is not there any more
  //   heavy    more than MOST              many   more than LINKS to be linked
  //   locked, space  our folder takes no such file, or lets none of its files run
  //   given    another account may change our folder, or one above it
  //   waiting  it is a compiled program, and there are WAITING folders of such runs already
  //   stuck    the folder of a run that is over cannot be taken away or moved; no second one is put beside it
  //   unread   anything else, as told
  function make(program, hash, folder = path.dirname(program), start = true, agent = '') {
    let from, to, name;
    // Its time counts from when the start was asked for, or, when nobody said so, from its end, which came after it.
    const began = (its) => { if (its.born !== undefined) return false; its.born = performance.now(); its.started = Date.now(); return true; };
    const made = new Map(), end = (gone = true, ran = true) => { const its = live.get(name); if (!its) return { odd: [], lost: [] }; its.over = true; its.whole = !gone; if (ran) began(its); else its.compiled = false; its.late = stays(its) > 0; if (start && its.names) note(name, { whole: its.whole, compiled: its.compiled, late: its.late, started: its.started }); const r = ended(name, its); its.said = !!r.stuck; return r; };
    const no = (kind, at = program, detail = '') => { const r = name ? end() : {}, { stuck } = r; if (r.kept) tell(name, r, agent); else if (name && !stuck) drop(name); return { problem: stuck ? { kind: 'stuck', at: stuck } : { kind, at, detail } }; };
    try {
      const stuck = here(sweep); if (stuck) return { problem: { kind: 'stuck', at: stuck } };
      from = fs.openSync(program, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
      const was = fs.fstatSync(from); if (!was.isFile()) return no('moved');
      if (was.size > MOST) return no('heavy');
      const id = randomBytes(12).toString('hex'), run = path.join(root, id), way = program.split(path.sep).slice(1), file = path.join(run, program);
      here(() => {
        fs.mkdirSync(root, { recursive: true, mode: 0o700 }); isFolder(root); live.set(id, { file, same: () => false, made, agent, over: false }); name = id; for (let d = run, i = 0; ; d = path.join(d, way[i++])) { fs.mkdirSync(d, { mode: 0o700 }); made.set(one(d), which(look(d))); if (i === way.length - 1) break; }
      });
      // Each folder from / down to the program's own: {dir, at, real}, real the one entry that is no link.
      const levels = way.map((real, i) => ({ dir: path.join('/', ...way.slice(0, i)), at: path.join(run, ...way.slice(0, i)), real })), links = new Map();
      to = here(() => fs.openSync(file, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW, 0o500));
      const own = which(fs.fstatSync(to, { bigint: true })); live.get(id).same = () => { const st = look(file); return which(st) === own && st.nlink === 1n; };
      const open = here(() => openTo([file])); if (open) return no('given', open.startsWith(run) ? root : open);
      const sum = createHash('sha256'), part = Buffer.allocUnsafe(1 << 20); let size = 0, above = 0, head;
      for (let n; (n = fs.readSync(from, part, 0, part.length, null));) {
        if ((size += n) > MOST) return no('heavy');
        // Those under way, and what the look above left of runs that are over; this one is no such run yet.
        if (!head && compiled(head = Buffer.from(part.subarray(0, Math.min(n, 4)))) && start && fs.readdirSync(root).filter((d) => NAME.test(d) && (!live.has(d) || live.get(d).over || live.get(d).compiled)).length >= WAITING) return no('waiting', root);
        sum.update(part.subarray(0, n)); here(() => { for (let i = 0; i < n;) i += fs.writeSync(to, part, i, n - i); });
      }
      if (sum.digest('hex') !== hash) return no('content');
      const place = ({ dir, at, real }, names) => { for (const n of names) if (n !== real && !REPOSITORY.test(n) && !(n === 'HEAD' && REPOSITORY.test(path.basename(dir)))) { const link = path.join(at, n), leads = path.join(dir, n); here(() => { fs.symlinkSync(leads, link); made.set(one(link), marks(look(link))); }); links.set(link, leads); } };
      const outer = folder === '/' ? 0 : folder.split(path.sep).length - 1;
      for (const level of levels.slice(outer)) { const names = fs.readdirSync(level.dir); if (links.size + names.length > LINKS) return no('many', level.dir); place(level, names); }
      // One that may be gone through but not listed ends it too.
      for (const level of levels.slice(0, outer).reverse()) { let names; try { names = fs.readdirSync(level.dir); } catch { break; } if ((above += names.length) > ABOVE) break; place(level, names); }
      for (const [n, text] of Object.entries(ENDS)) if (n !== way[0] && !links.has(path.join(run, n))) here(() => { const fd = fs.openSync(path.join(run, n), 'wx', 0o600); try { fs.writeFileSync(fd, text); made.set(one(path.join(run, n)), marks(fs.fstatSync(fd, { bigint: true }))); } finally { fs.closeSync(fd); } });
      // What is at its place now is that file, whole, with no second name, closed to everybody else, and may be run.
      const st = here(() => look(file)), as = marks(st);
      if (!closed(st) || which(st) !== own || st.nlink !== 1n || st.size !== BigInt(size)) return no('moved');
      here(() => fs.accessSync(file, fs.constants.X_OK));
      const wrote = { marks: as, ctime: String(st.ctimeNs), hash }, { still, same } = keeps(file, wrote), names = [...links.keys(), file].map((p) => p.slice(run.length));
      const its = { file, made, names, same, agent, over: false, compiled: !!head && compiled(head) }; live.set(id, its);
      if (start) note(id, { ...wrote, agent, dev: String(st.dev), file: program, names, made: [...made].map(([p, v]) => [p.slice(one(run).length), v]), compiled: its.compiled });
      return { file, still, started: () => { if (began(its) && its.compiled) note(id, { started: its.started }); }, end: (gone, ran) => { const { wait, ...r } = end(gone, ran); if (!r.stuck && !wait) drop(id); return r; } };
    } catch (e) {
      if (e.here) return KINDS[e.code] ? no(KINDS[e.code], root, e.code) : no('unread', root, e.message);
      return ['ENOENT', 'ENOTDIR', 'ELOOP'].includes(e.code) ? no('moved', program, e.message) : no('unread', program, e.message);
    } finally { for (const fd of [from, to]) if (fd !== undefined) try { fs.closeSync(fd); } catch { /* closed */ } }
  }
  const tidy = (all) => { try { sweep(all); } catch (e) { console.error('command agent run folders not looked at:', e.message); } };
  try { unsaid(); } catch (e) { console.error('command agent notes not read:', e.message); } tidy(false);
  process.on('exit', () => tidy(true));
  // moved(say, of): what is to be said of folders that were ended later, {odd, lost, kept} (ended), for the agents of
  // whose id of() says yes; each once: one that say() fails for is said another time.
  const takes = (say, of) => moved.splice(0).flatMap((m) => { const [id, told, agent] = m; if (of(agent)) try { say(told); drop(id); return [told]; } catch (e) { console.error('command agent notice to be said again later:', e.message); } moved.push(m); return []; });
  return { root, make, moved: (say = () => {}, of = () => true) => takes(say, of) };
}

module.exports = { MOST, LINKS, ABOVE, STAY_MS, WAITING, create };
