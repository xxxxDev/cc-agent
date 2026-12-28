// Whether the disks that hold a command agent's program, its interpreter and their folders keep who
// may change a file. The checks on owners and modes (agentStore.js) mean nothing on a volume that
// ignores ownership, on a share whose other end decides, or on a file system without owners. Only
// the kinds known to keep them pass; anything that cannot be told is a problem of its own (unread).
//
// problem(paths, trees): paths, each file and folder that has to be on such a volume; trees, the
// folders no agent may write, which on Linux may not be mounted a second time elsewhere either: the
// system tells of such mounts there. macOS has no list that tells a share of this computer's own
// folder, mounted again, from another computer's: not found. What is mounted beneath a tree is found
// by the walk through it (commandFolders.js) and asked about as a path; on Linux it is found here too.
// null, or {kind: 'volume' | 'twice' | 'unread', at, detail}.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const KEEP_OWNERS = {
  darwin: ['apfs', 'hfs'],
  linux: ['ext2', 'ext3', 'ext4', 'xfs', 'btrfs', 'zfs', 'f2fs', 'jfs', 'bcachefs', 'overlay', 'tmpfs', 'ramfs', 'squashfs', 'erofs'],
};
const said = (file, args) => execFileSync(file, args, { encoding: 'utf8', env: { LC_ALL: 'C.UTF-8' }, timeout: 20_000, maxBuffer: 1 << 24, stdio: ['ignore', 'pipe', 'pipe'] });
const beneath = (file, dir) => file === dir || file.startsWith(dir === '/' ? '/' : dir + '/');

// What the system's tool for disks says of one, which takes it a third of a second: kept for as long
// as `mount`, which has a line for every change, says the very same.
let told = {};
function toldOf(place, mounts, info) {
  if (told.mounts !== mounts || told.info !== info) told = { mounts, info, by: new Map() };
  if (!told.by.has(place)) told.by.set(place, info(place));
  return told.by.get(place);
}
const diskInfo = (place) => said('/usr/sbin/diskutil', ['info', '-plist', place]);
function onMac(paths, trees, { mounts = () => said('/sbin/mount', []), df = (all) => said('/bin/df', ['-P', '--', ...all]), info = diskInfo }) {
  // What each path itself is on, a line for each in the order asked: the source and the place.
  const lined = df(paths).split('\n').slice(1).filter(Boolean), on = lined.map((l) => /^(.*?) +\d+ +\d+ +-?\d+ +\d+% +(\/.*)$/.exec(l));
  if (on.length !== paths.length || on.includes(null)) return { kind: 'unread', at: paths[on.indexOf(null)] || paths[0], detail: 'df: ' + (lined[on.indexOf(null)] || '') };
  // `mount` says how: "<source> on <place> (<kind>, <flag>, ...)", the whole line, by that source and
  // that place. Anyone may mount a disk image at a place whose name holds " on " or a line break and
  // so make up a line, but not one that takes the place of the system's own: with two, or with a
  // place whose name `df` may write otherwise, the system's tool for disks is asked about it.
  const all = mounts(), lines = all.split('\n'), known = new Map();
  const flagsOf = (source, place) => {
    const start = `${source} on ${place} (`, its = lines.filter((l) => l.startsWith(start) && /^[^()]*\)$/.test(l.slice(start.length)));
    if (its.length === 1 && /^[\p{L}\p{M}\p{N}\p{P}\p{S} ]+$/u.test(place)) return its[0].slice(start.length, -1);
    const words = toldOf(place, all, info), of = (key) => new RegExp(`<key>${key}</key>\\s*<(?:string>([^<]*)<|(true|false)/>)`).exec(words)?.slice(1).find(Boolean);
    return `${of('FilesystemType')}, ${of('GlobalPermissionsEnabled') === 'true' ? 'local' : 'noowners'}`;
  };
  for (const [i, [, source, place]] of on.entries()) {
    const key = source + '\n' + place; if (!known.has(key)) known.set(key, flagsOf(source, place));
    const [kind, ...rest] = known.get(key).split(', ');
    if (!KEEP_OWNERS.darwin.includes(kind) || !rest.includes('local') || rest.includes('noowners')) return { kind: 'volume', at: paths[i], detail: `${place}: ${known.get(key)}` };
  }
  return null;
}

// Which mount a path is on, as the system itself says it of the opened file. O_PATH, which Node has
// no name for, opens what may not be read, and does nothing to it.
const O_PATH = 0o10000000;
function mountOf(file) {
  const fd = fs.openSync(file, O_PATH);
  try { return /^mnt_id:\s*(\d+)/m.exec(fs.readFileSync(`/proc/self/fdinfo/${fd}`, 'utf8'))?.[1]; } finally { fs.closeSync(fd); }
}
// Whether both names are one file now. One that is not there, or that this account may not reach
// (the agents are this account too), is not another way in.
function oneFile(a, b) {
  let x; try { x = fs.statSync(a, { bigint: true }); } catch (e) { if (['ENOENT', 'ENOTDIR', 'EACCES'].includes(e.code)) return false; throw e; }
  const y = fs.statSync(b, { bigint: true });
  return x.dev === y.dev && x.ino === y.ino;
}
function onLinux(paths, trees, { mounts = () => fs.readFileSync('/proc/self/mountinfo', 'utf8'), mountId = mountOf, same = oneFile }) {
  const plain = (s) => s.replace(/\\([0-7]{3})/g, (_, n) => String.fromCharCode(parseInt(n, 8)));
  const all = mounts().split('\n').filter(Boolean).map((l) => {
    const [before, after] = l.split(' - '), [id, , device, root, place, options] = before.split(' ');
    return { id, device, root: plain(root), place: plain(place), kind: after.split(' ')[0], options: options.split(',') };
  });
  const fine = (m) => KEEP_OWNERS.linux.includes(m.kind) && !m.options.includes('idmapped');
  const on = (p) => { const id = mountId(p); return all.find((m) => m.id === id); };
  for (const p of paths) {
    const m = on(p);
    if (!m) return { kind: 'unread', at: p, detail: 'mountinfo' };
    if (!fine(m)) return { kind: 'volume', at: p, detail: m.kind };
  }
  for (const tree of trees) {
    const beneathIt = all.filter((m) => beneath(m.place, tree)), odd = beneathIt.find((m) => !fine(m)), held = on(tree);
    if (odd) return { kind: 'volume', at: odd.place, detail: odd.kind };
    if (!held) return { kind: 'unread', at: tree, detail: 'mountinfo' };
    // Of the tree and of each mount beneath it: where it is in its file system, and each other mount
    // that shows it, a folder above it or one beneath it.
    for (const [t, m] of [[tree, held], ...beneathIt.map((b) => [b.place, b])]) {
      const there = path.join(m.root, path.relative(m.place, t));
      for (const o of all) {
        // Nobody writes through one that is read-only.
        if (o.id === m.id || o.device !== m.device || o.options.includes('ro')) continue;
        const [other, own] = beneath(there, o.root) ? [path.join(o.place, path.relative(o.root, there)), t] : beneath(o.root, there) ? [o.place, path.join(t, path.relative(there, o.root))] : [];
        if (other && !beneath(other, tree) && same(other, own)) return { kind: 'twice', at: own, detail: other };
      }
    }
  }
  return null;
}

function problem(paths, trees, { platform = process.platform, ...io } = {}) {
  try {
    const look = { darwin: onMac, linux: onLinux }[platform];
    return look ? look(paths, trees, io) : { kind: 'unread', at: paths[0], detail: platform };
  } catch (e) { return { kind: 'unread', at: paths[0], detail: (String(e.stderr || '').trim() || String(e.message)).split('\n')[0].slice(0, 200) }; }
}

module.exports = { problem };
