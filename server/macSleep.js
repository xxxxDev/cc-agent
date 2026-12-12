'use strict';
// Stay awake with the lid closed, on the Admin page: the Mac keeps running with its lid
// closed, on battery and a phone's hotspot, so the service and the agents stay reachable.
// macOS has one switch for that, `pmset -a disablesleep 1|0`, and it needs root. The service
// never asks for a password: the owner installs once, by hand, a sudoers rule that lets this account
// run exactly those two commands without one (the admin page shows it until it is there).
// Nothing else is run as root, and the arguments are fixed here, never taken from a request.
// Reading the state needs no root (`pmset -g`). Each change is in the audit log.
const { execFile } = require('node:child_process');

const PMSET = '/usr/bin/pmset';
const SUDO = '/usr/bin/sudo';
const RULE_FILE = '/etc/sudoers.d/cc-agent-pmset';
const TIMEOUT = 10000;

function defaultRun(file, args) {
  return new Promise((resolve) => {
    execFile(file, args, { timeout: TIMEOUT, env: { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LANG: 'C' } }, (err, stdout, stderr) => {
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

// The rule the owner installs, for this account only.
function ruleLine(user) {
  return `${user} ALL=(root) NOPASSWD: ${PMSET} -a disablesleep 0, ${PMSET} -a disablesleep 1`;
}

function create({ run = defaultRun, platform = process.platform, user = require('node:os').userInfo().username, audit = () => {} } = {}) {
  let queue = Promise.resolve();

  async function status() {
    if (platform !== 'darwin') return { available: false };
    const read = await run(PMSET, ['-g']);
    const m = /^\s*SleepDisabled\s+(\d+)/mi.exec(read.stdout);
    // -n: never prompt; -l with the command: is it allowed as it stands, with no password?
    const [on, off] = await Promise.all(['1', '0'].map((v) => run(SUDO, ['-n', '-l', PMSET, '-a', 'disablesleep', v])));
    return {
      available: true,
      on: read.code === 0 ? !!(m && m[1] !== '0') : null,
      allowed: on.code === 0 && off.code === 0,
      ruleFile: RULE_FILE,
      rule: ruleLine(user),
      // Written by root straight into sudoers.d under a name with a dot (sudo skips those), so
      // nothing this account can write holds the rule between visudo's check and its use;
      // checked by visudo, then renamed into place, so a typo cannot break sudo.
      install: `echo '${ruleLine(user)}' | sudo tee ${RULE_FILE}.tmp >/dev/null && sudo chmod 440 ${RULE_FILE}.tmp && sudo visudo -cf ${RULE_FILE}.tmp && sudo mv ${RULE_FILE}.tmp ${RULE_FILE} || sudo rm -f ${RULE_FILE}.tmp`,
      uninstall: `sudo rm ${RULE_FILE}`,
    };
  }

  function set(value, by = {}) {
    if (typeof value !== 'boolean') {
      const e = new Error('The setting must be on or off'); e.status = 400; throw e;
    }
    const step = queue.then(async () => {
      if (platform !== 'darwin') { const e = new Error('Only on a Mac'); e.status = 400; throw e; }
      const r = await run(SUDO, ['-n', PMSET, '-a', 'disablesleep', value ? '1' : '0']);
      const now = await status();
      const ok = r.code === 0 && now.on === value;
      audit({ action: 'mac-sleep', on: value, ok, by: by.userId || null, byName: by.name || null, ...(ok ? {} : { error: (r.stderr || '').trim().slice(0, 200) }) });
      if (!ok) {
        const e = new Error(now.allowed ? 'The Mac did not take the setting' : 'Not allowed yet: the sudoers rule is missing');
        e.status = now.allowed ? 502 : 409; e.code = now.allowed ? 'not-taken' : 'not-allowed'; throw e;
      }
      return now;
    });
    queue = step.catch(() => {});
    return step;
  }

  return { status, set };
}

module.exports = { create, ruleLine, RULE_FILE };
