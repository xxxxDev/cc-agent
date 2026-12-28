// What this product does with an account's own things when the account changes: the account code (controllers/authController.js,
// services/userLifecycle.js) calls these and is otherwise generic;
// a product without agents gives empty ones. Here they are CC Agent's agents.
//
// Each is called inside the caller's own error handling, so a failure here is
// logged by the caller and never stops the account change itself.

const agents = () => require('./agentStore');
// The Terminal tab's terminals and transfers of the account (server/hostTerminal.js).
const hostsOff = (userId, opts) => { try { require('./hostTerminal').shared().accountOff(userId, opts); } catch (e) { console.error('terminal tab cleanup:', e.message); } };

module.exports = {
  // An account made: its own project folder, when those are on (server/accountFolders.js), and
  // an agent from each template made for every new account.
  onCreated(userId, username) { try { require('./accountFolders').ensure(username, userId); } finally { agents().provisionNewAccount(userId); } },
  // An admin made a member, or a member given another role: a member keeps no full-access
  // agent, and one whose role has no agents none running. Stopped before the rest is started
  // again under the new rules.
  onDemoted(userId) {
    hostsOff(userId);
    const off = this.onAgentsLost(userId);
    const r = agents().clearFullAccessFor(userId);
    return off.failed.length ? { ...r, failed: [...off.failed, ...(r?.failed || [])] } : r;
  },
  // Its role may not use agents: they stop as a disabled account's do. One whose role cannot
  // be read now keeps them: nothing reaches them meanwhile (agentStore assertAgentsOn).
  onAgentsLost(userId) {
    let off = false;
    try { off = require('./services/roles').forAccount(userId)?.agents === false; } catch (e) { console.error('role of an account:', e.message); }
    return off ? agents().stopAgentsOf(userId, { noRole: true }) : { stopped: [], failed: [] };
  },
  // How many running agents of these accounts keep an older scope until they start again.
  scopeWaits(userIds, before, after) { return agents().scopeWaits(userIds, before, after); },
  // An account read back as disabled or deleted: everything of its own that runs
  // stops. Returns {stopped: ids, failed: [{id, title}]}: the audit lines, and the
  // agents the admin is told to stop by hand.
  onAccountOff(userId) { hostsOff(userId); return agents().stopAgentsOf(userId); },
  // An account deleted for good: its agents' conversations, attachments, workspaces
  // and transcripts go with it.
  onPurge(userId) { hostsOff(userId, {purge: true}); return agents().purgeOwner(userId); },
  // What would still run for an account (services/userLifecycle.js shows it before a
  // disable or delete).
  lifecycleInventory() { return agents().lifecycleInventory(); },
};
