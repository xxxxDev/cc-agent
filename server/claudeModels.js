// The Claude models on offer are the ones Claude Code's own /model menu lists. Claude Code
// keeps that list, served for the signed-in account, in ~/.claude/cache/model-catalog, and
// renews it as it runs, so a new model shows here without a CC Agent update. The file is
// Claude Code's own and may change shape: whatever cannot be read, or does not look right,
// leaves the built-in list, and so does having only another organization's list. With no
// organization known, a list is used when it is the only one there. Nothing here throws or
// writes.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const BUILT_IN = ['claude-opus-5-6', 'claude-fable-5-2', 'claude-sonnet-5-6', 'claude-haiku-5-5'];
// Left the menu but still served: taken when saved, never offered, so a template, an import or
// a /model in the terminal on one goes on working.
const BUILT_IN_KEPT = ['claude-fable-5-1', 'claude-opus-5-5', 'claude-sonnet-5-5'];
const ID = /^claude-[a-z0-9][a-z0-9.-]{0,60}$/;
// What a member may choose; any other family (Fable, or one not known yet) is an admin's.
const MEMBER = /^claude-(opus|sonnet|haiku)-/;
const REREAD_MS = 30_000, TOO_OLD_MS = 30 * 86_400_000, MAX_BYTES = 8 * 1024 * 1024;
// Claude Code's config file holds a record of every project and does grow large.
const MAX_CONFIG_BYTES = 128 * 1024 * 1024;

const home = () => process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const configFile = () => process.env.CLAUDE_CONFIG_DIR ? path.join(home(), '.claude.json') : path.join(os.homedir(), '.claude.json');
function json(file, most = MAX_BYTES) {
  try { return fs.statSync(file).size > most ? null : JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

function read(now) {
  const known = json(configFile(), MAX_CONFIG_BYTES), config = known || {};
  const costs = config.additionalModelCostsCache && typeof config.additionalModelCostsCache === 'object' ? config.additionalModelCostsCache : {};
  const dir = path.join(home(), 'cache', 'model-catalog');
  let names = [];
  try { names = fs.readdirSync(dir).filter(n => /-cc\.json$/.test(n)); } catch {}
  // One file per account that has signed in here: the current one's, by its organization, and
  // never another's. With no organization to go by (none signed in, or no config file), only a
  // list that is the one there; a config file that cannot be read says nothing of whose it is.
  const org = String(config.oauthAccount?.organizationUuid || '');
  const own = org ? names.filter(n => n.startsWith(org)) : names.length === 1 && (known || !fs.existsSync(configFile())) ? names : [];
  const found = own.map(n => json(path.join(dir, n)))
    .filter(c => Number.isFinite(c?.fetchedAt) && now - c.fetchedAt < TOO_OLD_MS && Array.isArray(c.catalog?.config?.models))
    .sort((a, b) => b.fetchedAt - a.fetchedAt)[0];
  const rows = (found?.catalog.config.models || []).filter(m => typeof m?.id === 'string' && ID.test(m.id) && m.disabled !== true);
  const main = [...new Set(rows.filter(m => m.section === 'main').map(m => m.id))];
  // A list without both families new agents start on is not one to go by.
  const good = main.some(m => m.startsWith('claude-opus-')) && main.some(m => m.startsWith('claude-sonnet-'));
  const admin = good ? main : BUILT_IN;
  const kept = [...new Set([...(good ? rows.filter(m => m.section === 'overflow').map(m => m.id) : []), ...BUILT_IN_KEPT])].filter(m => !admin.includes(m));
  return {admin, member: admin.filter(m => MEMBER.test(m)), kept, costs};
}

// Which config file, and which writing of it: signing in to another account shows at once.
function stamp() {
  try { const s = fs.statSync(configFile()); return `${home()}|${s.ino}|${s.size}|${s.mtimeMs}`; } catch { return home(); }
}
let cache = null;
function current(now = Date.now()) {
  const key = stamp();
  if (!cache || cache.key !== key || now - cache.at >= REREAD_MS || now < cache.at) cache = {key, at: now, value: read(now)};
  return cache.value;
}
// What may be saved: the choices, and what left the menu, within the role's families.
const accepted = admin => { const c = current(), all = [...c.admin, ...c.kept]; return admin ? all : all.filter(m => MEMBER.test(m)); };
const newest = family => current().admin.find(m => m.startsWith(`claude-${family}-`));

// Claude Code's own price for a model this version does not know, as [input, output, cache
// read] in US$ per million tokens, or null.
function price(model) {
  const costs = current().costs, row = Object.hasOwn(costs, model) ? costs[model] : null;
  const p = [row?.inputTokens, row?.outputTokens, row?.promptCacheReadTokens];
  return p.every(n => Number.isFinite(n) && n >= 0) ? p : null;
}

module.exports = {current, accepted, price, opus: () => newest('opus'), sonnet: () => newest('sonnet'), forget: () => { cache = null; }};
