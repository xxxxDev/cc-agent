#!/usr/bin/env node
// An example program for command agents (docs/COMMAND-AGENTS.md). It calls no service: it counts
// the words of each message and numbers the messages of a conversation.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const args = process.argv.slice(2), option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : '');
const conversation = option('--conversation');

let message = '';
process.stdin.setEncoding('utf8');
for await (const part of process.stdin) message += part;

const words = message.split(/\s+/).filter(Boolean).length;
if (!words) { console.error('There is nothing to count.'); process.exit(1); }

// The ids this program gave out, a file for each. One it does not know, or gave to another
// conversation, is not gone on from: it starts at one again, under a new id.
const folder = path.join(os.homedir(), '.count-words'), fileOf = (id) => path.join(folder, `${id}.json`);
let id = option('--continue'), number = 0;
try {
  const kept = /^[0-9a-f-]{36}$/.test(id) && JSON.parse(fs.readFileSync(fileOf(id), 'utf8'));
  if (kept.conversation === conversation) number = kept.number;
} catch { /* not one of its own */ }
if (!number) id = randomUUID();
fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
fs.writeFileSync(fileOf(id), JSON.stringify({ conversation, number: number + 1 }), { mode: 0o600 });

console.log(`Message ${number + 1} has ${words} ${words === 1 ? 'word' : 'words'}.`);
// Always its own last line, so that no line it repeats from elsewhere is taken for it.
console.log(JSON.stringify({ cc_agent: { continue: id, notes: 'Counted here, nothing sent anywhere.' } }));
