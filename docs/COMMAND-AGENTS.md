# Command agents

English · [繁體中文](COMMAND-AGENTS.zh-TW.md)

A command agent has no Claude session of its own. Nothing runs until you write to it; then CC Agent runs one program that an admin named, hands it your message, and shows what the program prints as the reply. Use one for a script of your own, another tool, or anything that takes text and answers with text.

## Before you name a program

**The program runs as the owner of the computer, outside the sandbox.** It can read, change and send everything that account can. CC Agent does not limit what it does; it limits who can start it, checks its files before each start (what that covers, and what it does not, is below), and limits how long it runs and how much it prints. Name only a program you wrote or trust, and remember that it receives whatever is typed in the chat.

The program keeps its own settings and credentials. CC Agent does not ask for, pass on or store a key.

Command agents need macOS or Linux. On Windows the Admin page says so and offers no switch: ending a program with everything it started, and the checks on its file, rest on process groups and file owners as macOS and Linux have them.

## Switching it on

1. Put the program in a folder of its own that only you can change, such as `~/bin/my-program/run`, and make it executable.
2. On the **Admin** page, under **Agent**, open **Command agents' program** and enter its full path, without arguments. Before you agree to it, the page says what running from a copy changes for the program; **Cancel** leaves the settings as they are. If it loads files from outside its own folder, set **The program's project folder** below it too.
3. Read **Supported when** below them. A program that searches its own folder, uses git there or keeps files beside itself has to use `CC_AGENT_PROGRAM_DIR` for that ([why](#the-copy-that-is-started)): change it first. Then switch on **Command agents**. It is off by default.
4. In **New agent**, choose **Command agent**.

**Naming the program approves what is in it at that moment.** CC Agent keeps the program's place and a fingerprint of its content (SHA-256), compares them before every run, and then starts a copy of the very content it compared ([below](#the-copy-that-is-started)). If the program changes while its folders are still being looked through, nothing is saved and you are asked to name it again. When you change these settings again in that time, the later change counts and the earlier one is not applied. Once the content has changed, by an update of your own too, nothing is run: the message is refused, and the Admin page shows **Confirm the program again**. Check the change, then confirm it there or name the same program again. The switch and the project folder approve nothing. A setting saved by a version that did not keep this has no approval: it stays as it is, and nothing is run until an admin confirms the program. A refused message is not sent again by itself.

The file must be a regular executable that belongs to this service's account (or root), that nobody else can write, without a second hard link. The folder it is in must belong to this account (or root) too and be writable by nobody else. It cannot be in CC Agent's own folder or data, the accounts' project folders, `/tmp`, or a folder that any agent may write, and nothing beneath its folder may be one either, so that no scoped agent can change a file beside it. This is checked when you name it and again before every run; a link is stored as the file it leads to. When an agent was given such a folder earlier, the message names the agent and the folder.

**A program that loads files from outside its own folder needs its project folder named as well.** For `~/repo/scripts/entry`, which loads `../lib/part.sh`, that is `~/repo`: without it an agent could be given `~/repo/lib` and change what the program loads. The folder must hold the program, and then no agent may write it or anything beneath it, as with the program's own folder. Leave it empty when everything is beside or beneath the program. Naming another program empties it.

**The program and every folder above it**, up to `/`, must belong to this account or root and be writable by no other account. On a Mac the admin group may write a folder, as it may Homebrew's, and access control lists count too: an entry that lets anyone else write is refused (`ls -lde` shows them, `chmod -N` takes them away), except one marked `only_inherit`, which gives nothing in that folder itself; what is made in it later has the entry and is refused. On Linux such a list shows in the group's rights. In a folder like `/Users/Shared`, where people can replace only what is their own, what is yours passes. The message names the folder in question.

**What lies beneath the program's folder**, or its project folder when one is named, is held to the same: a file or folder there that another account owns or may write is refused, and named. So is a link there that leads out to, or by way of, where another account or an agent may write, or to a disk that is not supported (below); what the place it leads to holds in turn is not looked at. A folder that cannot be read counts as refused, not as fine. When many files are group-writable, as with a `umask` of 002, `chmod -R go-w <folder>` puts the whole folder right.

**A file there with another name outside these folders is refused** (a hard link, `ls -l` shows a number above 1), unless it is root's and nobody but root can write it, the admin group included. Both names are one file: an agent that is given the other folder would change the file here, and the system does not say where the other name is. Names that all lie in the program's folder, its project folder and its Python environment are fine. On a Mac, folders installed with npm, pnpm, uv or `venv` in their usual settings have no such files. These do, and need copies instead:

| | |
|---|---|
| pnpm where it links from its store, as on most Linux disks | `pnpm install --package-import-method=copy` |
| uv where it links from its cache, its default on Linux | `UV_LINK_MODE=copy` |
| `git clone` of a folder on the same disk | `git clone --no-hardlinks` |
| Anything else | A copy of the whole folder |

A script's first line names what really runs it. **Give the full path**, such as `#!/usr/bin/python3`. That file, the folder it is in and the folders above must belong to this account (or root) as well, and be writable by no other account. No agent may write anywhere the path goes through: not in the folder it ends in, not in one that holds a link on the way, and not in one it goes into and out of again by `..`. It may not have a second hard link, unless it is root's and nobody but root can write it, or be in CC Agent's folder or the accounts' project folders. In a Python environment (`venv`) the environment's whole folder is held to the same as the program's folder. `#!/usr/bin/env name` and `#!/usr/bin/env -S name` work too: the name is looked up in the `PATH` the program gets (below), and held to the same rule. Other options for `env`, `env` by any other name or link, and a first line without a full path, are refused.

These are refused when you name the program, each with what to do about it:

| | |
|---|---|
| The first line ends in a Windows line break (CRLF) | The system would look for an interpreter whose name ends in that character. Save the file with LF line breaks |
| A text file that does not begin with `#!` | Nothing says what runs it. Begin the first line with `#!` and the interpreter's full path; no space or BOM before it |
| A program made for another system, such as a Windows `.exe` | Use one this computer can run |

CC Agent keeps which file the interpreter is and what is in it, and no agent can be given a folder that holds it. **If it is another file or has changed at the next message, the program is not run** until an admin confirms the program again. An update of Homebrew or nvm does this too: check that the update was yours first. An update of the system does not: a file that belongs to root, in folders that all belong to root, with nobody else able to write any of them (such as `/usr/bin/python3`), is held to its place and to staying so, not to its contents. The program itself is always held to its contents.

One program serves all command agents. Switching off, or naming another program, ends what is running. Another program also starts a new thread in every command agent, with a line in its chat: it is not given what the earlier one had handed out as `continue`.

### What is checked, and what is not

The checks are about scoped agents and the other accounts of this computer. The owner of the computer, root, the admin group on a Mac and agents with full access are trusted: they can change the program, and CC Agent itself.

**Supported when** all of this is so. CC Agent checks what it can and refuses the rest; what is marked *yours* it cannot check.

| | |
|---|---|
| The program, its interpreter, their folders and the project folder are on a disk that keeps owners | Checked. On macOS a local APFS or Mac OS Extended volume, mounted without `noowners` (an external disk may ignore ownership; Finder's **Get Info** has the setting). On Linux ext2/3/4, XFS, Btrfs, ZFS, F2FS, JFS, bcachefs, overlay, tmpfs, SquashFS or EROFS, without shifted owners (`idmapped`). Any other kind, such as a network share, exFAT, NTFS or FUSE, is refused, and so is one whose kind cannot be told. A folder on `PATH` on such a disk is left out |
| None of these folders, nor CC Agent's data folder, is mounted a second time somewhere else | On Linux checked in the mounts that CC Agent itself can see: a second place there is refused, unless it is read-only or only root can write the folder. **Yours** otherwise: on macOS, a share of this computer's own folder that is mounted again looks like another computer's; a container does not see the places outside it; and for an overlay, the folders it is made of are not looked at. Do not give an agent such a place |
| A file in these folders has no other name (hard link) elsewhere | Checked; see above |
| The program's folder, its project folder and its Python environment are together at most 200,000 files and folders, looked through within 10 seconds | Checked |
| A copy of the program can be made in CC Agent's data folder, run there and deleted again | Checked: only this service's account can change that folder and those above it, its disk is a supported one with room that lets programs run, the program is at most 256 MB, and at most 10,000 files and folders lie directly in the program's folder (with a project folder, in each folder from that one down to it) |
| No tool replaces a folder that holds both the program and CC Agent's data | **Yours.** Where a tool replaces whole folders, keep the two in different ones. See [below](#between-the-check-and-the-start) |
| What the program loads from elsewhere is nobody else's to change | **Yours.** See below |

The Linux part was written from the documented format of the system's own tables and has not been run on a real Linux system yet.

### The copy that is started

The system opens a program by its path, and a script once more by its interpreter, so a check of the file there does not settle what is started a moment later. CC Agent therefore reads the program once, writes what it reads to a new file, compares the fingerprint of exactly that with the approved one, and starts the new file. The program's own file is never started, also not when no copy can be made.

| | |
|---|---|
| Where | In CC Agent's own data folder, in a folder made for this one run: `command-runs/<24 random characters>`, and in that the program's whole path. A tool that rewrites or removes what lies in the program's folder, hidden files too, does not come by it |
| Name | The program's own |
| Who may do what | It belongs to the service's account, which may read and run it; nobody may write it (mode `0500`), and it has no second name. The run's folder is closed to other accounts (`0700`). Scoped agents are given no access to CC Agent's data |
| What is around it | In place of every other entry of the program's folder, a link to that entry; the same in each folder above, up to the project folder. So the program finds what is beside it, beneath it and in its project folder by its own location (`$0`, `__file__`, `__dirname`, `import.meta.url`), `..` included, and gets the real files. What is above the project folder (above the program's own, when none is named) is there as well, but only as long as those folders hold no more than 1,000 entries together, counted from the nearest up. Name the project folder to be sure |
| How long | For one run, and not used a second time. When the run is over and nothing of it is left running, CC Agent takes away the copy, the links and the folders it made for the run, if they are still the very ones it made. Of a link only the link itself is deleted, not what it leads to. **Nothing is deleted because of its name or kind:** if anything else is in the folder, or it cannot be looked at, the folder is moved to `command-kept` in CC Agent's data folder ([below](#what-a-run-leaves-beside-itself)). The same is done when CC Agent stops, and with what a crash left when it starts again or before the next run. For that CC Agent keeps a list of what it made beside the folder, `command-runs/<the same 24 characters>.json`, until the folder is gone and the chat has said what there was to say |
| Room and time | One copy for each run, so up to 4 at the same time. A small script starts some milliseconds later. A large compiled program starts later still on a Mac, which checks a file it has not started before: one of 120 MB answered about 1 second later in a test. On a Mac the folder of a compiled program's run stays for 30 seconds after the start, because macOS may still be looking at the file; neither the reply nor the place among the 4 waits for that. The 30 seconds count from the start, not from the making of the copy. When CC Agent stops or crashes before they are over, the folder stays too, and is dealt with after CC Agent has started again and the time is over. When the time of the start was written down, it goes on by the computer's clock: if that was set forward in between, the folder may be dealt with too early. When it was not, or cannot be read, the whole 30 seconds count from the moment CC Agent finds the folder again. This is to keep the macOS service that checks new programs from stopping; it cannot promise that it never does. The wait after a late start and after a restart was checked with stand-ins for the start and the clock, not with real compiled programs. The 30 seconds are for the program's own copy: a compiled file that a script builds and starts itself is not covered. So that copies do not pile up, there may be no more than 8 such folders at a time, those of runs under way included: one more compiled program is not started then, the chat says so, and you send the message again a moment later. Scripts are never refused for this |

**On a Mac, do not name a copy of one of macOS's own programs** (for example `/bin/cat`): the system ends such a copy at once. Name a script that starts the program from its own place.

**The program finds itself in the run's folder, not in its own, and what is beside it is there as links.** The environment variable `CC_AGENT_PROGRAM_DIR` holds the full path of its own folder. A program that searches or lists its own folder, uses version control there, or makes, replaces or deletes anything beside itself must use it. Some of this goes wrong without an error, so look for it before you name the program:

| What the program does by its own location | What becomes of it |
|---|---|
| Reads or changes a file that is there already, or makes one in a folder that is there already | It reaches the real one by the link. What is written into such a file changes the original ([example](#working-in-the-programs-own-folder)) |
| Searches or lists its own folder (`grep -r`, `find -type f`, Python's `rglob` and `os.walk`, Node's `readdir` with `isFile()`) | **It finds links, not files, and most such searches pass over links: they miss files and still report success.** Search in `$CC_AGENT_PROGRAM_DIR`: the same search is right there. A link that is named itself (`cat "$d/notes/a.md"`, `cd "$d/notes"`) leads to the real one |
| Uses `git` in its own folder | **Commands about a repository, such as `status`, `add` and `commit`, stop with an error** (`invalid gitfile format`) and change nothing: `.git` is not linked, in any of the folders, nor are `.hg`, `.svn` and `.jj`, because the links would be committed in place of the files. While it is in that folder this goes for git commands that need no repository too, such as `git config --global`. `git init` and `git clone` do work, but what they make there is [not in the program's own folder](#what-a-run-leaves-beside-itself). Use `git -C "$CC_AGENT_PROGRAM_DIR"` |
| Makes a new file or folder beside itself, moves one there, puts another file in the place of one (many programs save this way: write a new file, then rename it over the old), deletes or renames one | **It happens in the run's folder only.** The program's own folder is as it was. What was made is kept, but in another place ([below](#what-a-run-leaves-beside-itself)). Use `$CC_AGENT_PROGRAM_DIR/<name>` |
| Takes a lock by making a file beside itself | It keeps out nobody: each run has a folder of its own. Make it in `$CC_AGENT_PROGRAM_DIR` |
| Looks for something in one folder above after another, up to `/` | What is not found on the way is looked for in the run's folder and then in CC Agent's data folder and those above it. For git and Node's `package.json` the search ends in the run's folder. But a module that is not beside the program or above it may be found in CC Agent's own `node_modules`, and a settings file in CC Agent's folder. Start from `$CC_AGENT_PROGRAM_DIR` |
| Rewrites or deletes its own file | Only the copy changes. Right at the start it may end the run, as when somebody else had replaced it |

What it writes by a full path, in the working folder or in its home folder is not affected. A process that outlives the run finds the run's folder gone, or moved. The copy has the content of the file and nothing else of it: not a set-user-ID mode, Linux file capabilities, or extended attributes such as the mark macOS puts on a download. Naming the program is what stands for your consent to run it.

#### Working in the program's own folder

Each of these is a whole program. The path of a folder may hold spaces, so keep the quotes.

**Search.** The answer is the files in the program's own folder that hold the words of the message:

```sh
#!/bin/sh
words=$(cat)
cd "$CC_AGENT_PROGRAM_DIR" || exit 1
found=$(grep -rlF --include='*.md' -e "$words" .)
case $? in 0) echo "$found";; 1) echo 'Nothing found.';; *) exit 2;; esac
echo '{"cc_agent":{}}'
```

**Ask git, and change nothing.** The last three commits and what is not committed yet:

```sh
#!/bin/sh
cat > /dev/null
git -C "$CC_AGENT_PROGRAM_DIR" log -3 --format=%s || exit 1
git --no-optional-locks -C "$CC_AGENT_PROGRAM_DIR" status --short || exit 1
echo '{"cc_agent":{}}'
```

**Keep something.** A new file, put in the place of the last one by renaming it, and one that is deleted, all in the program's own folder. Make the new file in the folder it is for, so that the renaming is one step:

```sh
#!/bin/sh
data=$CC_AGENT_PROGRAM_DIR/data
mkdir -p "$data" || exit 1
new=$(mktemp "$data/.last.XXXXXX") || exit 1
cat > "$new" && mv -f "$new" "$data/last.txt" || exit 1
rm -f "$data/draft.txt" || exit 1
echo 'Saved.'
```

**A lock that runs share.** Two runs at the same time count one after the other. The system lets go of this lock when the program ends, however it ends:

```python
#!/usr/bin/python3
import fcntl, os, sys
sys.stdin.read()
folder = os.environ["CC_AGENT_PROGRAM_DIR"]
count = os.path.join(folder, "count.txt")
with open(os.path.join(folder, "count.lock"), "a") as lock:
    fcntl.flock(lock, fcntl.LOCK_EX)
    number = int(open(count).read()) + 1 if os.path.exists(count) else 1
    with open(count, "w") as file:
        file.write(str(number))
print("Message", number)
```

**Writing into a file is not the same as putting another in its place.** This program does both by its own location:

```sh
#!/bin/sh
here=$(dirname "$0")
{ cat; echo; } >> "$here/log.txt"
echo 'new' > "$here/list.new" && mv -f "$here/list.new" "$here/list.txt"
echo 'Done.'
```

`log.txt` is written through the link: the original has the message in it from then on. For `list.txt` the link is replaced: the original stays as it was, and the new file is in the run's folder, which is [kept](#what-a-run-leaves-beside-itself). Many editors and libraries save the second way.

What else a program goes by:

- **What it loads by its own location** (`. "$(dirname "$0")/part.sh"`, `require('./part')`, Python's `import part`) is found through the links, up to the project folder. A module that asks for its real path (`realpath`) is told the one in the program's own folder. Whatever loads the main program again from there gets the program's own file, not the copy.
- **A path that begins at no folder** (`open("data.txt")`) starts at the working folder, the home folder of the service's account.
- **With a project folder**, `CC_AGENT_PROGRAM_DIR` is still the folder the program itself is in: `"$CC_AGENT_PROGRAM_DIR/../lib"`.
- **The interpreter, modules, settings files and other programs are not copied.** They are read from their own place when the program comes to them. One that is replaced during a run may be loaded as it is by then.

#### A program that cannot be changed and needs its own folder

Some programs cannot be changed to use `CC_AGENT_PROGRAM_DIR`, and still search their own folder, use git there or save there. Put a small script in the program's folder, name that script, and let it start the program from its own place:

```sh
#!/bin/sh
cd "$CC_AGENT_PROGRAM_DIR" || exit 1
exec ./tool "$@"
```

Write the program's file name for `tool`. It gets the message and the arguments as they are, and finds itself in its real folder. The working folder is then that folder too, not the home folder. Know the difference before you do this:

- **You approve the content of this script alone.** The program it starts, and what that program uses, are not compared, and no confirmation is asked for when they change. CC Agent only checks who may change what lies in the program's folder and the project folder ([below](#between-the-check-and-the-start)). Look after the versions and the origin of those files yourself.
- **That program is not started from a copy.** When a tool rewrites or replaces it at that moment, what runs is what is there by then.
- What it makes, replaces or deletes in its folder is real, and is not moved to `command-kept`. Do not let it change CC Agent's data folder.
- On a Mac a compiled program started this way takes none of the 8 folders above, because it is started from its own place. It must not be deleted or replaced while it runs or right after it was started; that is for you to see to.

#### What a run leaves beside itself

CC Agent deletes only what it made for the run and finds as it made it: the copy, the links, two small files at the top of the folder (`package.json` and `.git`), and the folders on the way to the copy once they are empty. A name, an ending or a kind of file is no reason to delete anything, and neither is looking the same: a link or a file that was made again, even with the same contents, is not the one CC Agent made. Each is looked at once more right before it is deleted. When the folder holds anything else (something new, moved there, replaced, changed or renamed), or cannot be looked at, the whole folder is moved to `command-kept/<the same 24 characters>` in CC Agent's data folder. In it everything lies under its original full path. Only the copy is taken out when it is unchanged, since it may be large. The copy is CC Agent's own file: something attached to it, such as an extended attribute, goes with it.

**What the program leaves running** is told to end when the program is over, and may save something then. So the folder is not touched until all of it has ended, for up to 6 seconds; the reply does not wait for that. When something is still running after it, or CC Agent stops and has to end the program by force, nothing in the folder is deleted, and the folder is moved whole, with the copy (that of a compiled program on a Mac once its 30 seconds are over, also after CC Agent has started again). A process that has left the program's process group (`setsid`, a daemon), or that was still running when CC Agent crashed, is not seen by this. If it puts a file in the place of one of CC Agent's in the instant between the last look at that and its removal, a small part of a millisecond as a rule, the file is lost. Have such a process write to `CC_AGENT_PROGRAM_DIR` or a folder of its own.

The chat says it once, after the reply: where the folder is and, unless that cannot be told, which files. When something came into a folder while it was being prepared and the program did not start, the chat says where that folder is. For a compiled program on a Mac the folder is dealt with only after its [30 seconds](#the-copy-that-is-started), so nothing is said with the reply, and the chat says it all with the next message to the same agent after that. Take out what you want to keep and delete the rest yourself: CC Agent deletes nothing there. The folder holds links, also to CC Agent's own data, so delete it with a tool that does not follow links, such as `rm -r`. A program that keeps saving beside itself adds a folder with every run, which takes up the disk until an admin deletes it. A kept folder stops no later run, but for one case: when the run put a hard link there to a file in the program's folder, that file now has a second name elsewhere, which is refused as always ([above](#switching-it-on)) until you delete the kept folder. A folder that is moved while CC Agent stops or after a crash is said once too, with the next message to the same agent, and its path is in the service's log at once, on a line that begins with `command agent run folder kept`. Whatever is said later is said only in the chat of the agent whose run it was. When that agent has been deleted, or it is not known whose run it was, no chat says it: at the next message to any command agent it is written to the service's log once, on a line that begins with `command agent notice for no agent there is`. After a crash CC Agent goes by its list of what was made for the run, and deletes only what it can still identify by it as an unchanged original of that run. When there is no list, or it cannot be read or lacks what it takes to identify the run's folder and the copy (the crash came while the folder was being prepared, or the list could not be written), **nothing is deleted**: the whole folder, with the copy, is moved to `command-kept` as it is, even when all that is in it looks like CC Agent's own. On a Mac it waits 30 seconds first when a compiled file is in it or something in it cannot be read. When the list has another gap, but an original can still be identified and is unchanged, that original may be deleted; what cannot be identified is kept. Whose run it was is a separate question: when the list still names the agent, the chat of that agent says once, with a later message, where the folder is, and no other chat does. When it cannot be told, as with a list that is missing or cannot be read, only the service's log says it. An admin takes out of `command-kept` what is needed and clears the rest.

**Python** would put a `__pycache__` beside the copy for the modules it loads from there, and leave a folder to keep with every run. So the program gets `PYTHONDONTWRITEBYTECODE=1`: Python loads modules as usual, and caches that are there already, but writes no new ones, not in the program's own folder either. A program with many modules of its own may take a little longer to start. Python started with `-E` may not look at the variable: add `-B`. A program that wants a cache can set `sys.pycache_prefix` to a folder for it and `sys.dont_write_bytecode = False` before it imports its modules. A `__pycache__` that is made beside the copy all the same is kept like anything else.

When the program only deleted something, there is nothing to keep, and the chat says that its own folder has not changed.

**When it could not be prepared, nothing ran.** The chat or the Admin page says why, and the setting stays. Name the program again, or send the message again, once it is put right:

| | |
|---|---|
| The service's account cannot make a file in CC Agent's data folder, or its disk is read-only or lets no program run (`noexec`) | Let the account write the folder that the message names, on a disk that lets programs run |
| Another account may change that folder or one above it (its owner, mode or access control list) | Change the one the message names so that only this account may write it: `chmod go-w`, and `chmod -N` on macOS |
| CC Agent's data folder is on a disk that is not supported (above) | Move it to one that is (`CC_AGENT_DATA_DIR`) |
| No room on that disk | Make room |
| The program is larger than 256 MB. It is read, written and compared while CC Agent waits: about 40 ms for 50 MB and 200 ms for 250 MB in a test on an Apple silicon Mac | Name a small script that starts the large program. What it starts is then not compared (below) |
| More than 10,000 files and folders lie directly in the program's folder, or in the folders from the project folder down to it (what lies deeper does not count). Each gets a link, over half a second for that many | Move the program to a folder of its own |
| The folder of an earlier run can be neither deleted nor moved | See the next paragraph |

**When cleaning up failed afterwards, the program did run.** Its reply, or how it ended, is in the chat as always, and after it a line that says the run's folder could be neither deleted nor moved. Do not send that message again only because of this. Most often that folder, or `command-runs`, has been locked; something locked further in is no obstacle, the folder is kept then. No program is started, and none can be named, until that folder is gone: take out what you want to keep, then undo the lock (`chflags -R nouchg,nouappnd` and `chmod -R -N` on macOS, `chattr -R -i -a` on Linux) and delete the folder the message names. Once it can be deleted or moved, CC Agent also does it by itself at the next message, and says where it is, if it was moved, with the next message to the agent whose run it was.

#### Between the check and the start

If the check before the start finds the approved program changed, an admin must confirm it again. CC Agent also looks at the program, its interpreter and every folder above them right before and right after the start. For the program these looks only serve to say at once that something was changed; the copy is what decides what starts. The interpreter is not copied:

| | |
|---|---|
| The program was replaced or edited before it was read, or while it was | Nothing is started |
| The program, or a folder above it, was replaced or edited after that | The other version is not started (one exception below). When the look right before the start sees it, nothing is started; when the one right after it does, the run is ended at once (`SIGKILL`) and does not get the message. Later than that, the run goes on with the approved content, however late the interpreter opens the script (what the program loads from its folder is then what is there), and the next message is refused |
| The interpreter was swapped by the look right before the start | Nothing is started |
| The interpreter was swapped after that look, and is seen by the one right after the start | Found afterwards: the run is ended at once and the chat says so. The other interpreter may have run for an instant, but did not get the message |
| The interpreter was swapped after the second look, before `env` or a version manager's script has opened it | Not seen: it runs and gets the message. The next message is refused if it is still there then |
| A folder above the interpreter was swapped and put back, with something made or removed in it in the same moment | Not seen |

Only somebody who may write these files or a folder on the way can do any of this, which on a supported disk is one of the trusted above. They can also reach CC Agent's data and so change the copy itself: the copy holds against whatever becomes of the program's folder, not against them.

**One case is not covered: a folder above the program that holds CC Agent's data folder too.** A tool that copies that whole folder during a run, rewrites the files in it, those of CC Agent's data included, and puts it in the place of the first has rewritten the copy as well, and the other version starts. That such a folder exists is ordinary (your home folder may be one) and is not refused. Let no tool rewrite CC Agent's data; and where a tool replaces whole folders, keep the program out of the one that CC Agent's own folder or its data folder (`CC_AGENT_DATA_DIR`) is in.

Starting from a copy has been tried on macOS (APFS) only, not on a real Linux system yet.

**What is loaded later.** Only the program's own file is started from a copy. Checked before the start, and not copied, are its interpreter's content (but for a system one) and who may change what lies in the program's folder, the project folder and a Python environment. The contents of those other files are not compared, so a changed module there needs no confirmation. Not checked at all: libraries and packages from anywhere else (an interpreter's own, or those in your home folder), settings files, other programs it starts (what `/usr/bin/python3` on a Mac or a launcher such as `nice` or `xcrun` goes on to start among them) and what it downloads. Those are for whoever wrote or installed the program to look after. **Do not give an agent a folder from which the program loads code.**

Links and the second names macOS has for a path (`/System/Volumes/Data/Users/...`, `/.nofollow/...`) are taken for the folder they lead to, and a path that names a folder only by number (`/.vol/...`) or starts with `/.resolve/` is refused.

## What the program gets

```
<program> --conversation <id> [--continue <id>] [--read-dir <folder>]...
```

| | |
|---|---|
| `--conversation` | The same for every message of one agent until you press **Start a new thread** in Agent Profile or another program is named |
| `--continue` | What the program itself gave as `continue` last time (below); left out when there is nothing |
| `--read-dir` | A read-only folder set in Agent Profile, a full path, once for each. The program is asked to read these and not to change them; nothing enforces it |
| Standard input | The message in UTF-8, then end of file. Read until end of file. When you reply to an earlier message, that message's first words come first, on a line starting with `> ` |
| Its own file | A copy with the same name, in a folder made for this run that has links to what is beside the program ([above](#the-copy-that-is-started)). Search, use git and make files in `CC_AGENT_PROGRAM_DIR`, not there |
| Working folder | The home folder of the service's account |
| Environment | `HOME`, `USER`, `LOGNAME`, `SHELL`, `PATH`, `LANG`, `LC_ALL`, `LC_CTYPE`, `TMPDIR`, `TERM` and `COLORTERM`, those that are set, `CC_AGENT_PROGRAM_DIR`, the full path of the folder the program really is in, and `PYTHONDONTWRITEBYTECODE=1` ([why](#what-a-run-leaves-beside-itself)). Nothing else of the service's environment. `PATH` has only folders that exist, on a supported disk, that no agent and no other account may write, each by its real location |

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
- 4 runs at the same time, of all command agents together. A run keeps its place until its program and what it left in its group are gone. A message beyond that is refused and says so; send it again when one has finished.
- 15 minutes, 200,000 characters of standard output and 1,000,000 of standard error. Past any of them the program is ended. A reply longer than 64,000 characters is cut.
- A program is ended with everything in its process group: it is asked to end (`SIGTERM`) and, 5 seconds later, made to (`SIGKILL`). That happens at a limit, when you stop the reply, pause or delete the agent, when its owner stops being an active admin, when command agents are switched off, and when CC Agent stops (there it is made to after 2 seconds). What it leaves running in its group after it ends is ended the same way.
- What is still there after `SIGKILL` (it runs as another account, or the system does not let go of it yet) is not taken for ended. The chat and Agent Profile say so with its process number (PID), it keeps its place, and its agent takes no message until it is gone, also when it hands over to a new process again and again. Pausing or starting the agent tries to end it again; you can also end it on the computer yourself. Once none of the processes it had is there and others are, CC Agent signals them no more, since the number may by then belong to another program: a program that keeps handing over to new processes has to be ended by hand. Check that the process is the program's before you do. A program that has ended without a word to CC Agent gives its place back. After a restart of CC Agent, what was left from before is no longer known.
- A child that moves to a process group of its own (`setsid`, a daemon) is not reached. If CC Agent itself is killed (`SIGKILL`, a power cut), a running program is left behind; the folder it was started in is taken away at the next start of CC Agent, or moved to `command-kept` if there is anything else in it.
- After a restart of CC Agent a message that was under way is marked interrupted. It is not run again, and neither is one that failed or was refused.
- The program's folder, its project folder and its Python environment are looked through before every message, together at most 200,000 files and folders and 10 seconds. Past that the program is not run. CC Agent goes on with everything else meanwhile, and the message already has its place among the 4. What this finds is said in the chat, in place of a reply. When the program, the settings or the folders an agent may use change in that time, the message is not run either; send it again. If Node.js was updated under a running CC Agent, the look cannot be started, and the chat says to restart CC Agent.

## Who can use one

Only an active admin can make a command agent, and only for themselves. What its owner types in its own chat runs the program, and nothing else does: not a role, a template, a schedule, a group chat, another agent, another machine or an admin looking at someone's agents. Its model, handoff, terminal, slash commands and scope do not apply, so Agent Profile leaves them out. Usage statistics count its messages and its time at work; tokens are not known to CC Agent.

## Going back to an earlier version

**A version from before CC Agent kept what is in the program runs it whatever it now holds**, without asking, and does not look for most of what is listed above. If the program has changed and nobody has confirmed it, switch command agents off, or put the approved program back, before you go back.

Such a version does not take away what a crash left of a run either: take what you want to keep out of the folders in `command-runs` in CC Agent's data folder, then delete them and the `.json` files beside them yourself. `command-kept` stays as it is. It starts the program in its own folder, without `CC_AGENT_PROGRAM_DIR`.

A version of CC Agent from before command agents does not know them and may start a Claude session in their place. **Delete or pause every command agent before you go back.** If one was started that way, pausing it once you are on this version again ends that session.

## An example

[examples/count-words.mjs](examples/count-words.mjs) counts the words of each message and numbers them with `continue`. It keeps the ids it gave out in `~/.count-words` and goes on from no other. It calls no service. Copy it out of CC Agent's folder first:

```sh
mkdir -p ~/bin/count-words && cp docs/examples/count-words.mjs ~/bin/count-words/ && chmod 755 ~/bin/count-words ~/bin/count-words/count-words.mjs
echo "two words" | ~/bin/count-words/count-words.mjs --conversation test
```

It starts with `#!/usr/bin/env node`, so `node` must be in one of the `PATH` folders the program gets. Node's full path in the first line is better.
