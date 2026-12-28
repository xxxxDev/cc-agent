# Command agents

English · [繁體中文](COMMAND-AGENTS.zh-TW.md)

A command agent has no Claude session of its own. Nothing runs until you write to it; then CC Agent runs one program that an admin named, hands it your message, and shows what the program prints as the reply. Use one for a script of your own, another tool, or anything that takes text and answers with text.

## Before you name a program

**The program runs as the owner of the computer, outside the sandbox.** It can read, change and send everything that account can. CC Agent does not limit what it does; it limits who can start it, who could replace it, how long it runs and how much it prints. Name only a program you wrote or trust, and remember that it receives whatever is typed in the chat.

The program keeps its own settings and credentials. CC Agent does not ask for, pass on or store a key.

Command agents need macOS or Linux. On Windows the Admin page says so and offers no switch: ending a program with everything it started, and the checks on its file, rest on process groups and file owners as macOS and Linux have them.

## Switching it on

1. Put the program in a folder of its own that only you can change, such as `~/bin/my-program/run`, and make it executable.
2. On the **Admin** page, under **Agent**, open **Command agents' program** and enter its full path, without arguments.
3. Switch on **Command agents**. It is off by default.
4. In **New agent**, choose **Command agent**.

The file must be a regular executable that belongs to this service's account (or root), that nobody else can write, without a second hard link. The folder it is in must belong to this account (or root) too and be writable by nobody else. It cannot be in CC Agent's own folder or data, the accounts' project folders, `/tmp`, or a folder that any agent may write, and nothing beneath its folder may be one either, so that no agent can change a file the program loads from beside it. This is checked when you name it and again before every run; a link is stored as the file it leads to.

What the program loads from anywhere else is **not** checked, nor is what lies beneath its folder by a link, nor who may change the folders above its own. Keep what it needs beside it, and the folders above in your own hands.

A script's first line names what really runs it. **Give the full path**, such as `#!/usr/bin/python3`. That file and the folder it is in must belong to this account (or root) as well, and nobody else and no agent may be able to change them; so must every folder a link on the way to it is in. It may not have a second hard link, unless it is root's, or be in CC Agent's folder or the accounts' project folders. On a Mac the admin group may write the folder, as it may Homebrew's. In a Python environment (`venv`) this goes for the environment's whole folder. `#!/usr/bin/env name` and `#!/usr/bin/env -S name` work too: the name is looked up in the `PATH` the program gets (below) and held to the same rule. Other options for `env`, `env` by any other name or link, and a first line without a full path, are refused.

CC Agent keeps which file that is and what is in it, and no agent can be given a folder that holds it. **If it is another file or has changed at the next message, the program is not run** until an admin names the same program again on the Admin page. An update of Homebrew or nvm does this too: check that the update was yours, then name the program again. An update of the system does not: a file that belongs to root, in folders that all belong to root, with nobody else able to write any of them (such as `/usr/bin/python3`), is held to its place and to staying so, not to its contents. What an interpreter loads or starts itself is not checked: its libraries outside such an environment, or what `/usr/bin/python3` on a Mac or a launcher such as `nice` or `xcrun` goes on to start.

One program serves all command agents. Switching off, or naming another program, ends what is running. Another program also starts a new thread in every command agent, with a line in its chat: it is not given what the earlier one had handed out as `continue`.

## What the program gets

```
<program> --conversation <id> [--continue <id>] [--read-dir <folder>]...
```

| | |
|---|---|
| `--conversation` | The same for every message of one agent until you press **Start a new thread** in Agent Profile or another program is named |
| `--continue` | What the program itself gave as `continue` last time (below); left out when there is nothing |
| `--read-dir` | A read-only folder set in Agent Profile, a full path, once for each. The program is asked to read these and not to change them; nothing enforces it |
| Standard input | The message in UTF-8, then end of file. When you reply to an earlier message, that message's first words come first, on a line starting with `> ` |
| Working folder | The home folder of the service's account |
| Environment | `HOME`, `USER`, `LOGNAME`, `SHELL`, `PATH`, `LANG`, `LC_ALL`, `LC_CTYPE`, `TMPDIR`, `TERM` and `COLORTERM`, those that are set. Nothing else of the service's environment. `PATH` has only folders that exist and that no agent may write, each by its real location |

There is no shell in between, and the message is never part of the arguments. Ignore arguments you do not know: later versions may add some.

## What the program answers

- **Standard output** is the reply, in UTF-8 and Markdown. It appears when the program ends, not piece by piece.
- **Exit code 0** with some text is an answer. Any other code, or no text, is a failure, and the end of standard error is shown as the reason.
- **The last line may be for CC Agent**, and is then left out of the reply:

```json
{"cc_agent":{"continue":"abc-123","notes":"12 rows read"}}
```

`continue` comes back with the next message: up to 200 letters, digits and `. _ : -`, starting with a letter, a digit or `_`. `notes`, up to 500 characters, shows in Agent Profile's diagnostics. Both are optional. The line must be at most 2,000 characters.

**Always print this line yourself, last**, even as `{"cc_agent":{}}` when you have nothing to say. Only the last line counts. A program that ends with text from somewhere else, such as a web page, a file or the message itself, would otherwise let that text choose the next `--continue`.

**Go on only from an id you gave out yourself**, for this `--conversation`. Take any other as if there were none, and never use one as a file name or a command before you have checked it.

## Limits

- One message at a time for each agent; the box waits until the reply is there. Text only, no attachments.
- 4 runs at the same time, of all command agents together. A message beyond that is refused and says so; send it again when one has finished.
- 15 minutes, 200,000 characters of standard output and 1,000,000 of standard error. Past any of them the program is ended. A reply longer than 64,000 characters is cut.
- A program is ended with everything in its process group: it is asked to end (`SIGTERM`) and, 5 seconds later, made to (`SIGKILL`). That happens at a limit, when you stop the reply, pause or delete the agent, when its owner stops being an active admin, when command agents are switched off, and when CC Agent stops (there it is made to after 2 seconds). What it leaves running in its group after it ends is ended the same way.
- A child that moves to a process group of its own (`setsid`, a daemon) is not reached. If CC Agent itself is killed (`SIGKILL`, a power cut), a running program is left behind.
- After a restart of CC Agent a message that was under way is marked interrupted. It is not run again.

## Who can use one

Only an active admin can make a command agent, and only for themselves. What its owner types in its own chat runs the program, and nothing else does: not a role, a template, a schedule, a group chat, another agent, another machine or an admin looking at someone's agents. Its model, handoff, terminal, slash commands and scope do not apply, so Agent Profile leaves them out. Usage statistics count its messages and its time at work; tokens are not known to CC Agent.

## Going back to an earlier version

A version of CC Agent from before command agents does not know them and may start a Claude session in their place. **Delete or pause every command agent before you go back.** If one was started that way, pausing it once you are on this version again ends that session.

## An example

[examples/count-words.mjs](examples/count-words.mjs) counts the words of each message and numbers them with `continue`. It keeps the ids it gave out in `~/.count-words` and goes on from no other. It calls no service. Copy it out of CC Agent's folder first:

```sh
mkdir -p ~/bin/count-words && cp docs/examples/count-words.mjs ~/bin/count-words/ && chmod 755 ~/bin/count-words ~/bin/count-words/count-words.mjs
echo "two words" | ~/bin/count-words/count-words.mjs --conversation test
```

It starts with `#!/usr/bin/env node`, so `node` must be in one of the `PATH` folders the program gets. Node's full path in the first line is better.
