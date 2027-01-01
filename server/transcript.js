// Every agent is a real `claude` CLI process, and Claude Code writes each session
// to ~/.claude/projects/<cwd with non-alphanumerics turned into ->/<sessionId>.jsonl.
// That file already carries per-turn token usage and every tool call, so reading it
// answers three questions the UI wants (what an agent has cost, what it is doing
// right now, and what actually went to the model) without adding a single hook or
// changing how agents run.
//
// Nothing here may throw: a missing or unreadable transcript is an absent number in
// the UI, never a failed conversation request.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const terminalTurns = require('./terminalTurns');
const backgroundHealth = require('./backgroundHealth');
const claudeModels = require('./claudeModels');
const PROJECTS = path.join(os.homedir(), '.claude', 'projects');

// US$ per million tokens, as [input, output, cache read if not a tenth of input].
// Everything else derives from the input price the way Anthropic prices it: cache
// reads 0.1x, 5-minute cache writes 1.25x, 1-hour cache writes 2x. These numbers
// reproduce Claude Code's own cost-state records (totalCostUSD) exactly. Fable
// has its own row below; an admin can select it, so leaving it out would silently
// bank its turns as unpriced. Opus 5.5 is Claude Code 2.1.280's own table
// (tier_4_20_cache_read_0_20): 4/20, with cache reads at 0.2 rather than a tenth of
// its input, hence the third number; its cache writes are the usual 1.25x and 2x.
// A turn is priced by the model that answered it, so a conversation that moved
// from one model to another is the sum of each at its own price.
const PRICES = {
  // Opus 5.6 and Sonnet 5.6 from Anthropic's pricing page, cache reads at 0.05x input.
  'claude-opus-5-6': [4, 20, 0.2],
  'claude-sonnet-5-6': [2, 10, 0.1],
  'claude-opus-5-5': [4, 20, 0.2],
  'claude-opus-5': [5, 25],
  // Claude Code 2.1.293's model catalog, each checked against the
  // total_cost_usd of a one-line `claude -p` run, which these reproduce exactly:
  // Fable 5.1 is 10/50 with cache reads at 0.25, Sonnet 5 and
  // Sonnet 5.5 are 2/10, Haiku 5.5 is 0.1/0.5.
  'claude-fable-5-1': [10, 50, 0.25],
  // Claude Code 2.1.321's catalog (tier_8_40_cache_read_0_20).
  'claude-fable-5-2': [8, 40, 0.2],
  'claude-sonnet-5-5': [2, 10],
  'claude-sonnet-5': [2, 10],
  'claude-haiku-5-5': [0.1, 0.5],
  'claude-haiku-4-5': [1, 5],
};
// Haiku 5.5 costs five times as much on a request whose prompt (input, cache reads
// and cache writes together) is above 100,000 tokens: the catalog's long_prompt.
const LONG_PROMPT = {'claude-haiku-5-5': [100000, 5]};
// Server-side web search is billed per request, not per token.
const WEB_SEARCH_USD = 0.01;

// The model a name is priced as: claude-opus-5[1m] is claude-opus-5, and a dated name is its
// model's (claude-haiku-4-5-20251001). Any other name is another model (claude-opus-5-7 is not
// Opus 5, nor claude-haiku-5-5-preview Haiku 5.5), with a price and long-prompt rate of its own.
function pricedAs(model) {
  const bare = String(model).replace(/\[[^\]]*\]$/, '');
  return Object.hasOwn(PRICES, bare) ? bare : bare.replace(/-\d{8}$/, '');
}
function priceOf(model) {
  if (!model) return null;
  const name = pricedAs(model);
  // One not in the table is priced as Claude Code itself does, or not at all.
  return Object.hasOwn(PRICES, name) ? PRICES[name] : claudeModels.price(String(model).replace(/\[[^\]]*\]$/, ''));
}

function messageCost(usage, model, serviceTier) {
  const price = priceOf(model);
  if (!price) return null;
  const [input, output, cacheRead = input * 0.1] = price;
  const created = usage.cache_creation || {};
  const hour = created.ephemeral_1h_input_tokens || 0;
  const short = created.ephemeral_5m_input_tokens || 0;
  // Older records carry only the total; price the remainder at the 5-minute rate.
  const rest = Math.max(0, (usage.cache_creation_input_tokens || 0) - hour - short);
  const searches = usage.server_tool_use?.web_search_requests || 0;
  const prompt = (usage.input_tokens || 0) + (usage.cache_read_input_tokens || 0) + hour + short + rest;
  const [above, times] = LONG_PROMPT[pricedAs(model)] || [Infinity, 1];
  return ((usage.input_tokens || 0) * input
    + (usage.output_tokens || 0) * output
    + (usage.cache_read_input_tokens || 0) * cacheRead
    + hour * input * 2
    + (short + rest) * input * 1.25) * (prompt > above ? times : 1) / 1e6
    + searches * WEB_SEARCH_USD;
}

// One API response is one billed unit, however many records it left. Claude Code
// writes a record per content block of a response (thinking, text, each tool_use),
// all with the same message id and requestId: since 2.1.3xx each repeats the whole
// response's usage, and before that the earlier ones carry what was known as the
// block was written (output 0, the prompt not yet split into cache reads) and only
// the last one the final count. Each response counts once, by the record with the most output tokens,
// the last of them on a tie; what an earlier record of it added is taken back, so a
// response split across two reads or background slices still counts once.
function countUsage(totals, record) {
  const message = record.message, usage = message?.usage;
  if (!usage || zeroUsageError(record)) return;
  const key = message.id || record.requestId || record.uuid;
  const before = totals.counted.get(key);
  const output = usage.output_tokens || 0;
  if (before && output < before.output) return;
  const now = {input: usage.input_tokens || 0, output, cacheRead: usage.cache_read_input_tokens || 0,
    cacheWrite: usage.cache_creation_input_tokens || 0, thinking: usage.output_tokens_details?.thinking_tokens || 0,
    cost: messageCost(usage, message.model, message.service_tier)};
  if (before && Object.keys(now).every(k => now[k] === before[k])) return;
  if (before) {
    for (const k of Object.keys(totals.tokens)) totals.tokens[k] -= before[k];
    if (before.cost === null) totals.unpriced -= 1; else totals.costUSD -= before.cost;
  } else {
    totals.turns += 1;
    if (message.model) totals.models?.add(message.model);
  }
  for (const k of Object.keys(totals.tokens)) totals.tokens[k] += now[k];
  if (now.cost === null) totals.unpriced += 1; else totals.costUSD += now.cost;
  totals.counted.set(key, now);
}

// One reader per transcript file, advanced by the bytes appended since last time,
// so polling a conversation every 1.2s costs a stat() and nothing else once the
// file has been read.
const readers = new Map();
const blank = () => ({
  offset: 0,
  // The line not yet ended (splitLines).
  pending: {chunks: [], length: 0, skipping: false},
  counted: new Map(),
  tokens: {input: 0, output: 0, cacheRead: 0, cacheWrite: 0, thinking: 0},
  costUSD: 0,
  unpriced: 0,
  turns: 0,
  models: new Set(),
  running: new Map(),
  background: new Map(),
  subagents: new Map(),
  skills: new Map(),
  queue: [],
  enqueued: new Set(),
  relays: new Map(),
  relayIds: new Set(),
  sends: new Map(),
  tools: 0,
  lastAt: null,
  apiAt: null,
  lastError: false,
  errors: [],
  asked: 0,
  askedAt: 0,
  work: null,
  workOver: null,
  stopped: null,  // the last interruption Claude Code wrote: {at, pos}
  chatOver: null,
  startup: false,
  cleared: false,
  leaveAt: 0,
  quotaReset: null,
  compactions: [],
  terminal: terminalTurns.blank(),
  typed: {model: 0, effort: 0},
});

// Hook feedback is the same turn continuing, so it does not reset the count.
const TURN_CONTINUATION = 'Stop hook feedback:';
const SUBAGENT_TOOLS = new Set(['Agent', 'Task']);
const TASK_ID_ONE = /<task-id>([^<\s]+)<\/task-id>/;
const WAITING_ON_OWN_WORK = /is waiting on its own background work|stopped with background work of its own still running/;
// Stopping a job by hand sends no notice at all, only the stop itself, so the
// stop is what ends it (otherwise a stopped command reads as still running).
const STOP_TOOLS = new Set(['TaskStop', 'KillShell']);
// A background job whose end never showed up (Claude Code stopped some other way)
// is not shown as working forever.
const BACKGROUND_MAX_MS = 12 * 60 * 60 * 1000;
const OUTPUT_FILE = /Output is being written to: (\/[^\s]+?\.output)\b/;

// Work left running in the background outlives the turn that started it: a
// subagent launched to run on its own, or a command sent to the background. Each
// ends with a task notification naming it; a new Claude Code process (the runner's
// opening instruction) has none of the old ones left (show a subagent at work).
function trackBackground(state, record) {
  const started = record.toolUseResult;
  if (started && typeof started === 'object') {
    if (started.isAsync && typeof started.agentId === 'string') {
      state.subagents.set(started.agentId, String(started.description || ''));
      state.background.set(started.agentId, {id: started.agentId, kind: 'subagent', description: String(started.description || ''), since: record.timestamp || null});
    } else if (started.success === true && typeof started.resumedAgentId === 'string') {
      // A finished subagent called back with SendMessage runs in the background
      // again, under the task it was launched with (otherwise an agent
      // waiting on one shows no bubble).
      const id = started.resumedAgentId;
      state.background.set(id, {id, kind: 'subagent', description: state.subagents.get(id) || '', since: record.timestamp || null});
    } else if (typeof started.backgroundTaskId === 'string') {
      // Named by what the agent said it runs, so the owner sees which one is left
      // running: agents forget to stop them.
      const result = Array.isArray(record.message?.content) ? record.message.content.find(b => b?.type === 'tool_result') : null;
      const description = state.running.get(result?.tool_use_id)?.command || '';
      // Where Claude Code says it writes the command's output, for whether it still runs
      // (backgroundHealth.js).
      const said = typeof result?.content === 'string' ? result.content : Array.isArray(result?.content) ? result.content.map(b => b?.text || '').join('') : '';
      const output = OUTPUT_FILE.exec(said)?.[1];
      state.background.set(started.backgroundTaskId, {id: started.backgroundTaskId, kind: 'command', description, since: record.timestamp || null, ...(output ? {output} : {})});
    }
  }
  if (record.type === 'assistant' && Array.isArray(record.message?.content)) {
    for (const block of record.message.content) {
      if (block?.type !== 'tool_use' || !STOP_TOOLS.has(block.name)) continue;
      const id = block.input?.task_id ?? block.input?.shell_id;
      if (typeof id === 'string') state.background.delete(id);
    }
  }
  // The notice is a prompt of its own when the agent is idle; during a turn it is
  // queued, and the transcript keeps it as a queue entry and an attachment instead.
  const text = record.type === 'user' ? record.message?.content
    : record.type === 'queue-operation' && record.operation === 'enqueue' ? record.content
    : record.type === 'attachment' && record.attachment?.type === 'queued_command' ? record.attachment.prompt : null;
  if (typeof text !== 'string') return;
  if (record.type === 'user' && text.trimStart().startsWith(RUNNER_START)) state.background.clear();
  // Several notices can arrive in one message. A subagent that stopped while work of
  // its own still runs is not over: Claude Code says so in its notice, and the same
  // task notifies again when it is.
  if (text.includes('<task-notification>')) {
    for (const notice of text.split('<task-notification>').slice(1)) {
      const body = notice.split('</task-notification>')[0], id = TASK_ID_ONE.exec(body)?.[1];
      if (id && !WAITING_ON_OWN_WORK.test(body)) state.background.delete(id);
      // It reported, yet something it started still runs (a monitor, a test run): it is
      // marked so the turn's end can name it for the agent to stop (a helper done for an
      // hour still showed at work).
      else if (id && state.background.has(id)) { const job = state.background.get(id); job.reported = true; job.reportedAt = record.timestamp || null; }
    }
  }
}

// Whether Claude is in a turn, whoever started it. The server learns of a turn when
// it hands Claude a web message, but Claude also starts one on its own for a task
// notification or a prompt typed in its terminal, and the page showed an idle agent
// for all of that one (an agent working for
// minutes on a finished background job's notice). A prompt opens a turn; Claude
// Code's end-of-turn records, or an interruption, close it.
const TURN_END = new Set(['turn_duration', 'stop_hook_summary']);
const NOT_A_PROMPT = /^<(command-name|command-message|command-args|local-command-stdout|local-command-stderr|local-command-caveat)>/;
// /compact is written as plain text and no end-of-turn record follows it, so taken as a
// prompt it left an idle agent shown as working. Compacting has its own state.
const COMPACT_COMMAND = /^\/compact(\s|$)/;
const INTERRUPTED = '[Request interrupted by user';
// A turn whose end never showed up stops counting once nothing has been written
// for this long with no tool running.
const TURN_QUIET_MS = 20 * 60 * 1000;
// Claude Code writes a command's prompt right after it (well under a second); Claude
// Code's own notes are never one.
const COMMAND_PROMPT_MS = 2 * 1000;
const NOT_COMMAND_PROMPT = /^(<system-reminder>|\[|Being added to this conversation)/;
const NOTE_MAX = 300;
// This only classifies working state; it gives an agent's message no user authority.
// Claude Code writes it as <cross-session-message> (missing it, a wake from
// another agent showed no working bubble); older builds wrote <agent-message>.
const AGENT_WAKE = /^Another Claude session sent a message:\s*<(agent-message|cross-session-message)\b[^>]*>[\s\S]*?<\/\1>(?:\s|$)/;
// Claude Code 2.1.321 resumes a turn by itself when a usage limit resets, with a meta
// prompt of its own: the turn never opened and the page showed the agent idle while
// it worked.
const LIMIT_RESUME = /^Your claude\.ai usage limit has reset\. Continue the task/;
// Who gave the turn under way: `work` is when and where in the file a person gave it at the
// terminal, or a message of the chat did (its `id`), null for any other; `workOver` and `chatOver`
// the last such one that is over, interrupted or ended normally (`done`): when and where it was given
// and ended, and `asked` whether anything at all was asked after it. `asked` and `askedAt` of the
// state are where and when the last prompt of any kind was given, `startup` whether that was the
// runner's own start-up instruction, `cleared` whether /clear came after it, `leaveAt` when a command
// that can open another conversation did (0 for none).
function prompted(state, record, person, pos) {
  if (record.isSidechain) return;
  const text = typeof record.message?.content === 'string' ? record.message.content.trimStart() : '';
  const given = Date.parse(record.timestamp || '') || 0, id = person ? null : CHANNEL_OPEN.exec(unpasted(text))?.[1];
  for (const over of [state.workOver, state.chatOver]) if (over) over.asked = true;
  state.asked = pos; state.askedAt = given;
  state.startup = text.startsWith(RUNNER_START);
  state.cleared = false; state.leaveAt = 0;
  state.work = person || id ? {given, pos, ...(id ? {id} : {})} : null;
}
function workEnds(state, record, pos, done) {
  if (state.work) state[state.work.id ? 'chatOver' : 'workOver'] = {...state.work, at: Date.parse(record.timestamp || '') || 0, end: pos, done, asked: false};
  state.work = null;
}
const CLEARED = /<command-name>\/(clear|reset|new)<\/command-name>/, CAN_LEAVE = /<command-name>\/(resume|continue|branch|fork)<\/command-name>/;
// What Claude Code writes by itself beside a turn, known by its opening: a reminder, or the caveat
// before the output of commands run at the terminal.
const ONLY_A_NOTE = /^(<system-reminder>|Caveat: The messages below were generated)/;
// True for a record that is known to be only a note or a compaction's, which neither opens a turn nor
// is work in one; anything not recognised is activity (absorb). `pos` is where the record ends in the
// file.
function trackTurn(state, record, pos) {
  // A Stop hook that blocks the end (CC Agent's own reminder, /goal's condition) writes
  // its feedback first and its summary after, and the model goes on: that summary is not
  // the end.
  if (record.type === 'system' && record.subtype === 'stop_hook_summary' && state.stopBlocked) { state.stopBlocked = false; return; }
  if (record.type === 'system' && TURN_END.has(record.subtype)) {
    // The end of a turn that failed is not work done.
    if (state.lastError) state.work = null; else if (!record.isSidechain) workEnds(state, record, pos, true);
    state.turnOpen = false; state.commandPrompt = false; state.stopBlocked = false; if (record.timestamp) state.turnEndedAt = record.timestamp; return;
  }
  // Typed while a turn ran: from it on, the turn is that person's.
  if (record.type === 'attachment' && terminalTurns.work(record)) { prompted(state, record, true, pos); return; }
  if (record.type !== 'user') return;
  if (record.isCompactSummary || record.isVisibleInTranscriptOnly) return !!record.isCompactSummary;
  const content = record.message?.content;
  if (typeof content === 'string') {
    const text = content.trimStart();
    // A slash command typed into the terminal (the composer's, or the owner's own) that
    // hands Claude a prompt, a skill or /goal: Claude Code writes the command, then the
    // prompt it expands to as a meta note. That note is the turn's start.
    // /goal prints its own output ("Goal set: …") before its prompt, so output alone does
    // not end the wait.
    if (NOT_A_PROMPT.test(text)) { if (CLEARED.test(text)) state.cleared = true; if (CAN_LEAVE.test(text)) state.leaveAt = Date.parse(record.timestamp || '') || Date.now(); if (/^<command-(name|message)>/.test(text) && !/<command-name>\/compact</.test(text)) state.commandPrompt = Date.parse(record.timestamp || '') || Date.now(); return; }
    if (COMPACT_COMMAND.test(text)) return true;
    // A Stop hook that blocks the end sends its feedback as a meta note and the model goes
    // on with the same turn: open again. Checked before
    // the command's prompt, so a local command typed mid-turn cannot hide it.
    if (record.isMeta && text.startsWith('Stop hook feedback')) { state.turnOpen = true; state.stopBlocked = true; state.commandPrompt = false; return; }
    const fromCommand = state.commandPrompt; state.commandPrompt = false;
    // Only the note written with the command: a local one (/model) writes none, and a meta
    // note much later is not its prompt.
    if (record.isMeta && fromCommand && !NOT_COMMAND_PROMPT.test(text) && (Date.parse(record.timestamp || '') || Date.now()) - fromCommand < COMMAND_PROMPT_MS) { prompted(state, record, terminalTurns.work(record, true) && !LIMIT_RESUME.test(text), pos); state.turnOpen = true; state.stopBlocked = false; state.turnSince = record.timestamp || null; state.note = null; return; }
    // Claude Code's own notes are meta; so are channel messages, which are prompts.
    if (record.isMeta && !text.startsWith('<channel ') && !AGENT_WAKE.test(text) && !LIMIT_RESUME.test(text)) return ONLY_A_NOTE.test(text);
    prompted(state, record, terminalTurns.work(record), pos);
    state.turnOpen = true; state.stopBlocked = false;
    // How long the turn has run, as Claude Code's own timer counts it, and what it
    // has said in it so far, both from its start.
    state.turnSince = record.timestamp || null;
    state.note = null;
  } else if (Array.isArray(content) && record.isMeta && state.commandPrompt && content[0]?.type === 'text' && typeof content[0].text === 'string') {
    // A skill's prompt comes as content blocks, not a string (a skill typed in the
    // terminal).
    const fromCommand = state.commandPrompt; state.commandPrompt = false;
    if (!NOT_COMMAND_PROMPT.test(content[0].text) && (Date.parse(record.timestamp || '') || Date.now()) - fromCommand < COMMAND_PROMPT_MS) { prompted(state, record, terminalTurns.work(record, true), pos); state.turnOpen = true; state.stopBlocked = false; state.turnSince = record.timestamp || null; state.note = null; }
    else return ONLY_A_NOTE.test(content[0].text.trimStart());
  } else if (Array.isArray(content) && content.some(b => b?.type === 'text' && typeof b.text === 'string' && b.text.startsWith(INTERRUPTED))) {
    state.turnOpen = false; state.stopBlocked = false;
    if (!record.isSidechain) { state.stopped = {at: Date.parse(record.timestamp || '') || 0, pos}; workEnds(state, record, pos, false); }
  } else if (Array.isArray(content) && record.isMeta && content.length && content.every(b => b?.type === 'text' && typeof b.text === 'string' && ONLY_A_NOTE.test(b.text.trimStart()))) return true;
  else if (Array.isArray(content) && terminalTurns.work(record)) prompted(state, record, true, pos);  // typed with a picture
}
// Nor does one that ended without end-of-turn records: Claude Code may write none when a
// turn ends on an API error, nor when its process is replaced, and the page then showed
// thinking until TURN_QUIET_MS. CC Agent knows both, from the
// StopFailure hook and from its own launch. Claude Code does not wait for that hook, so a
// new prompt may be written before it arrives: the failure counts only while the error is
// still the last thing written. A tool still running keeps its turn through a failure, not
// through a new process. An error with a later time than the hook's arrival is still its own when the
// turn it ended was asked for before the hook ran (turnFailedMark, below).
function overUnrecorded(state, run) {
  const at = Date.parse(state.lastAt || 0);
  return at <= (run?.launchedAt || 0) || (state.lastError && state.running.size === 0
    && (at <= (run?.turnFailedAt || 0) || !!state.asked && placed(state, run?.turnFailedMark) && state.asked <= run.turnFailedMark));
}
// Whether a place in the file, taken as its size when a hook ran, says anything about what was read
// of it: not when the file is shorter now, so another one.
const placed = (state, mark) => Number.isInteger(mark) && mark > 0 && mark <= state.offset;
function inTurn(state, now = Date.now(), run = null) {
  const active = Math.max(Date.parse(state.lastAt || 0) || 0, Date.parse(state.apiAt || 0) || 0);
  return !!state.turnOpen && !overUnrecorded(state, run) && (state.running.size > 0 || now - active < TURN_QUIET_MS);
}

// The skills Claude Code offered the model, as it listed them: a full listing when
// a process starts, then one for each skill added later. The composer's slash menu
// offers these.
function trackSkills(state, record) {
  const listing = record.type === 'attachment' && record.attachment?.type === 'skill_listing' ? record.attachment : null;
  if (!listing || !Array.isArray(listing.names)) return;
  if (listing.isInitial) state.skills.clear();
  const described = new Map();
  for (const entry of String(listing.content || '').split(/\n(?=- )/)) {
    const match = /^- ([^:\n]+):\s*([\s\S]*)$/.exec(entry.trim());
    if (match) described.set(match[1].trim(), match[2].replace(/\s+/g, ' ').trim());
  }
  for (const name of listing.names) if (typeof name === 'string' && name) state.skills.set(name, described.get(name) || '');
}

// Messages handed to Claude Code and not yet taken up, oldest first. Every channel
// message is enqueued; a dequeue opens a turn with the oldest, and a remove takes
// one into the turn in progress. One that arrives as a turn is ending waits here
// and opens the next (such a message was taken as
// unanswered, and the turn that answered it showed as the agent's own work).
function trackQueue(state, record) {
  if (record.type === 'user' && typeof record.message?.content === 'string' && record.message.content.trimStart().startsWith(RUNNER_START)) { state.queue = []; return; }
  if (record.type !== 'queue-operation') return;
  const id = typeof record.content === 'string' ? CHANNEL_OPEN.exec(unpasted(record.content))?.[1] || null : null;
  if (record.operation === 'enqueue') { state.queue.push(id); if (id) state.enqueued.add(id); }
  // Taken up at the input line: Claude goes on, though its prompt is written a moment later.
  else if (record.operation === 'dequeue') { state.queue.shift(); state.stopped = null; }
  else if (record.operation === 'remove') { const at = state.queue.indexOf(id); if (at >= 0) state.queue.splice(at, 1); }
}

// Only system errors explicitly marked as zero usage are left out; the raw record and progress tracking keep them.
function zeroUsageError(record) {
  const message = record.message, usage = message?.usage;
  if (record.type !== 'assistant' || record.isApiErrorMessage !== true || message?.model !== '<synthetic>' || !usage) return false;
  if (!['input_tokens', 'output_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens'].every(key => usage[key] === 0)) return false;
  const emptyCounts = value => value == null || (typeof value === 'object' && !Array.isArray(value) && Object.values(value).every(n => n === 0));
  return ['cache_creation', 'output_tokens_details', 'input_tokens_details', 'server_tool_use'].every(key => emptyCounts(usage[key]))
    && ['prompt_tokens', 'completion_tokens'].every(key => usage[key] === undefined || usage[key] === 0)
    && (usage.iterations == null || (Array.isArray(usage.iterations) && usage.iterations.length === 0));
}

// When /model or /effort was last run in the session's own terminal: Claude Code writes a
// local slash command as a user record of its own, <command-name>/model</command-name> and
// its arguments (seen in 2.1.268 transcripts; /effort the same way). Only these records,
// never a prompt that merely mentions one (a web message comes wrapped in <channel>), say
// a model was picked there (agentStore.followSessionModel).
const SETTING_COMMAND = /^<command-name>\/(model|effort)<\/command-name>/;
function trackTyped(state, record) {
  if (record.type !== 'user' || record.isSidechain) return;
  const content = record.message?.content;
  const text = typeof content === 'string' ? content : Array.isArray(content) && content[0]?.type === 'text' ? content[0].text : '';
  const m = typeof text === 'string' ? SETTING_COMMAND.exec(text.trimStart()) : null;
  if (!m) return;
  const at = Date.parse(record.timestamp);
  if (Number.isFinite(at) && at > state.typed[m[1]]) state.typed[m[1]] = at;
}

function absorb(state, record, pos = 0) {
  // A usage limit that stopped the session records when it resets (quotaLimits,
  // Claude Code 2.1.286), for CC Agent to wake the agent then.
  if (record.type === 'assistant' && record.isApiErrorMessage === true && record.quotaLimits?.status === 'rejected'
      && Number.isFinite(record.quotaLimits.resetsAt)) {
    state.quotaReset = {at: record.quotaLimits.resetsAt * 1000, seen: Date.parse(record.timestamp) || null, pos, asked: state.asked};
  }
  // Where Claude Code compacted the conversation, with what it measured: the page marks the point in the chat.
  if (record.type === 'system' && record.subtype === 'compact_boundary') {
    const m = record.compactMetadata || {}, n = v => Number.isFinite(v) && v >= 0 ? v : null;
    state.compactions.push({at: record.timestamp || null, trigger: m.trigger === 'manual' ? 'manual' : 'auto', preTokens: n(m.preTokens), postTokens: n(m.postTokens), durationMs: n(m.durationMs)});
    if (state.compactions.length > 100) state.compactions.shift();
  }
  trackBackground(state, record);
  const note = trackTurn(state, record, pos);
  trackSkills(state, record);
  trackQueue(state, record);
  trackRelays(state, record);
  // Prompts typed in the terminal and their answers, for the chat (terminalTurns.js).
  terminalTurns.track(state.terminal, record);
  trackTyped(state, record);
  // Newer Claude Code writes a record of each call to the model as it makes it, but
  // after compacting in the middle of a turn holds the turn's own records back until
  // the turn ends, so an agent at work showed as idle. The calls are work in the turn;
  // they keep it from going quiet, and nothing more.
  if (record.type === 'api-request') { later(state, 'apiAt', record.timestamp); return; }
  const message = record.message;
  if (!message) return;
  // A local command typed in the terminal (/rate-limit-options, /model) and its output are not
  // the model at work, so they do not bring back a turn that ended on a usage limit. A command
  // that hands Claude a prompt opens its turn with that prompt.
  if (record.type === 'user' && typeof message.content === 'string' && NOT_A_PROMPT.test(message.content.trimStart())) return;
  // Nor are Claude Code's own notes (a caveat, a reminder) and a compaction's summary.
  if (note && state.lastError) return;
  // A prompt is activity too: a turn that has only just opened is in it.
  later(state, 'lastAt', record.timestamp);
  state.lastError = record.type === 'assistant' && record.isApiErrorMessage === true;
  // The last API errors, when and where, and where their turn was asked for, to tell how old a
  // failure is (workStopped below).
  if (state.lastError && !record.isSidechain && Date.parse(record.timestamp || '') > 0) state.errors = [...state.errors, {at: Date.parse(record.timestamp), pos, asked: state.asked}].slice(-50);
  // A new prompt starts a new turn, whoever sent it: an agent resumed from a
  // terminal or a channel plugin's session would otherwise report the whole
  // session's tools as "this turn".
  if (record.type === 'user' && typeof message.content === 'string'
      && !message.content.includes(TURN_CONTINUATION)) {
    state.tools = 0;
    state.running.clear();
  }
  countUsage(state, record);
  if (!Array.isArray(message.content)) return;
  for (const block of message.content) {
    if (block.type === 'tool_use') {
      // Answering the web user ends the turn; the next one starts from zero.
      if (block.name === 'mcp__executive__reply') { state.tools = 0; state.running.clear(); state.note = null; }
      else {
        state.tools += 1;
        // A subagent working in the foreground is named by what it was sent to do.
        const detail = SUBAGENT_TOOLS.has(block.name) && typeof block.input?.description === 'string' ? block.input.description : null;
        // A command is named by what the agent said it does, or else by itself, in
        // case it goes on in the background.
        const said = block.name === 'Bash' ? (typeof block.input?.description === 'string' && block.input.description.trim() ? block.input.description : String(block.input?.command || '')) : '';
        state.running.set(block.id, {name: block.name, detail, at: record.timestamp || null, ...(said ? {command: said.replace(/\s+/g, ' ').trim().slice(0, 80)} : {})});
      }
    } else if (block.type === 'tool_result') state.running.delete(block.tool_use_id);
    // What the agent last wrote in its terminal between tools, which the page shows
    // in the typing bubble ("checking the list first") rather than only that it is
    // thinking. A reply to the
    // page clears it; that is already in the chat.
    else if (block.type === 'text' && record.type === 'assistant' && typeof block.text === 'string' && block.text.trim()) state.note = block.text.replace(/\s+/g, ' ').trim();
  }
  later(state, 'lastAt', record.timestamp);
}
// Activity only moves forward: the summary a compaction writes carries the time of an
// earlier message, and taken as the latest it made a turn in progress look long quiet.
function later(state, key, timestamp) {
  if (timestamp && !(Date.parse(timestamp) <= Date.parse(state[key] || 0))) state[key] = timestamp;
}

// Messages between agents' sessions: one that
// arrived, from Claude Code's cross-session channel, and one this session sent with
// SendMessage to another session. An arrival is queued first when the session is
// busy (its text only) and handed over later, as a prompt or a queued command that
// Claude Code marks as from a peer with the message's id; only a handed one is the
// agent's to answer. Text that merely contains the tag (a web message, a file, a
// subagent's report) is never one: only a queued prompt that starts with it, or a
// record Claude Code itself marked.
const RELAY = /^\s*<cross-session-message\s+([^>]*)>([\s\S]*?)<\/cross-session-message>/;
const RELAY_KEEP = 200;
const attr = (attrs, name) => (attrs.match(new RegExp('(?:^|\\s)' + name + '="([^"]*)"')) || [])[1] || '';
const relayHash = (from, body) => require('node:crypto').createHash('sha256').update(from + '\n' + body.trim()).digest('hex').slice(0, 32);
function keepRelay(state, key, entry) {
  if (state.relays.has(key)) return;
  state.relays.set(key, entry);
  if (state.relays.size > RELAY_KEEP) state.relays.delete(state.relays.keys().next().value);
}
function trackRelays(state, record) {
  const at = record.timestamp || null;
  // Queued: shown now, answered once it is handed over. Each queueing is its own
  // message, even with the same words as an earlier one.
  if (record.type === 'queue-operation' && record.operation === 'enqueue' && typeof record.content === 'string') {
    const m = RELAY.exec(record.content);
    if (m) {
      const from = attr(m[1], 'from').slice(0, 300), body = m[2].trim(), hash = relayHash(from, body);
      keepRelay(state, 'in:' + hash + ':' + at, {key: 'in:' + hash + ':' + at, hash, direction: 'in', from, name: attr(m[1], 'from-name').slice(0, 120), text: body.slice(0, 20000), at, handed: false});
    }
  }
  const origin = record.type === 'user' ? record.origin : record.type === 'attachment' && record.attachment?.type === 'queued_command' ? record.attachment.origin : null;
  if (origin?.kind === 'peer' && typeof origin.msg_id === 'string' && !state.relayIds.has(origin.msg_id)) {
    state.relayIds.add(origin.msg_id);
    if (state.relayIds.size > RELAY_KEEP * 2) state.relayIds.delete(state.relayIds.values().next().value);
    const from = String(origin.from || '').slice(0, 300), body = String(origin.body || '').trim(), hash = relayHash(from, body);
    const queued = [...state.relays.values()].find(r => r.direction === 'in' && !r.handed && r.hash === hash);
    if (queued) queued.handed = true;
    else keepRelay(state, 'in:' + origin.msg_id, {key: 'in:' + origin.msg_id, hash, direction: 'in', from, name: String(origin.name || '').slice(0, 120), text: body.slice(0, 20000), at, handed: true});
  }
  if (record.type === 'user' && Array.isArray(record.message?.content)) {
    for (const block of record.message.content) {
      // What SendMessage said about a send: one to another session names its address.
      if (block?.type === 'tool_result' && state.sends.has(block.tool_use_id)) {
        const use = state.sends.get(block.tool_use_id); state.sends.delete(block.tool_use_id);
        // The result comes as a string or as text blocks; read the text either way, so a
        // refusal ({"success":false,...}) is seen as one. A send with no message is only
        // an idle-notice subscription: nothing was said.
        const said = typeof block.content === 'string' ? block.content : Array.isArray(block.content) ? block.content.map(b => typeof b?.text === 'string' ? b.text : '').join('\n') : JSON.stringify(block.content || '');
        const address = (said.match(/\b(uds:[^\s;"'\\]+)/) || [])[1] || (String(use.to).startsWith('uds:') ? use.to : '');
        const other = address || /another Claude session|Remote Control session|cloud session|cross-session/i.test(said);
        if (other && String(use.message || '').trim() && !block.is_error && !/"success"\s*:\s*false/.test(said)) keepRelay(state, 'out:' + block.tool_use_id, {key: 'out:' + block.tool_use_id, direction: 'out', from: address.slice(0, 300), name: String(use.to || '').slice(0, 120), text: String(use.message || '').slice(0, 20000), at, handed: true});
      }
    }
  }
  if (record.type === 'assistant' && Array.isArray(record.message?.content)) {
    for (const block of record.message.content) if (block?.type === 'tool_use' && block.name === 'SendMessage' && block.input) state.sends.set(block.id, {to: block.input.to, message: block.input.message});
    if (state.sends.size > 50) state.sends.delete(state.sends.keys().next().value);
  }
}
// The relay timer asks every running agent every four seconds (syncAllRelays), and its
// first round after a restart read every far-behind transcript whole on the spot, with
// the whole service waiting. It reads as readCurrent does: null while a transcript is
// still being read in the background, and the round after it is done takes what
// arrived (each message is kept from relaySince on, not from when it was read). `now`
// reads it on the spot, for the checks that must see every message: a turn's end and a
// final reply.
// null is unknown: a transcript that cannot be found or read, or one
// whose read stopped short of its size, says nothing about what arrived, so a check that
// must see every message (a turn's end, a final reply's answered relays) must not take it as
// "no relay".
function relays(stateRoot, conversation, now = false) {
  const run = (conversation?.runs || []).at(-1);
  if (conversation?.mode !== 'claude' || !run) return [];
  const file = locate(path.join(stateRoot, 'workspaces', conversation.id, 'g' + run.number), run.sessionId);
  if (!file) return null;
  const state = now ? read(file) : readCurrent(file);
  if (!state || state === LATER || !state.whole) return null;
  return [...state.relays.values()];
}

const READ_SLICE = 16 * 1024 * 1024;
// Bytes read since the last slice: whole records go to absorb(), the cut-off tail
// waits for the next slice. Split on bytes, not characters: the tail may stop
// mid-record and even mid-codepoint, and decoding that would corrupt the next line.
// Each line is decoded on its own (a newline byte never falls inside a UTF-8 character).
// A line longer than LONG_LINE is skipped to its end, not held: an unended line keeps its
// pieces as they came (chunks) and is joined once, when it ends.
const LONG_LINE = 64 * 1024 * 1024;
function splitLines(p, bytes, each) {
  for (let start = 0;;) {
    const nl = bytes.indexOf(0x0a, start);
    if (nl < 0) {
      if (!p.skipping && start < bytes.length) { p.chunks.push(Buffer.from(bytes.subarray(start))); p.length += bytes.length - start; }
      if (!p.skipping && p.length > LONG_LINE) { p.chunks = []; p.length = 0; p.skipping = true; }
      return;
    }
    if (p.skipping || p.length + nl - start > LONG_LINE) p.skipping = false;
    else {
      const line = p.length ? Buffer.concat([...p.chunks, bytes.subarray(start, nl)]).toString('utf8') : bytes.toString('utf8', start, nl);
      if (line) each(line, nl + 1);
    }
    p.chunks = []; p.length = 0;
    start = nl + 1;
  }
}
function absorbSlice(state, bytes) {
  const at = state.offset;
  state.offset += bytes.length;
  splitLines(state.pending, bytes, (line, end) => {
    let record;
    try { record = JSON.parse(line); } catch { return; }
    absorb(state, record, at + end);
  });
}
function read(file) {
  let stat;
  try { stat = fs.statSync(file); } catch { readers.delete(file); return null; }
  let state = readers.get(file);
  // A shorter file is a different file: start over rather than read from the middle.
  if (!state || stat.size < state.offset) { state = blank(); readers.set(file, state); }
  if (stat.size > state.offset) {
    let fd;
    try {
      fd = fs.openSync(file, 'r');
      // In slices: a long session's transcript can pass 512 MB, more than one string
      // can hold, and decoding it whole threw, so after a restart such an agent showed
      // no turn and none of its subagents at work.
      while (state.offset < stat.size) {
        const length = Math.min(stat.size - state.offset, READ_SLICE);
        const buffer = Buffer.allocUnsafe(length);
        const read = fs.readSync(fd, buffer, 0, length, state.offset);
        if (read <= 0) break;
        absorbSlice(state, buffer.subarray(0, read));
      }
    } catch { state.whole = false; return state; }
    finally { if (fd !== undefined) try { fs.closeSync(fd); } catch {} }
  }
  // whole: this read reached the size it saw (relays).
  state.whole = state.offset >= stat.size;
  // Read to the end: earlier failed background reads no longer count (readSoon).
  if (state.whole) catchUpFailures.delete(file);
  return state;
}

// Opening an agent read every generation's transcript whole on the spot the first
// time after a restart: a gigabyte of transcripts took seconds, with the whole
// service waiting and the chat page empty. What the
// opened chat only shows (its cost, the progress line) reads a file that far behind
// in the background instead, in small slices between requests, and is not known
// until it is done; a little behind is still read on the spot.
const SOON_BYTES = 4 * 1024 * 1024;
// Small slices, a few files at a time across the server, the rest waiting in turn (first come,
// first read): a look at a session with a thousand subagents behind once started a thousand
// reads at once, seconds of stall and gigabytes held. A file waiting its
// turn counts as being read (catching).
const CATCH_UP_SLICE = Math.min(READ_SLICE, 1024 * 1024);
// The admin's subagent list (list) takes one of them, and the reads a person waits on (an opened
// chat, the Agents list, a heartbeat) go ahead of it.
const CATCH_UP_AT_ONCE = 3;
const catching = new Map();
let catchUpRunning = 0, catchUpListing = 0;
const catchUpWaiting = {now: [], list: []};
const catchUpNext = () => {
  for (;;) {
    if (catchUpRunning >= CATCH_UP_AT_ONCE) return;
    const turn = catchUpWaiting.now.shift() || (!catchUpListing ? catchUpWaiting.list.shift() : null);
    if (!turn) return;
    catchUpRunning++;
    if (turn.list) catchUpListing++;
    turn.go();
  }
};
const catchUpTurn = turn => new Promise(go => {
  turn.go = go;
  (turn.list ? catchUpWaiting.list : catchUpWaiting.now).push(turn);
  catchUpNext();
});
const catchUpDone = turn => { catchUpRunning--; if (turn.list) catchUpListing--; catchUpNext(); };
// A transcript that can be looked at but not opened or read (EACCES) would fail its
// background read at once every time, and the agent would count as in a turn for good.
// After CATCH_UP_TRIES failures in a row, spread over at least CATCH_UP_SPAN_MS (three of
// them can come within 60 ms, which says nothing about a passing hold-up), it is read on
// the spot as before, which takes what can be read and says nothing more about the rest.
// Any read that gets to the end, in the background or on the spot, clears the count, so
// a file readable again goes back to the background read when it falls far behind.
const CATCH_UP_TRIES = 3;
const CATCH_UP_SPAN_MS = 3000;
const catchUpFailures = new Map();
const givenUp = file => {
  const f = catchUpFailures.get(file);
  return !!f && f.count >= CATCH_UP_TRIES && Date.now() - f.since >= CATCH_UP_SPAN_MS;
};
// A file whose background read keeps failing (givenUp) is still read here on the spot, for the
// chat and the Agents list.
function readSoon(file) {
  let size;
  try { size = fs.statSync(file).size; } catch { return read(file); }
  const state = readers.get(file);
  const from = state && size >= state.offset ? state.offset : 0;
  if (size - from <= SOON_BYTES || givenUp(file) && !catching.has(file)) return read(file);
  catchUp(file);
  return null;
}
function catchUp(file) {
  if (catching.has(file)) return catching.get(file);
  const turn = {};
  const job = (async () => {
    let handle, failed = false;
    await catchUpTurn(turn);
    try {
      handle = await fs.promises.open(file, 'r');
      for (;;) {
        const {size} = await fs.promises.stat(file);
        let state = readers.get(file);
        if (!state || size < state.offset) { state = blank(); readers.set(file, state); }
        const at = state.offset;
        if (at >= size) break;
        const buffer = Buffer.allocUnsafe(Math.min(size - at, CATCH_UP_SLICE));
        const {bytesRead} = await handle.read(buffer, 0, buffer.length, at);
        if (bytesRead <= 0) break;
        // read() on the spot (the Agents list's poll) may have moved on meanwhile:
        // this slice is then stale, and the next one starts where it stopped.
        if (readers.get(file) !== state || state.offset !== at) continue;
        absorbSlice(state, buffer.subarray(0, bytesRead));
      }
    } catch { failed = true; } finally {
      if (handle) await handle.close().catch(() => {});
      catchUpDone(turn);
      catching.delete(file);
      if (!failed) catchUpFailures.delete(file);
      else {
        const f = catchUpFailures.get(file);
        if (f) f.count++;
        else catchUpFailures.set(file, {count: 1, since: Date.now()});
      }
    }
  })();
  catching.set(file, job);
  return job;
}
// The current run's transcript as the Agents list, the runner's heartbeat and the
// channel's poll ask for it: the first Agents list after a restart, with twenty agents
// running, read every one of their transcripts whole on the spot, seconds with the
// service waiting. Far behind, it is read in
// the background as above, and LATER says it is not known yet; each caller decides
// what that means for it (currentWork counts it as in a turn).
const LATER = Symbol('later');
function readCurrent(file) {
  const state = readSoon(file);
  return state === null && catching.has(file) ? LATER : state;
}

// A session imported from another directory keeps living in the project folder it
// was created in, so fall back to a scan, but remember the answer, including the
// absence of one, because this runs on every poll (several times a second across
// agents). Either answer is looked at again after a while; a file gone meanwhile
// reads as nothing (read() finds no file).
const located = new Map();
const LOOKUP_TTL_MS = 30000;
function locate(cwd, sessionId) {
  if (!sessionId) return null;
  const cached = located.get(sessionId);
  if (cached && cached.at > Date.now() - LOOKUP_TTL_MS) return cached.file;
  let file = path.join(PROJECTS, cwd.replace(/[^a-zA-Z0-9]/g, '-'), sessionId + '.jsonl');
  if (!fs.existsSync(file)) {
    file = null;
    try {
      for (const entry of fs.readdirSync(PROJECTS, {withFileTypes: true})) {
        if (!entry.isDirectory()) continue;
        const candidate = path.join(PROJECTS, entry.name, sessionId + '.jsonl');
        if (fs.existsSync(candidate)) { file = candidate; break; }
      }
    } catch {}
  }
  located.set(sessionId, {file, at: Date.now()});
  return file;
}

// Each generation's reader, by readSoon(): null when one is still being read.
function statesFor(stateRoot, conversation, runs = conversation.runs || []) {
  const out = [];
  for (const run of runs) {
    const cwd = path.join(stateRoot, 'workspaces', conversation.id, 'g' + run.number);
    const file = locate(cwd, run.sessionId);
    if (!file) continue;
    const state = readSoon(file);
    if (state) out.push({run, state});
    else if (catching.has(file)) return null;
  }
  return out;
}

// Totals across every generation of one agent. Tokens are exact: they are copied
// from the usage Claude Code recorded. The dollar figure is derived from them, and
// the subscription these agents run under does not charge it; it is the
// API-equivalent value of the work.
function usage(stateRoot, conversation) {
  if (!conversation || conversation.mode !== 'claude') return null;
  const states = statesFor(stateRoot, conversation);
  if (!states?.length) return null;
  const tokens = {input: 0, output: 0, cacheRead: 0, cacheWrite: 0, thinking: 0};
  const models = new Set();
  let costUSD = 0, turns = 0, unpriced = 0;
  const generations = [];
  for (const {run, state} of states) {
    for (const key of Object.keys(tokens)) tokens[key] += state.tokens[key];
    costUSD += state.costUSD;
    turns += state.turns;
    unpriced += state.unpriced;
    for (const model of state.models) models.add(model);
    generations.push({generation: run.number, turns: state.turns, costUSD: state.costUSD, tokens: {...state.tokens}});
  }
  const total = tokens.input + tokens.output + tokens.cacheRead + tokens.cacheWrite;
  return {tokens: {...tokens, total}, costUSD, turns, unpriced, models: [...models], generations};
}

// What the newest generation is doing right now: the tool it is waiting on, how
// many tools this answer has taken, and when the current one started.
function progress(stateRoot, conversation) {
  if (!conversation || conversation.mode !== 'claude') return null;
  // Only the newest generation is asked: the older ones were read for nothing.
  const states = statesFor(stateRoot, conversation, (conversation.runs || []).slice(-1));
  const current = states?.at(-1);
  if (!current || current.run !== (conversation.runs || []).at(-1)) return null;
  const state = current.state;
  const running = [...state.running.values()].at(-1) || null;
  const now = Date.now();
  const file = locate(path.join(stateRoot, 'workspaces', conversation.id, 'g' + current.run.number), current.run.sessionId);
  const background = backgroundHealth.annotate(liveBackground(state, now), file, now).map(({output, ...job}) => job);
  const turn = inTurn(state, now, current.run);
  const note = turn && state.note ? (state.note.length > NOTE_MAX ? state.note.slice(0, NOTE_MAX) + '…' : state.note) : null;
  return {tool: running?.name || null, detail: running?.detail || null, since: running?.at || null, tools: state.tools, at: state.lastAt, background, inTurn: turn,
    turnSince: turn ? state.turnSince || null : null, note};
}

function liveBackground(state, now = Date.now()) {
  return [...state.background.values()].filter(job => !(Date.parse(job.since) < now - BACKGROUND_MAX_MS));
}

// What the Agents list needs to know, reading only the current run's transcript:
// whether Claude is in a turn, and how many jobs it left running in the background
// (a subagent at work, and no spinner on the list); for the wrap-up check, how many
// of them are subagents and which are commands.
// While a transcript far behind is still being read (readCurrent), nothing is known:
// it counts as in a turn, with `catching`, so a busy agent never reads as idle and
// nothing that waits for quiet (pausing, restarting, reviving its channel, the
// wrap-up check) acts on it meanwhile. `now` reads it on the spot instead, for a
// turn's end, which needs the jobs it left running.
function currentWork(stateRoot, conversation, now = false) {
  const none = {inTurn: false, background: 0, subagents: 0, commands: [], lingering: []};
  const run = (conversation?.runs || []).at(-1);
  if (conversation?.mode !== 'claude' || !run) return none;
  const file = locate(path.join(stateRoot, 'workspaces', conversation.id, 'g' + run.number), run.sessionId);
  const state = !file ? null : now ? read(file) : readCurrent(file);
  if (state === LATER) return {...none, inTurn: true, catching: true};
  if (!state) return none;
  // A command found gone (backgroundHealth.js) is no longer work in the background.
  const jobs = backgroundHealth.annotate(liveBackground(state), file).filter(job => job.health !== 'gone');
  return {inTurn: inTurn(state, Date.now(), run), background: jobs.length, subagents: jobs.filter(j => j.kind === 'subagent').length,
    commands: jobs.filter(j => j.kind === 'command').map(({description, since}) => ({description, since})),
    lingering: jobs.filter(j => j.kind === 'subagent' && j.reported).map(({description, since, reportedAt}) => ({description, since, reportedAt}))};
}

// The session's file as locate() finds it, but a miss is not remembered: a mark taken before
// Claude has written its first line must not hide the file from every other reader for
// LOOKUP_TTL_MS (wrapUp's checks did not find their transcript).
function locateNow(cwd, sessionId) {
  const cached = located.get(sessionId);
  if (cached?.file && cached.at > Date.now() - LOOKUP_TTL_MS) return cached.file;
  const file = path.join(PROJECTS, cwd.replace(/[^a-zA-Z0-9]/g, '-'), sessionId + '.jsonl');
  return fs.existsSync(file) ? file : null;
}
// Where the session's transcript stands now: its session id and size, noted when a web message
// is handed to Claude, so a later restart can look for that message from there on.
const crypto = require('node:crypto');
function tailHash(file, at) {
  const n = Math.min(at, 4096);
  if (!n) return '';
  const fd = fs.openSync(file, 'r');
  try { const buf = Buffer.alloc(n); fs.readSync(fd, buf, 0, n, at - n); return crypto.createHash('sha256').update(buf).digest('hex').slice(0, 32); }
  finally { fs.closeSync(fd); }
}
// Whether the session's transcript exists anywhere under Claude Code's projects, not only at the
// exact path (a working folder under a symlink is written under its real path): not finding it at
// the exact path is not knowing that nothing was written.
function sessionFileExists(stateRoot, conversation) {
  const run = (conversation?.runs || []).at(-1);
  if (conversation?.mode !== 'claude' || !run) return false;
  // A miss remembered from an earlier look (before Claude wrote its first line) must not hide it.
  if (located.get(run.sessionId) && !located.get(run.sessionId).file) located.delete(run.sessionId);
  return !!locate(path.join(stateRoot, 'workspaces', conversation.id, 'g' + run.number), run.sessionId);
}
// `at`: a mark for an earlier place in the same file, such as its size when a hook ran.
function transcriptMark(stateRoot, conversation, at = null) {
  const run = (conversation?.runs || []).at(-1);
  if (conversation?.mode !== 'claude' || !run) return null;
  const file = locateNow(path.join(stateRoot, 'workspaces', conversation.id, 'g' + run.number), run.sessionId);
  if (!file) return null;
  // Its inode too: Claude Code can rewrite a transcript in place (its local clean-up), and an offset
  // into the old file says nothing about the new one.
  // And the last bytes before the mark, so a rewrite that keeps the inode is caught as well.
  try { const st = fs.statSync(file), size = at ?? st.size; return size > st.size ? null : {session: run.sessionId, at: size, ino: st.ino, tail: tailHash(file, size), t: Date.now()}; } catch { return null; }
}
// Whether a mark still says where in the current transcript it was taken: the same file, not
// rewritten since, in place or anew.
function markHolds(stateRoot, conversation, mark) {
  const run = (conversation?.runs || []).at(-1);
  if (!mark || !run || mark.session !== run.sessionId) return false;
  const file = locateNow(path.join(stateRoot, 'workspaces', conversation.id, 'g' + run.number), run.sessionId);
  try { const st = fs.statSync(file); return st.ino === mark.ino && mark.at <= st.size && tailHash(file, mark.at) === mark.tail; } catch { return false; }
}
// Which handed-over messages certainly never reached Claude (a
// restart left one that never reached Claude marked interrupted). Each is {id, mark} with the
// mark taken when it was handed over; it never arrived only when the same session's transcript
// is read from that mark to its end and holds no trace of its message_id (a prompt, a queued
// message, or Claude Code's own queue line). No mark, another session, a shorter file or a read
// that fails is not knowing, and not knowing is never "it did not arrive".
const UNRECEIVED_MAX = 64 * 1024 * 1024;
function unreceived(stateRoot, conversation, handed) {
  const out = new Set();
  const run = (conversation?.runs || []).at(-1);
  if (conversation?.mode !== 'claude' || !run || !handed?.length) return out;
  const known = handed.filter(h => /^[0-9a-f-]{36}$/.test(h.id) && h.mark && h.mark.session === run.sessionId && Number.isInteger(h.mark.at) && h.mark.at >= 0);
  if (!known.length) return out;
  const file = locateNow(path.join(stateRoot, 'workspaces', conversation.id, 'g' + run.number), run.sessionId);
  if (!file) return out;
  let text = '', size = 0;
  const from = Math.min(...known.map(h => h.mark.at));
  // Another session file in the same folder written since the first of them was handed over: a
  // /clear, /resume or /branch in the terminal moved Claude to it, where these may have arrived
  // (another folder's session is looked for below). Not knowing, so nothing goes back in line.
  const since = Math.min(...known.map(h => Number.isFinite(h.mark.t) ? h.mark.t : 0));
  try {
    const dir = path.dirname(file);
    for (const name of fs.readdirSync(dir)) {
      if (!name.endsWith('.jsonl') || path.join(dir, name) === file) continue;
      if (fs.statSync(path.join(dir, name)).mtimeMs >= since) return out;
    }
  } catch { return out; }
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const st = fs.fstatSync(fd); size = st.size;
      // Rewritten since a hand-over (another inode): not knowing.
      if (known.some(h => h.mark.ino !== undefined && h.mark.ino !== st.ino)) return out;
      if (size < from || size - from > UNRECEIVED_MAX) return out;
      // Or rewritten in place: what stood before a mark is no longer there.
      if (known.some(h => typeof h.mark.tail === 'string' && h.mark.at <= size && tailHash(file, h.mark.at) !== h.mark.tail)) return out;
      const buf = Buffer.alloc(size - from); fs.readSync(fd, buf, 0, buf.length, from); text = buf.toString('utf8');
    } finally { fs.closeSync(fd); }
  } catch { return out; }
  // A message id is a UUID: read from the earliest mark on, it is found only where it arrived, as
  // the message_id of a channel tag (in the JSON line, its quotes escaped). A bare id is not enough:
  // a Stop hook's reminder or a later reply_to names a message that never came.
  const arrived = (t, id) => t.includes('message_id=\\"' + id + '\\"') || t.includes('message_id="' + id + '"');
  const missing = known.filter(h => !arrived(text, h.id)).map(h => h.id);
  if (!missing.length) return out;
  // Claude may have moved to another folder's session: /resume takes up in place any session of
  // a folder in the same git repository (agent workspaces sit inside one), and writes there from
  // then on. Every other transcript written since the hand-over is
  // read back to that moment; an id found anywhere arrived, and one that cannot be read is not
  // knowing.
  const elsewhere = writtenSince(since, file);
  if (elsewhere === null) return out;
  for (const id of missing) if (!elsewhere.some(t => arrived(t, id))) out.add(id);
  return out;
}
// The part of every transcript other than `own` written since `since` (ms), read back from its end
// record by record until one is older; null when that cannot be known (a file that cannot be read,
// records without a time, or more than UNRECEIVED_MAX in all).
function writtenSince(since, own) {
  const out = [];
  let total = 0;
  try {
    for (const entry of fs.readdirSync(PROJECTS, {withFileTypes: true})) {
      if (!entry.isDirectory()) continue;
      const dir = path.join(PROJECTS, entry.name);
      for (const name of fs.readdirSync(dir)) {
        if (!name.endsWith('.jsonl')) continue;
        const f = path.join(dir, name);
        if (f === own) continue;
        const st = fs.statSync(f);
        if (st.mtimeMs < since) continue;
        const part = tailSince(f, st.size, since, UNRECEIVED_MAX - total);
        if (part === null) return null;
        total += Buffer.byteLength(part);
        out.push(part);
      }
    }
  } catch { return null; }
  return out;
}
const TAIL_CHUNK = 1024 * 1024;
// Records are not written strictly in time order (a queued prompt's own time can be minutes behind
// the record before it), so reading stops only at one older than the hand-over by a margin.
const TAIL_MARGIN_MS = 15 * 60 * 1000;
function tailSince(file, size, since, budget) {
  const fd = fs.openSync(file, 'r');
  try {
    let pos = size;
    const parts = [];
    while (pos > 0) {
      const n = Math.min(TAIL_CHUNK, pos);
      if (size - pos + n > budget) return null;
      pos -= n;
      const buf = Buffer.alloc(n); fs.readSync(fd, buf, 0, n, pos);
      const chunk = buf.toString('latin1');
      parts.unshift(chunk);
      // The first whole record in this chunk: older than the hand-over (less the margin) means
      // everything after it has been read.
      const lines = chunk.split('\n');
      let older = false;
      for (let i = pos > 0 ? 1 : 0; i < lines.length; i++) {
        const t = /^\{"[^\n]*?"timestamp"\s*:\s*"([^"]+)"/.exec(lines[i]);
        if (!t) continue;
        const at = Date.parse(t[1]);
        older = Number.isFinite(at) && at < since - TAIL_MARGIN_MS;
        break;
      }
      if (older) break;
    }
    return parts.join('');
  } finally { fs.closeSync(fd); }
}

// Whether the session has finished a turn since `since` (ms) and is not in one now: a
// start-up turn that ended without the ready handshake (an agent told to translate
// everything translated the start-up prompt).
function turnEndedSince(stateRoot, conversation, since) {
  const run = (conversation?.runs || []).at(-1);
  if (conversation?.mode !== 'claude' || !run) return false;
  const file = locate(path.join(stateRoot, 'workspaces', conversation.id, 'g' + run.number), run.sessionId);
  const state = file ? readCurrent(file) : null;
  return !!state && state !== LATER && !inTurn(state) && Date.parse(state.turnEndedAt || 0) > since;
}

// When the usage limit that last stopped the current run resets: {at, seen} in ms.
function quotaReset(stateRoot, conversation) {
  const run = (conversation?.runs || []).at(-1);
  if (conversation?.mode !== 'claude' || !run) return null;
  const file = locate(path.join(stateRoot, 'workspaces', conversation.id, 'g' + run.number), run.sessionId);
  const state = file ? read(file) : null;
  return state?.quotaReset || null;
}

// Web messages the current run's Claude still holds for a turn to come, and every
// one it was ever handed; null when there is no transcript to ask.
// soon: for a page's view, not read on the spot when far behind (readSoon): null until it is.
function waiting(stateRoot, conversation, soon = false) {
  const run = (conversation?.runs || []).at(-1);
  if (conversation?.mode !== 'claude' || !run) return null;
  const file = locate(path.join(stateRoot, 'workspaces', conversation.id, 'g' + run.number), run.sessionId);
  const state = file ? (soon ? readSoon(file) : read(file)) : null;
  return state ? {queued: new Set(state.queue.filter(Boolean)), handed: state.enqueued} : null;
}

// ---------------------------------------------------------------------------
// One turn, in full: what the model was given, what it did, what it sent back.
//
// The boundaries are exact rather than guessed. A turn opens with the user record
// the channel delivered (literally `<channel source="executive" message_id="…">`
// wrapping the text), and everything up to the next such record belongs to it,
// including the `mcp__executive__reply` whose message_id is the same, and whatever
// the model wrote after replying. So a bubble in the web UI and its transcript
// segment are matched by id.
const CHANNEL_OPEN = /^<channel\s+source="executive"\s+message_id="([0-9a-f-]{36})"/;
// The owner's message CC Agent pasted into a busy agent's terminal (agentStore
// pasteIntoTerminal): Claude Code wraps a paste as <pasted_content id="…">…</pasted_content
// id="…">. Only around an executive channel tag is it taken off, so the message is read as the
// channel one it is.
const PASTED_CHANNEL = /^<pasted_content id="([\w-]{1,32})">\n?(<channel\s+source="executive"\s[\s\S]*?)\n?<\/pasted_content id="\1">\s*$/;
const unpasted = text => typeof text === 'string' ? (PASTED_CHANNEL.exec(text)?.[2] ?? text) : text;
const MAX_TEXT = 20000;      // per block
const MAX_RECORDS = 400;     // per turn
const MAX_FILE = 64 * 1024 * 1024;
const TAIL = 32 * 1024 * 1024;

const clip = value => {
  const text = typeof value === 'string' ? value : JSON.stringify(value, null, 1) ?? '';
  if (text.length <= MAX_TEXT) return {text};
  // The head, the true tail and how long it was, marked as cut.
  // By code unit: a long text is never split into an array of characters.
  const keep = Math.floor(MAX_TEXT * 0.75), last = Math.floor(MAX_TEXT / 4);
  const head = text.slice(0, keep).replace(/[\uD800-\uDBFF]$/, ''), tail = text.slice(-last).replace(/^[\uDC00-\uDFFF]/, '');
  return {text: head + `\n… [${text.length - keep - last} characters cut] …\n` + tail, clipped: text.length};
};

// A message that arrives while Claude is still working is not a prompt of its own:
// Claude Code queues it and records it as an attachment (every bubble after such a message had "no transcript record").
function queuedPrompt(record) {
  return record?.type === 'attachment' && record.attachment?.type === 'queued_command' && typeof record.attachment.prompt === 'string'
    ? unpasted(record.attachment.prompt) : null;
}
function channelId(record) {
  const content = record?.message?.content;
  const text = typeof content === 'string' ? unpasted(content) : queuedPrompt(record);
  return typeof text === 'string' ? (CHANNEL_OPEN.exec(text)?.[1] || null) : null;
}

function project(record) {
  const message = record.message;
  const blocks = [];
  if (typeof message.content === 'string') blocks.push({type: 'text', ...clip(message.content)});
  else if (Array.isArray(message.content)) for (const block of message.content) {
    if (block.type === 'text') blocks.push({type: 'text', ...clip(block.text)});
    else if (block.type === 'thinking') blocks.push({type: 'thinking', ...clip(block.thinking || block.text)});
    else if (block.type === 'tool_use') blocks.push({type: 'tool_use', name: block.name, ...clip(block.input)});
    else if (block.type === 'tool_result') blocks.push({type: 'tool_result', isError: !!block.is_error, ...clip(block.content)});
    else blocks.push({type: block.type});
  }
  if (!blocks.length) return null;
  return {
    role: record.type === 'assistant' ? 'assistant' : 'user',
    at: record.timestamp || null,
    model: message.model || null,
    sidechain: !!record.isSidechain,
    usage: message.usage ? {
      input: message.usage.input_tokens || 0,
      output: message.usage.output_tokens || 0,
      cacheRead: message.usage.cache_read_input_tokens || 0,
      cacheWrite: message.usage.cache_creation_input_tokens || 0,
      thinking: message.usage.output_tokens_details?.thinking_tokens || 0,
    } : null,
    blocks,
  };
}

function readAll(file) {
  const stat = fs.statSync(file);
  if (stat.size <= MAX_FILE) return {text: fs.readFileSync(file, 'utf8'), partial: false};
  // A transcript this large is not expected; read the tail, where a turn the user
  // can still click almost certainly lives, and say the file was not read whole.
  const fd = fs.openSync(file, 'r');
  try {
    const buffer = Buffer.allocUnsafe(TAIL);
    const read = fs.readSync(fd, buffer, 0, TAIL, stat.size - TAIL);
    const chunk = buffer.subarray(0, read);
    const start = chunk.indexOf(0x0a);
    return {text: chunk.subarray(start + 1).toString('utf8'), partial: true};
  } finally { fs.closeSync(fd); }
}

// Whether the agent did anything but read and talk since a moment: a tool that can
// change something, in its current session. What the wrap-up check goes by: a question answered from what it read leaves nothing
// to commit or write down. Bash counts, read-only or not: nobody can tell from here.
const IDLE_TOOLS = new Set(['Read', 'Grep', 'Glob', 'ToolSearch', 'WebSearch', 'WebFetch', 'TodoWrite', 'ListAgents', 'AskUserQuestion', 'LSP', 'ListMcpResourcesTool', 'ReadMcpResourceTool', 'ReadMcpResourceDirTool', 'Skill', 'TaskCreate', 'TaskUpdate', 'TaskList', 'TaskGet', 'TaskOutput', 'EnterPlanMode', 'ExitPlanMode']);
function workedSince(stateRoot, conversation, since) {
  if (!conversation || conversation.mode !== 'claude') return false;
  const run = (conversation.runs || []).find(r => r.number === conversation.generation) || (conversation.runs || []).at(-1);
  if (!run) return false;
  const file = locate(path.join(stateRoot, 'workspaces', conversation.id, 'g' + run.number), run.sessionId);
  if (!file) return false;
  let source;
  try { source = readAll(file); } catch { return false; }
  for (const line of source.text.split('\n')) {
    if (!line || !line.includes('"tool_use"')) continue;
    let record;
    try { record = JSON.parse(line); } catch { continue; }
    if (record.type !== 'assistant' || record.isSidechain || !(Date.parse(record.timestamp) >= since)) continue;
    const content = Array.isArray(record.message?.content) ? record.message.content : [];
    if (content.some(b => b?.type === 'tool_use' && typeof b.name === 'string' && !IDLE_TOOLS.has(b.name) && !b.name.startsWith('mcp__executive__'))) return true;
  }
  return false;
}

function segment(stateRoot, conversation, messageId) {
  if (!conversation || conversation.mode !== 'claude') return null;
  const message = (conversation.messages || []).find(m => m.id === messageId);
  if (!message) return null;
  // Either bubble of an exchange points at the same turn: the assistant's reply
  // records which user message it answered.
  const turnId = message.role === 'assistant' ? message.inReplyTo : message.role === 'user' ? message.id : null;
  if (!turnId) return null;
  const run = (conversation.runs || []).find(r => r.number === message.generation) || (conversation.runs || []).at(-1);
  if (!run) return null;
  const file = locate(path.join(stateRoot, 'workspaces', conversation.id, 'g' + run.number), run.sessionId);
  if (!file) return null;

  let source;
  try { source = readAll(file); } catch { return null; }
  const records = [];
  const totals = {counted: new Map(), tokens: {input: 0, output: 0, cacheRead: 0, cacheWrite: 0, thinking: 0}, costUSD: 0, unpriced: 0, turns: 0};
  let tools = 0, inside = false, answered = false, truncated = false, from = null, to = null;
  for (const line of source.text.split('\n')) {
    if (!line) continue;
    let record;
    try { record = JSON.parse(line); } catch { continue; }
    const opens = channelId(record);
    // The turn runs until the next message once this one is answered. Before its
    // answer, messages that arrive mid-turn are part of the work that led to it.
    if (opens) { if (inside && answered) break; if (!inside) { if (opens !== turnId) continue; inside = true; } }
    if (!inside) continue;
    const queued = queuedPrompt(record);
    if (queued) {
      const view = {role: 'user', at: record.timestamp || null, model: null, sidechain: false, usage: null, blocks: [{type: 'text', ...clip(queued)}]};
      if (records.length >= MAX_RECORDS) truncated = true; else { if (view.at) { from = from || view.at; to = view.at; } records.push(view); }
      continue;
    }
    if (record.type !== 'user' && record.type !== 'assistant') continue;
    const replies = Array.isArray(record.message?.content) ? record.message.content.filter(b => b?.type === 'tool_use' && b.name === 'mcp__executive__reply').map(b => b.input?.message_id) : [];
    // Answered, what comes with a reply to another message is that message's.
    if (answered && replies.some(id => id !== turnId)) break;
    if (replies.includes(turnId)) answered = true;
    countUsage(totals, record);
    const view = project(record);
    if (!view) continue;
    for (const block of view.blocks) if (block.type === 'tool_use' && block.name !== 'mcp__executive__reply') tools += 1;
    if (records.length >= MAX_RECORDS) { truncated = true; continue; }
    if (view.at) { from = from || view.at; to = view.at; }
    records.push(view);
  }
  if (!records.length) return null;
  return {messageId, turnId, generation: run.number, from, to, tokens: totals.tokens, costUSD: totals.costUSD, turns: totals.turns, unpriced: totals.unpriced, tools, records, truncated, partialFile: source.partial};
}

// Turns this conversation never saw. An agent resumed from a session the owner
// ran elsewhere (their terminal, a channel plugin's session) carries that history in the same
// transcript, while the conversation page only holds what the web channel sent.
// Read-only and additive: every turn carries the record's own id, so importing
// twice adds nothing the second time.
//
// A web turn is recognised by the channel marker the executive server writes into
// the prompt. The marker is not always at the start (a changed profile is
// prepended to it), so it is matched anywhere in the text.
const WEB_TURN = /<channel\s+source="executive"\s+message_id="[0-9a-f-]{36}"/;
const CHANNEL_WRAPPER = /^<channel\b[^>]*>\s*([\s\S]*?)\s*<\/channel>\s*$/;
const SYSTEM_BLOCK = /<system-reminder>[\s\S]*?<\/system-reminder>/g;
// What a channel session actually showed its reader is the text it sent through
// the channel's reply tool, not the notes it left in the terminal.
const REPLY_TOOL = /__reply$/;
// Claude Code's own scaffolding: the runner's opening instruction, the profile
// header, hook feedback, background-task notices and the wrappers around locally
// run commands are not conversation. A channel prompt is marked isMeta as well,
// so the marker has to be the content, never the flag.
const NOT_CONVERSATION = [
  'Initialize this private web session',
  'Agent profile supplied by this conversation owner',
  'Stop hook feedback:',
  '<task-notification>',
  '<local-command-',
  '<command-name>',
  '<command-message>',
  'Caveat: The messages below were generated',
  '[Request interrupted',
];
// Notes recognised only where they begin, so an owner quoting one is still heard:
// Claude Code's nudge when a turn ended without visible text, as the start-up turn
// does, came in as the owner's words.
const NOTE_OPENINGS = ['[Your previous response had no visible output'];
// The runner's opening instruction starts an exchange of its own: whatever follows
// it until the next real prompt is start-up, not an answer to the turn before.
const RUNNER_START = 'Initialize this private web session';
// Claude Code flags its own notes to the model isMeta: hook feedback, image sizes,
// the no-visible-output nudge, a usage limit reset, another session's message. A
// channel prompt is flagged too, and it is the only one that is someone's words.
const CHANNEL_PROMPT = /^\s*<channel\b/;
// A web reply is already a bubble on this page, under the web message it answers.
const WEB_REPLY = /^mcp__executive__reply$/;
// CC Agent's own notice into a running turn, such as a scope report's question
// (message_id report-<id>, sender automatic): an executive channel prompt without a
// web message's id, never someone's words. The same question put before the next web
// message is not part of what was asked either.
// Only the notice's own block goes: a record Claude Code merged with what came in after
// it keeps the rest.
const EXECUTIVE_NOTICE = /^\s*<channel\s+source="executive"(?![^>]*\smessage_id="[0-9a-f-]{36}")(?:\s[^>]*)?>[\s\S]*?<\/channel>\s*/;
// Its question about a scope report, in each wording (agentStore askText), and its note to a
// full-access agent about a refused prompt (agentStore promptText).
const REPORT_ASK = /^\[CC Agent: [\s\S]*? (?:refused as outside this agent's scope|refused \(outside this agent's scope, or by Claude Code's auto-mode safety check\)|blocked by Claude Code's auto-mode safety check) [\s\S]*?This note is from CC Agent, not the owner, and needs no reply\.\]\s*/;
const PROMPT_NOTE = /^\[CC Agent: a permission prompt for [\s\S]*? was refused: CC Agent refuses every prompt\.[\s\S]*?This note is from CC Agent, not the owner, and needs no reply\.\]\s*/;
// CC Agent's note when a start-up did not finish (agentStore STARTUP_REMINDER), which a
// report's question could follow.
const STARTUP_NOTE = /^\[CC Agent: your start-up did not finish\.[\s\S]*?this note is from CC Agent, not the owner\.\]\s*/;
// CC Agent's notes at the start of what was asked, however many and in whichever order.
function withoutNotes(text) {
  let rest = text, before;
  do { before = rest; rest = rest.replace(STARTUP_NOTE, '').replace(REPORT_ASK, '').replace(PROMPT_NOTE, ''); } while (rest !== before);
  return rest;
}
const MAX_IMPORT = 1000;

function readableText(value) {
  const wrapped = CHANNEL_WRAPPER.exec(value);
  const inner = wrapped ? wrapped[1] : value;
  const text = inner.replace(SYSTEM_BLOCK, '').trim();
  return text.length > MAX_TEXT ? text.slice(0, MAX_TEXT) : text;
}

function assistantText(record) {
  const content = record.message?.content;
  if (typeof content === 'string') return readableText(content);
  if (!Array.isArray(content)) return '';
  const parts = content.filter(b => b?.type === 'text' && typeof b.text === 'string').map(b => b.text);
  return parts.length ? readableText(parts.join('\n')) : '';
}

// skipped, when given, collects the records read and found not to be conversation,
// so turns imported before the importer knew better can be taken back out.
// A web exchange is left out only when this page already has that message: a
// session copied to another agent, or a page that lost bubbles, gets its web turns
// back too (a copied session brought in nothing).
const WEB_MESSAGE_ID = /<channel\s+source="executive"\s+message_id="([0-9a-f-]{36})"/;
const PROFILE_PREFIX = '\n\nUser message:\n';
function history(stateRoot, conversation, skipped = new Set()) {
  if (!conversation || conversation.mode !== 'claude') return [];
  const onPage = new Set((conversation.messages || []).map(m => m.id));
  const turns = [];
  for (const run of conversation.runs || []) {
    const file = locate(path.join(stateRoot, 'workspaces', conversation.id, 'g' + run.number), run.sessionId);
    if (!file) continue;
    // Read whole, however large: importing is asked for by hand, and the tail alone
    // would leave out a large session's earlier turns.
    let source;
    try { source = {text: fs.readFileSync(file, 'utf8')}; } catch { continue; }
    // Only exchanges that began outside this page are taken: a web prompt and its
    // answer are already bubbles here, under their own message ids.
    // startup: between the runner's instruction and the next prompt, where what the
    // agent writes is its start-up notes.
    // A reply the tool refused never reached the page (a call without final, then
    // sent again with it, came in twice).
    const failed = new Set();
    for (const line of source.text.split('\n')) {
      if (!line.includes('"is_error":true')) continue;
      try { for (const b of JSON.parse(line).message?.content || []) if (b?.type === 'tool_result' && b.is_error) failed.add(b.tool_use_id); } catch {}
    }
    const refused = new Map();
    let active = false, answered = false, trailing = null, startup = false;
    // An exchange that never went through a reply tool (a plain terminal session)
    // is answered by its closing prose, not by every note along the way.
    const close = () => { if (active && !answered && trailing) turns.push(trailing); trailing = null; answered = false; };
    for (const line of source.text.split('\n')) {
      if (!line) continue;
      let record;
      try { record = JSON.parse(line); } catch { continue; }
      if (!record || record.isSidechain || typeof record.uuid !== 'string') continue;
      if (record.type === 'user') {
        if (typeof record.message?.content !== 'string') continue;   // tool results and other structured turns
        // First: a compaction summary retells earlier turns, web markers included,
        // and must not end the exchange it happened in.
        if (record.isCompactSummary) continue;
        // CC Agent's own notice into the turn: left out within the exchange it came into,
        // which goes on as before; only its own text when more follows in the record.
        let content = unpasted(record.message.content), notice = false;
        while (EXECUTIVE_NOTICE.test(content)) { content = content.replace(EXECUTIVE_NOTICE, ''); notice = true; }
        if (notice && !content.trim()) { skipped.add(record.uuid); continue; }
        if (WEB_TURN.test(content)) {
          const id = WEB_MESSAGE_ID.exec(content)[1];
          close(); startup = false;
          if (onPage.has(id)) { active = false; continue; }
          const at = content.lastIndexOf(PROFILE_PREFIX);
          // The profile header sits inside the channel wrapper or before it.
          const rest = at >= 0 ? content.slice(at + PROFILE_PREFIX.length) : content;
          const text = withoutNotes(readableText(CHANNEL_PROMPT.test(rest) ? rest : rest.replace(/\s*<\/channel>\s*$/, '')));
          if (!text) { active = false; continue; }
          active = true;
          turns.push({sourceUuid: record.uuid, role: 'user', text, at: record.timestamp || null, generation: run.number});
          continue;
        }
        if (content.trimStart().startsWith(RUNNER_START)) { close(); active = false; startup = true; skipped.add(record.uuid); continue; }
        if ((record.isMeta && !CHANNEL_PROMPT.test(content)) || NOT_CONVERSATION.some(marker => content.includes(marker))
          || NOTE_OPENINGS.some(opening => content.trimStart().startsWith(opening))) { skipped.add(record.uuid); continue; }
        const text = readableText(content);
        if (!text) continue;
        close();
        active = true;
        startup = false;
        turns.push({sourceUuid: record.uuid, role: 'user', text, at: record.timestamp || null, generation: run.number});
      } else if (record.type === 'assistant' && !active) {
        if (startup) skipped.add(record.uuid);
      } else if (record.type === 'assistant') {
        const content = record.message?.content;
        if (Array.isArray(content)) content.forEach((block, index) => {
          if (block?.type !== 'tool_use' || !REPLY_TOOL.test(block.name || '')) return;
          // Left out; an earlier import of it goes only once the same words were sent.
          if (failed.has(block.id)) { const t = readableText(String(block.input?.text || '')); refused.set(t, [...(refused.get(t) || []), record.uuid + ':' + index]); return; }
          const sent = typeof block.input?.text === 'string' ? readableText(block.input.text) : '';
          if (!sent) return;
          // Answered, and the answer is on the page already: a question typed in the
          // terminal and answered in the web chat brings in only the question.
          // Marked by its own block, so another reply in the same record stays.
          for (const key of refused.get(sent) || []) skipped.add(key);
          if (WEB_REPLY.test(block.name) && (typeof block.input?.message_id !== 'string' || onPage.has(block.input.message_id))) { answered = true; trailing = null; skipped.add(record.uuid + ':' + index); return; }
          turns.push({sourceUuid: record.uuid + ':' + index, role: 'assistant', text: sent, at: record.timestamp || null, generation: run.number});
          answered = true;
          trailing = null;
        });
        const text = assistantText(record);
        if (text && !answered) trailing = {sourceUuid: record.uuid, role: 'assistant', text, at: record.timestamp || null, generation: run.number};
      }
    }
    close();
  }
  return turns.slice(-MAX_IMPORT);
}

// The prompts typed in the current run's terminal and the answers to them, as
// terminalTurns.track kept them, oldest first (agentStore.mirrorTerminal), with the run's
// number. Only the active run's own transcript, located by its workspace and session.
function currentRun(stateRoot, conversation) {
  if (conversation?.mode !== 'claude') return null;
  const run = (conversation.runs || []).at(-1);
  if (!run) return null;
  // Looked up without remembering an absence: this runs from the heartbeat, before a new
  // session has written its transcript, and a remembered "none" would hide it from every
  // other reader for LOOKUP_TTL_MS. A session kept in another project folder is found once
  // another reader has located it.
  const cwd = path.join(stateRoot, 'workspaces', conversation.id, 'g' + run.number);
  const own = path.join(PROJECTS, cwd.replace(/[^a-zA-Z0-9]/g, '-'), run.sessionId + '.jsonl');
  const file = fs.existsSync(own) ? own : located.get(run.sessionId)?.file || null;
  const state = file ? readCurrent(file) : null;
  if (state === LATER) return LATER;
  return state ? {run, state, file, own: file === own} : null;
}
// Nothing while the transcript is still being read: the mirror takes them next time.
function terminalEvents(stateRoot, conversation) {
  const r = currentRun(stateRoot, conversation);
  return r && r !== LATER ? {generation: r.run.number, events: r.state.terminal.events} : null;
}
// A failure is known by {at, mark}: when its StopFailure hook reached CC Agent, and how long the
// transcript was as that hook ran (channel/hook.mjs), when known. The hook runs as the turn fails, but
// may be late, and the turn's own records can come later still. So the mark is the better bound on
// what came before the failure: a record past it was written after.
// Whether an error's record can be that failure's own: one of before the hook came, however late it
// and its prompt were written, or one written before the hook ran or in the very turn it ran in.
const ownError = (state, failure, e) => e.at <= failure.at || placed(state, failure.mark) && (e.pos <= failure.mark || !!e.asked && e.asked <= failure.mark);
// Whether a person took the agent over after a turn that failed, and that is over: 'yes', 'maybe',
// 'unsure' or null. Three things do: work given at the terminal, a message of the chat (`taken` says
// which ids are one), each interrupted or finished, and a stop pressed in the chat (`stopped`:
// {at, pos}, pos when known), which leaves no record when the turn had already failed. Told by what
// Claude Code wrote: a prompt given after the failure, and what ended it. An Escape that only closed a
// menu writes neither, and the end of earlier work, or of the failed work itself, is not one.
// What came after the hook is 'yes'. The hook can also come after that work was written, or after
// it was over: the work is then later than the last error up to the hook. That looks the same as
// a newer turn's failure whose own records are not written yet, so it is 'maybe': once they are,
// their error is later than the work, and the answer is null. `handedAt` is given (0 for none) once
// the first wait for them is over: a message handed over since the work's end, with nothing asked
// after it in the transcript, is the turn that failed, whose records never came. And when a turn after
// the work or the stop may be the one that failed, it is then 'unsure': the failure can be shown,
// but no earlier limit's reset taken for its own.
// Null while the transcript is still being read.
const HOW_OLD = [null, 'maybe', 'unsure', 'yes'];
function workStopped(stateRoot, conversation, failure, {handedAt = null, stopped = null, taken = () => false} = {}) {
  const r = currentRun(stateRoot, conversation), state = r && r !== LATER ? r.state : null;
  if (!state || !(failure.at > 0)) return null;
  const last = Math.max(0, ...state.errors.filter(e => ownError(state, failure, e)).map(e => e.at)), marked = placed(state, failure.mark);
  const old = over => {
    if (!over) return null;
    if (over.given > failure.at || marked && over.pos > failure.mark) return 'yes';
    // Under way as the hook ran, and finished since: it is not what failed.
    if (marked && over.done && over.end > failure.mark) return 'yes';
    // With no error to tell by, a stop still holds.
    if (last ? over.given <= last : !over.stop) return null;
    if (handedAt === null) return 'maybe';
    if (handedAt >= over.at && !over.asked) return null;
    return over.stop ? (over.asked ? 'unsure' : 'maybe') : over.done && (over.asked || marked) ? 'unsure' : 'maybe';
  };
  const all = [old(state.workOver), old(state.chatOver && taken(state.chatOver.id) ? state.chatOver : null),
    old(stopped && {given: stopped.at, at: stopped.at, pos: stopped.pos ?? 0, end: 0, done: false, asked: state.askedAt > stopped.at, stop: true})];
  return HOW_OLD[Math.max(...all.map(x => HOW_OLD.indexOf(x)))];
}
// Whether a turn asked for past `mark` ended on an error in the time after `after` and up to `until`.
function failedBetween(stateRoot, conversation, {mark, after, until}) {
  const r = currentRun(stateRoot, conversation), state = r && r !== LATER ? r.state : null;
  return !!state && placed(state, mark) && state.errors.some(e => e.asked > mark && e.at > after && e.at <= until);
}
// When the turn was interrupted in the terminal and Claude Code now sits at its input line, or 0:
// nothing asked since, no tool running, and nothing handed over still waiting to be taken up.
function stoppedAtPrompt(stateRoot, conversation) {
  const r = currentRun(stateRoot, conversation), state = r && r !== LATER ? r.state : null;
  return state?.stopped && !state.turnOpen && state.stopped.pos > state.asked && !state.running.size && !state.queue.length ? state.stopped.at : 0;
}
// Whether anything was asked in the transcript after that time.
function askedSince(stateRoot, conversation, at) {
  const r = currentRun(stateRoot, conversation);
  return !!r && r !== LATER && r.state.askedAt > at;
}
// Whether the turn under way, or the last one, is the runner's own start-up turn.
function inStartup(stateRoot, conversation) {
  const r = currentRun(stateRoot, conversation);
  return !!r && r !== LATER && r.state.startup;
}
// Whether the terminal has gone on in another conversation since that failure: /clear was the last
// thing in this one, or a session file beside it in the agent's own folder holds words typed there,
// or the command that led there, since. A `claude -p` the agent runs writes one there too, with
// nothing typed. Not looked for where the session lives in another project's folder, whose other
// sessions are someone's own. More than can be read counts as gone on. `back`: when Claude Code said
// this conversation was opened again (agentStore terminalAt): the commands that led about before then
// do not count, words typed there still do.
const LEFT = /^<command-(name|message)>[\s\S]*<command-name>\/(clear|reset|new|resume|branch|fork)<\/command-name>|^<command-name>\/(clear|reset|new|resume|branch|fork)<\/command-name>/;
// Asked again at every poll while a wake is held, so what a file said is kept for as long as its size
// and time stay the same.
const typedBeside = new Map(); // conversation id → {since, back, files: Map(file → {size, mtime, typed})}
function movedOn(stateRoot, conversation, failure, back = 0) {
  const r = currentRun(stateRoot, conversation);
  if (!r || r === LATER) return false;
  if (r.state.cleared) return true;
  if (!r.own || !(failure.at > 0)) return false;
  const since = Math.max(0, ...r.state.errors.filter(e => ownError(r.state, failure, e)).map(e => e.at)) || failure.at, dir = path.dirname(r.file);
  const kept = typedBeside.get(conversation.id), known = kept?.since === since && kept.back === back ? kept.files : new Map(), files = new Map();
  typedBeside.set(conversation.id, {since, back, files});
  try {
    for (const name of fs.readdirSync(dir)) {
      const file = path.join(dir, name);
      if (!name.endsWith('.jsonl') || file === r.file) continue;
      const st = fs.statSync(file);
      if (st.mtimeMs < since) continue;
      const was = known.get(file), same = was?.size === st.size && was.mtime === st.mtimeMs;
      const typed = same ? was.typed : typedIn(file, st.size, since, back);
      files.set(file, {size: st.size, mtime: st.mtimeMs, typed});
      if (typed) return true;
    }
  } catch { return true; }
  return false;
}
function typedIn(file, size, since, back) {
  const part = tailSince(file, size, since, UNRECEIVED_MAX);
  if (part === null) return true;
  for (const line of part.split('\n')) {
    if (!line.includes('"user"')) continue;
    let record; try { record = JSON.parse(line); } catch { continue; }
    if (record?.type !== 'user' || record.isSidechain || !(Date.parse(record.timestamp || '') >= since)) continue;
    if (typeof record.message?.content === 'string' && LEFT.test(record.message.content.trimStart()) && !(Date.parse(record.timestamp) <= back)) return true;
    if (record.origin?.kind === 'human' && ['typed', 'queued'].includes(record.promptSource) && terminalTurns.work(record)) return true;
  }
  return false;
}
// When a command that can open another conversation (/resume) was last run here with nothing asked in
// this one since; 0 for none. It does not say one was opened: its list may have been closed.
function mayHaveLeft(stateRoot, conversation) {
  const r = currentRun(stateRoot, conversation);
  return r && r !== LATER ? r.state.leaveAt : 0;
}
// Whether the last usage limit recorded is that failure's own (quotaReset).
function resetIsOwn(stateRoot, conversation, failure) {
  const r = currentRun(stateRoot, conversation), reset = r && r !== LATER ? r.state.quotaReset : null;
  return !!reset && ownError(r.state, failure, {...reset, at: reset.seen || Infinity});
}
// When the current run's terminal last ran /model and /effort (ms; 0 for never); null
// while its transcript is still being read.
function typedSettings(stateRoot, conversation) {
  const r = currentRun(stateRoot, conversation);
  if (r === LATER) return null;
  return r ? {...r.state.typed} : {model: 0, effort: 0};
}

// The current run's skills, for the slash menu.
function skills(stateRoot, conversation) {
  const run = (conversation?.runs || []).at(-1);
  if (conversation?.mode !== 'claude' || !run) return [];
  const workspace = path.join(stateRoot, 'workspaces', conversation.id, 'g' + run.number);
  const file = locate(workspace, run.sessionId);
  const state = file ? readCurrent(file) : null;
  if (state && state !== LATER && state.skills.size) return [...state.skills].map(([name, description]) => ({name, description: description.slice(0, 300)}));
  // Before Claude Code has listed them (an agent that has had no message yet has no
  // transcript): the skills on disk, the workspace's, and the user's own for a full-access
  // agent (a scoped one starts with --setting-sources project).
  const own = conversation.access?.full === true ? [{dir: path.join(os.homedir(), '.claude', 'skills'), confined: null}] : [];
  let real;
  try { real = fs.realpathSync(workspace); } catch { return skillsOnDisk(own); }
  return skillsOnDisk([...own, {dir: path.join(real, '.claude', 'skills'), confined: real}]);
}

// The first 8 KB of a SKILL.md, or null. Never blocking (a pipe in its place would stop
// the service) and only a regular file. Under an agent's workspace (confined: its real
// path), the agent writes the folders, so no link at any level and one name only: the
// open file must still be the one its path names, inside the workspace, once it is open.
// The user's own skills may be links, their choice.
function skillHead(file, confined) {
  let fd;
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK || 0) | (confined ? (fs.constants.O_NOFOLLOW || 0) : 0));
    const open = fs.fstatSync(fd, {bigint: true});
    if (!open.isFile()) return null;
    if (confined) {
      if (!fs.constants.O_NOFOLLOW || open.nlink !== 1n) return null;
      const named = fs.lstatSync(file, {bigint: true});
      if (named.dev !== open.dev || named.ino !== open.ino || named.nlink !== 1n) return null;
      if (!fs.realpathSync(file).startsWith(confined + path.sep)) return null;
      for (let dir = path.dirname(file); dir.length > confined.length; dir = path.dirname(dir)) if (!fs.lstatSync(dir).isDirectory()) return null;
    }
    const buf = Buffer.alloc(8192);
    return buf.toString('utf8', 0, fs.readSync(fd, buf, 0, buf.length, 0));
  } catch { return null; } finally { if (fd !== undefined) try { fs.closeSync(fd); } catch {} }
}

function skillsOnDisk(dirs) {
  const found = new Map();
  for (const {dir, confined} of dirs) {
    let names = [];
    try { names = fs.readdirSync(dir).sort(); } catch { continue; }
    // At most 400 folders tried per folder of skills, 200 skills in all.
    for (const folder of names.slice(0, 400)) {
      if (found.size >= 200) break;
      const text = skillHead(path.join(dir, folder, 'SKILL.md'), confined);
      if (text === null) continue;
      const head = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] || '';
      const field = key => {
        const m = new RegExp(`^${key}:[ \\t]*(.*)((?:\\r?\\n[ \\t]+.*)*)`, 'm').exec(head);
        if (!m) return '';
        const value = /^[|>][-+]?$/.test(m[1].trim()) ? m[2] : m[1] + m[2];
        return value.replace(/\s+/g, ' ').trim().replace(/^(['"])(.*)\1$/, '$2');
      };
      const name = field('name') || folder;
      if (!/^[\w.:-]{1,80}$/.test(name) || found.has(name)) continue;
      found.set(name, field('description').replace(/\s+/g, ' ').slice(0, 300));
    }
  }
  return [...found].map(([name, description]) => ({name, description}));
}

// The claude.ai connectors an agent has had tools from (they are named in its
// transcript as mcp__claude_ai_<Name>__…), as /mcp names them: "claude.ai Name".
function connectors(stateRoot, conversation) {
  const run = (conversation?.runs || []).at(-1);
  if (conversation?.mode !== 'claude' || !run) return [];
  const file = locate(path.join(stateRoot, 'workspaces', conversation.id, 'g' + run.number), run.sessionId);
  if (!file) return [];
  let text = '';
  try {
    const fd = fs.openSync(file, 'r');
    try { const size = fs.fstatSync(fd).size, len = Math.min(size, 4 * 1024 * 1024), buf = Buffer.alloc(len); fs.readSync(fd, buf, 0, len, size - len); text = buf.toString('utf8'); } finally { fs.closeSync(fd); }
  } catch { return []; }
  return [...new Set([...text.matchAll(/mcp__claude_ai_([A-Za-z0-9-]+?)__/g)].map(m => 'claude.ai ' + m[1].replace(/_/g, ' ')))].slice(0, 20);
}

// The last compaction of the agent's current session, as its transcript records it.
function lastCompaction(stateRoot, conversation) {
  const run = (conversation.runs || []).find(r => r.number === conversation.generation) || (conversation.runs || []).at(-1);
  if (!run) return null;
  const file = locate(path.join(stateRoot, 'workspaces', conversation.id, 'g' + run.number), run.sessionId);
  const state = file && read(file);
  return state?.compactions.at(-1) || null;
}

// The subagents an agent started: Claude Code keeps
// each one's own transcript beside the session's, in <session>/subagents, with a note
// of what it was (type, task, the tool call that started it). The newest SUBAGENT_MAX files
// (by when they last changed) are summed up once per file as it stands: a little on the spot
// (SOON_BYTES in all), the rest in the background in slices, one file at a time in a lane of
// its own behind the chat's reads, when the list
// says it is still loading.
const SUBAGENT_MAX = 100, SUBAGENT_FILE_MAX = 30 * 1024 * 1024;
const subagentCache = new Map(), subagentLoads = new Map(), subagentDirs = new Map();
function subagentSummary(metaFile) {
  let meta = {};
  try { meta = JSON.parse(fs.readFileSync(metaFile, 'utf8')) || {}; } catch {}
  const value = {type: typeof meta.agentType === 'string' ? meta.agentType.slice(0, 80) : '', task: typeof meta.description === 'string' ? meta.description.slice(0, 200) : '',
    toolUseId: typeof meta.toolUseId === 'string' ? meta.toolUseId : null, startedAt: null, endedAt: null, messages: 0, tools: 0,
    tokens: {input: 0, output: 0, cacheRead: 0, cacheWrite: 0}, costUSD: 0, unpriced: 0, models: [], prompt: '', result: ''};
  const models = new Set();
  return {value, models, totals: {counted: new Map(), tokens: value.tokens, costUSD: 0, unpriced: 0, turns: 0, models}, lines: {chunks: [], length: 0, skipping: false}};
}
function subagentLine(sum, line) {
  const {value, totals} = sum;
  let record;
  try { record = JSON.parse(line); } catch { return; }
  const message = record.message;
  if (!message || (record.type !== 'user' && record.type !== 'assistant')) return;
  if (record.timestamp) { value.startedAt ??= record.timestamp; value.endedAt = record.timestamp; }
  value.messages += 1;
  if (record.type === 'user' && !value.prompt) value.prompt = (typeof message.content === 'string' ? message.content : (message.content || []).filter(b => b?.type === 'text').map(b => b.text).join('\n')).slice(0, 4000);
  if (record.type !== 'assistant') return;
  const said = assistantText(record);
  if (said) value.result = said.slice(0, 12000);
  if (Array.isArray(message.content)) value.tools += message.content.filter(b => b?.type === 'tool_use').length;
  countUsage(totals, record);
}
function subagentDone(file, key, sum) {
  const {value, totals, models} = sum;
  value.costUSD = totals.costUSD; value.unpriced = totals.unpriced;
  value.models = [...models];
  subagentCache.set(file, {key, value});
  if (subagentCache.size > 2000) subagentCache.delete(subagentCache.keys().next().value);
  return value;
}
async function loadSubagent(file, metaFile, key) {
  const turn = {list: true};
  await catchUpTurn(turn);
  let handle;
  try {
    const sum = subagentSummary(metaFile);
    handle = await fs.promises.open(file, 'r');
    for (let at = 0;;) {
      const buffer = Buffer.allocUnsafe(CATCH_UP_SLICE);
      const {bytesRead} = await handle.read(buffer, 0, buffer.length, at);
      if (bytesRead <= 0) break;
      splitLines(sum.lines, buffer.subarray(0, bytesRead), line => subagentLine(sum, line));
      at += bytesRead;
    }
    subagentDone(file, key, sum);
  } catch {} finally {
    if (handle) await handle.close().catch(() => {});
    catchUpDone(turn);
    subagentLoads.delete(file);
  }
}
// The file's summary, null when there is none, or LATER while it is read in the background.
function readSubagent(file, metaFile, budget) {
  let stat;
  try { stat = fs.lstatSync(file); } catch { return null; }
  if (!stat.isFile() || stat.size > SUBAGENT_FILE_MAX) return null;
  const key = stat.size + ':' + stat.mtimeMs, cached = subagentCache.get(file);
  if (cached?.key === key) return cached.value;
  if (subagentLoads.has(file)) return LATER;
  if (stat.size > budget.left) { subagentLoads.set(file, loadSubagent(file, metaFile, key)); return LATER; }
  budget.left -= stat.size;
  let bytes;
  try { bytes = fs.readFileSync(file); } catch { return null; }
  const sum = subagentSummary(metaFile);
  splitLines(sum.lines, bytes, line => subagentLine(sum, line));
  splitLines(sum.lines, Buffer.from('\n'), line => subagentLine(sum, line));
  return subagentDone(file, key, sum);
}
// The list, newest first; loading: how many are still being read.
function subagents(stateRoot, conversation) {
  const out = [];
  out.loading = 0;
  if (!conversation || conversation.mode !== 'claude') return out;
  const found = [];
  for (const run of conversation.runs || []) {
    const file = locate(path.join(stateRoot, 'workspaces', conversation.id, 'g' + run.number), run.sessionId);
    if (!file) continue;
    const dir = path.join(file.slice(0, -'.jsonl'.length), 'subagents');
    // The folder's listing, kept while the folder has not changed.
    let names;
    try {
      const at = fs.statSync(dir).mtimeMs, seen = subagentDirs.get(dir);
      if (seen?.at === at) names = seen.names;
      else { names = fs.readdirSync(dir).filter(n => /^agent-[A-Za-z0-9_-]{1,80}\.jsonl$/.test(n)); subagentDirs.set(dir, {at, names}); if (subagentDirs.size > 500) subagentDirs.delete(subagentDirs.keys().next().value); }
    } catch { continue; }
    for (const name of names) {
      let mtime = 0;
      try { mtime = fs.lstatSync(path.join(dir, name)).mtimeMs; } catch { continue; }
      found.push({run, dir, name, mtime});
    }
  }
  const budget = {left: SOON_BYTES};
  for (const {run, dir, name} of found.sort((a, b) => b.mtime - a.mtime).slice(0, SUBAGENT_MAX)) {
    const one = readSubagent(path.join(dir, name), path.join(dir, name.replace(/\.jsonl$/, '.meta.json')), budget);
    if (one === LATER) { out.loading++; continue; }
    if (one && one.startedAt) out.push({id: name.slice('agent-'.length, -'.jsonl'.length), generation: run.number, ...one});
  }
  out.sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
  return out;
}

// Messages this session sent to other agents since `mark` (a transcriptMark): another Claude
// session through SendMessage (its result names a session), or CC Agent's peer_send and
// group_post. For the Stop hook's check of promises made in them, which otherwise live only in
// that message. Returns {to: [names], mark}; a mark from another session, inode or a longer file
// starts afresh from the end, so nothing is counted twice and a rewrite is never read as new.
const SENT_MAX = 16 * 1024 * 1024;
const PEER_TOOLS = /^mcp__executive__(peer_send|group_post)(_[0-9a-f]+)?$/;
function sentToAgentsSince(stateRoot, conversation, mark) {
  const now = transcriptMark(stateRoot, conversation);
  if (!now) return {to: [], mark: null};
  if (!mark || mark.session !== now.session || (mark.ino !== undefined && mark.ino !== now.ino) || mark.at > now.at || !Number.isInteger(mark.at)) return {to: [], mark: now};
  const file = locateNow(path.join(stateRoot, 'workspaces', conversation.id, 'g' + (conversation.runs || []).at(-1).number), now.session);
  let text = '';
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const from = Math.max(mark.at, now.at - SENT_MAX), buf = Buffer.alloc(now.at - from);
      fs.readSync(fd, buf, 0, buf.length, from); text = buf.toString('utf8');
    } finally { fs.closeSync(fd); }
  } catch { return {to: [], mark: now}; }
  const uses = new Map(), to = [];
  for (const line of text.split('\n')) {
    if (!line.includes('tool_')) continue;
    let r; try { r = JSON.parse(line); } catch { continue; }
    // Only the conversation's own records: Claude Code also writes copies of earlier messages
    // (api-request-blob), which would bring an old send back as new.
    if (r?.type !== 'assistant' && r?.type !== 'user') continue;
    const content = Array.isArray(r?.message?.content) ? r.message.content : [];
    for (const b of content) {
      if (b?.type === 'tool_use' && (b.name === 'SendMessage' || PEER_TOOLS.test(b.name || ''))) uses.set(b.id, b);
      else if (b?.type === 'tool_result' && uses.has(b.tool_use_id)) {
        const u = uses.get(b.tool_use_id), out = typeof b.content === 'string' ? b.content : JSON.stringify(b.content || '');
        if (b.is_error) continue;
        const input = u.input || {};
        if (u.name === 'SendMessage') {
          // Only another session: a subagent of this one is not someone who waits on a promise.
          if (!/another Claude session|Remote Control|cloud session/i.test(out) || !String(input.message || '').trim()) continue;
          to.push(String(input.to || '').slice(0, 80));
        } else if (String(input.text || '').trim()) to.push(String(input.to || input.group_id || u.name.replace(/^mcp__executive__|_[0-9a-f]+$/g, '')).slice(0, 80));
      }
    }
  }
  return {to: [...new Set(to)], mark: now};
}

module.exports = {stoppedAtPrompt, sentToAgentsSince, sessionFileExists, transcriptMark, markHolds, unreceived, terminalEvents, workStopped, failedBetween, askedSince, inStartup, movedOn, mayHaveLeft, resetIsOwn, typedSettings, turnEndedSince, workedSince, subagents, lastCompaction, usage, progress, currentWork, quotaReset, waiting, skills, connectors, relays, segment, history, messageCost, priceOf, PRICES, WEB_SEARCH_USD};
