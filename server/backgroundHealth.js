// Whether work an agent left in the background is still alive. A job counts
// as done only by Claude Code's own task notice naming its id (transcript.js), never by words
// in its output. Two more states are only shown, never acted on:
// - gone: a background command whose processes, once seen, have all ended with no notice. It is called
//   so only when a second look, GONE_CONFIRM_MS after the first, still finds none, so one that
//   is just writing its last lines and ending is not caught between the two. A gone job no
//   longer counts as work at the agent's busy checks.
// - quiet: alive, but its output (a command's output file, a subagent's transcript) has not
//   changed for QUIET_MS. It may be thinking for a long time, so nothing stops it: the owner
//   decides.
// Who runs a command is found by process id: the processes holding its output file open, as
// lsof names them (the command's shell and what it runs), then checked by id alone. Never by
// matching a command line, which also matches whatever is looking for it.
const fs = require('node:fs');
const {execFile} = require('node:child_process');

const QUIET_MS = 10 * 60 * 1000;
const GONE_CONFIRM_MS = 3000;
const RETRY_MS = 30 * 1000;
const KEEP = 500;
const looks = new Map();

function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

// lsof answers 1 with nothing printed when no process has the file open. Anything else it
// cannot answer (missing, too slow) leaves the job as it was: alive, asked again later. A look
// counts from when it was asked, so one asked before the wait was over never confirms it.
function look(file, entry, now) {
  if (entry.looking || now - entry.triedAt < (entry.failed || !entry.seen ? RETRY_MS : GONE_CONFIRM_MS)) return;
  entry.looking = true; entry.triedAt = now;
  execFile('lsof', ['-t', '--', file], {timeout: 5000}, (err, out) => {
    entry.looking = false;
    const text = String(out || '').trim();
    if (err && !(err.code === 1 && !text)) { entry.failed = true; return; }
    entry.failed = false;
    entry.pids = text ? text.split('\n').map(Number).filter(n => Number.isInteger(n) && n > 1 && n !== process.pid) : [];
    if (entry.pids.length) entry.seen = true;
    entry.lookedAt = now;
  });
}

function entryFor(file) {
  let entry = looks.get(file);
  if (!entry) {
    entry = {pids: [], lookedAt: 0, triedAt: -Infinity, looking: false, failed: false, seen: false, goneAt: 0};
    looks.set(file, entry);
    if (looks.size > KEEP) looks.delete(looks.keys().next().value);
  }
  return entry;
}

function commandGone(file, now) {
  const entry = entryFor(file);
  if (!entry.lookedAt) { look(file, entry, now); return false; }
  if (entry.pids.some(alive)) { entry.goneAt = 0; return false; }
  // Never seen with a process: unknown, not gone. A command can run on without its output file
  // open (exec with its own redirect), and lsof says the same of a file that is not there.
  if (!entry.seen) { look(file, entry, now); return false; }
  if (!entry.goneAt) entry.goneAt = now;
  if (entry.lookedAt >= entry.goneAt + GONE_CONFIRM_MS) return true;
  if (now >= entry.goneAt + GONE_CONFIRM_MS) look(file, entry, now);
  return false;
}

function changedAt(file) {
  try { return fs.statSync(file).mtimeMs; } catch { return null; }
}

// Each job with health: 'gone', 'quiet' (with quietSince) or nothing. sessionFile is the main
// transcript, beside which Claude Code keeps its subagents' transcripts.
function annotate(jobs, sessionFile, now = Date.now()) {
  return jobs.map(job => {
    const output = job.kind === 'command' ? job.output
      : sessionFile && /^[A-Za-z0-9_-]{1,80}$/.test(job.id || '') ? sessionFile.replace(/\.jsonl$/, '') + '/subagents/agent-' + job.id + '.jsonl' : null;
    if (!output) return job;
    if (job.kind === 'command' && commandGone(output, now)) return {...job, health: 'gone'};
    const at = changedAt(output);
    if (at !== null && now - at >= QUIET_MS) return {...job, health: 'quiet', quietSince: new Date(at).toISOString()};
    return job;
  });
}

module.exports = {annotate, QUIET_MS, GONE_CONFIRM_MS, _looks: looks};
