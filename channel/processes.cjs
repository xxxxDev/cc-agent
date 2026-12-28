// Which processes on this computer are the Claude Code one launch of an agent started, and no others:
// used by the server (server/agentStore.js) and the channel server (channel/server.mjs) before either
// stops or ends one. A process number is given out again once its process is gone, so a number alone
// names nobody. The runner writes down, in the launch's control folder, the number (claude.pid) and, with
// the launch's id, when that process began (claude.json). Told only when all of it agrees: the number, the
// time it began, and that its command line gives it this very launch's MCP file, in that very control folder,
// which is the agent's id and the generation's number (control-g1 is not control-g10). The next launch of a
// generation has the same folder and can get the same number within the same second: its command line names
// another launch, and so it is another. Anything else, or not knowing, is not told, and nothing is done to it.
// What the runner starts can be a launcher that runs the real program as a process of its own. That one
// is told by this launch's channel server, whose parent it is (claim), and written down the same way.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

// s: a line may hold any character but a line break, U+2028 too, which would end a "." without it, and one
// line that cannot be read would leave every process unknown.
const LINE = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(\S+\s+\S+\s+\d+\s+[\d:]+\s+\d{4})\s(.*)$/s;
// The time in UTC and as the C locale writes it, so whoever asks reads the same; the characters in UTF-8,
// or a folder named in other scripts would be printed in an escaped form that is not its name.
const { LC_ALL, ...inherited } = process.env;
const PS_ENV = () => ({ ...inherited, PATH: process.env.PATH, LC_TIME: 'C', LC_CTYPE: process.platform === 'darwin' ? 'UTF-8' : 'C.UTF-8', TZ: 'UTC0' });
// Every process, or the one with that number: {pid, ppid, start (ms, to the second), command}; null when
// ps gave no answer that can be read. One that has ended and only waits for its parent (Z) is not there
// any more.
let late = 0, lateAt = -Infinity;
// How often ps ran out of its time limit so far. silent: whether it did since that many (one pass over several
// sessions), or, not given, in the last three seconds, a clock set back meanwhile counting as longer: what only
// follows up on an ending does not wait for it again. A ps that fails at once costs no time and does not count.
const timeouts = () => late;
function silent(since) {
  const ago = Date.now() - lateAt;
  return since === undefined ? ago >= 0 && ago < 3000 : late > since;
}
function list(pid) {
  let out;
  try {
    out = execFileSync('ps', [...(pid ? ['-ww', '-p', String(pid)] : ['axww']), '-o', 'pid=,ppid=,stat=,lstart=,command='], { encoding: 'utf8', timeout: 5000, maxBuffer: 6.4e7, stdio: ['ignore', 'pipe', 'ignore'], env: PS_ENV() });
  } catch (e) { if (e.code === 'ETIMEDOUT') { late += 1; lateAt = Date.now(); } return pid && e.status === 1 ? [] : null; }
  const found = [];
  for (const line of out.split('\n')) {
    if (!line.trim()) continue;
    const m = LINE.exec(line), start = m ? Date.parse(m[4] + ' UTC') : NaN;
    if (!Number.isFinite(start)) return null;
    if (!m[3].startsWith('Z')) found.push({ pid: Number(m[1]), ppid: Number(m[2]), start, command: m[5] });
  }
  return found;
}
// The launches whose MCP files (channel/runner.mjs) a command line gives Claude Code, of that control folder:
// their ids, '' for one from before each launch had a file of its own. One in all but what is made up.
function launchesOf(command, control) {
  return ` ${command}`.split(` --mcp-config ${path.join(control, 'mcp.')}`).slice(1).map((x) => /^(?:([0-9a-f-]{36})\.)?json /.exec(x + ' ')).filter(Boolean).map((m) => m[1] || '');
}
// The same for one: null for none.
const launchOf = (command, control) => launchesOf(command, control)[0] ?? null;
const read = (control, name, launchId) => {
  const x = JSON.parse(fs.readFileSync(path.join(control, name), 'utf8'));
  return launchId && x.launchId === launchId && x.pid > 1 && Number.isFinite(x.start) ? { pid: x.pid, start: x.start } : null;
};
// What was written down of this launch's Claude Code, {launchId, pid, start} and, started by a launcher, the
// program's own as program; or null: another launch's, or two files that do not agree, is not it. The launch
// goes with it to every later look and signal.
function recorded(control, launchId) {
  try {
    const who = { launchId, ...read(control, 'claude.json', launchId) };
    if (!who.pid || who.pid !== Number(fs.readFileSync(path.join(control, 'claude.pid'), 'utf8'))) return null;
    try { const program = read(control, 'claude-program.json', launchId); if (program) return { ...who, program }; } catch {}
    return who;
  } catch { return null; }
}
// Written by the runner once it has started it.
function record(control, launchId, pid, write) {
  write(path.join(control, 'claude.pid'), String(pid));
  const me = list(pid)?.[0];
  if (me) write(path.join(control, 'claude.json'), JSON.stringify({ launchId, pid, start: me.start }));
}
// Whether that process, as ps shows it now, is the one written down (x) of that launch: true when all of it
// agrees and its command line names no other launch; false when it surely is not (nothing has the number, or
// something that began at another time, or was given another launch's or another folder's MCP file); null when
// it cannot be told (the launch not known, a command line that names no launch, or two). ps counts in seconds,
// and on Linux works the time out anew at each call, which can come out one second off: so the time alone
// tells no two launches apart.
function whose(p, control, launchId, x) {
  if (!p || p.pid !== x.pid || Math.abs(p.start - x.start) > 1000) return false;
  const named = launchesOf(p.command, control);
  if (!launchId || named.includes('') || named.includes(launchId)) return launchId && named.every((l) => l === launchId) ? true : null;
  return named.length || (p.command.includes(' --mcp-config ') && !cutOff(p.command, control, launchId)) ? false : null;
}
// Asked by the channel server about its parent, which runs the session: whether it is this launch's. It is
// when its command line gives this very launch's MCP file and it is what the runner started, or came of it;
// if the latter, it is written down as the program. null: not known yet (nothing written down so far, or no
// list), 'before': a session from before each launch had a file of its own, 'other': another launch's.
function claim(control, launchId, pid, write) {
  const all = list(), p = all?.find((x) => x.pid === pid);
  if (!p) return null;
  const named = launchesOf(p.command, control);
  if (named.length && named.every((l) => l === '')) return 'before';
  if (!named.includes(launchId)) return named.length ? 'other' : false;
  const who = recorded(control, launchId);
  if (!who) return null;
  let at = p;
  for (let i = 0; at && whose(at, control, launchId, who) !== true; i += 1) at = i < 16 ? all.find((x) => x.pid === at.ppid) : null;
  if (!at || named.some((l) => l !== launchId)) return false;
  if (at !== p) write(path.join(control, 'claude-program.json'), JSON.stringify({ launchId, pid: p.pid, start: p.start }));
  return true;
}
// A command line that ends inside what follows --mcp-config and could still have become this launch's file: cut
// off, so not known. One that ends inside another launch's or folder's is another. Asked only about the number that
// was written down: of any other process, whoever started it, such an ending says nothing.
function cutOff(command, control, launchId) {
  const at = command.lastIndexOf(' --mcp-config ');
  return at >= 0 && !!launchId && path.join(control, `mcp.${launchId}.json`).startsWith(command.slice(at + 14));
}
const each = (who) => (who ? [who.program, who].filter((x) => x?.pid) : []);
const numbers = (who) => each(who).map((x) => x.pid);
// Sends the signal to that Claude Code, the program first and then what started it, each looked at by itself
// just before and only when it surely is that launch's, and says whether it did for any. Once ps ran out of its
// time limit no other look is made.
function signal(control, who, name) {
  let sent = false;
  const from = late;
  for (const x of each(who)) {
    if (silent(from)) break;
    const p = list(x.pid)?.[0];
    if (whose(p, control, who.launchId, x) === true) try { process.kill(x.pid, name); sent = true; } catch {}
  }
  return sent;
}
// Whether something of that launch is there that signal() cannot reach for certain: a process that names it and
// is not one written down (a launcher started its program again), or one written down that cannot be told.
function loose(control, who, all = list()) {
  return !all || each(who).some((x) => whose(all.find((p) => p.pid === x.pid), control, who.launchId, x) === null)
    || all.some((p) => !numbers(who).includes(p.pid) && launchesOf(p.command, control).includes(who.launchId));
}
// Whether that launch's Claude Code is still there, by the numbers written down and, for any other process of
// it or those lost, by the launch their command lines name: true; false, gone, when no process is it or names
// it; or null when it cannot be told, as without a list of processes. launchId: the launch asked about, that of
// what was written down unless given; it is noted on who, which had none, for the signal that may follow. No
// launch known: any of that control folder. before: one that names no launch counts only when it began earlier.
function there(control, who, { all = list(), before = Infinity, launchId = who?.launchId } = {}) {
  if (!all) return null;
  if (who && !who.launchId) who.launchId = launchId;
  const seen = each(who).map((x) => whose(all.find((p) => p.pid === x.pid), control, launchId, x));
  for (const p of all) {
    const named = launchesOf(p.command, control);
    if (!named.length) continue;
    if (launchId ? named.every((l) => l === launchId) : p.start + 1000 <= before) seen.push(true);
    else if (named.includes(launchId) || (named.includes('') && p.start + 1000 <= before)) seen.push(null);
  }
  return seen.includes(true) || (seen.includes(null) ? null : false);
}

module.exports = { list, timeouts, silent, launchOf, recorded, record, claim, numbers, signal, loose, there };
