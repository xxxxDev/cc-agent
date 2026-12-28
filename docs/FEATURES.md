# CC Agent features

English · [繁體中文](FEATURES.zh-TW.md)

This is the full tour. The [README](../README.md) is the short version.

## Agents

- **Create an agent.** Give it a name, what it is for, what it should remember long-term, a model and an effort level, and a working folder. Only an admin creates agents, for themselves or for another account. The Claude models offered are the ones Claude Code's own `/model` menu lists for the signed-in account; a built-in list stands in when that cannot be read.
- **Agent Profile.** Every agent has a profile: what it is for, its boundaries and its current state. The agent keeps it up to date itself, and you see each change as a card in the chat. Its long-term memory sits beside it.
- **Called by your name.** Your messages carry the display name you set in Settings, and agents call you by it in their replies, to-dos, memory and notes rather than "owner". A new display name applies from your next message, and the wording of the instructions from an agent's next start.
- **Memory by section.** An agent can update one `##` section of its long-term memory and leave the rest as it is.
- **Carry on an existing session.** An admin can enter a local Claude Code session ID, and the new agent carries on that conversation. A session can also write a short JSON about itself, which you paste to fill in the create form.
- **Start, pause, restart.** Pausing interrupts a reply in progress and keeps the chat. Restarting resumes the same session. The list can pause or restart every agent at once.
- **Starts without a model call.** A Claude agent starting or restarting makes no model call until its first message, which brings its handoff, reference folder and open to-dos. If that message has not reached Claude a minute later, the agent goes back to the start-up turn for a week and the message goes again once the old process has gone. `CC_AGENT_QUIET_START=0` in `server/.env` gives every agent the start-up turn.
- **Saving the profile.** Agent Profile saves every change with one Save button, which lights up once something changed. A new model, effort or access reconnects the agent and keeps the conversation. A setting that waits for the agent to start again is asked about once: restart now, or once the current reply is done. Closing the profile with unsaved changes asks before discarding them, and an action such as start, restart, pause or handoff asks whether to save first.
- **Subagents' model and effort.** In the Admin page, an admin sets the model and effort that full-access Claude agents give their subagents, and can lock the model so every subagent uses it. An agent follows that or sets its own in Agent Profile. A change applies when the agent next starts.
- **Auto-compact timing.** When Claude Code compacts an agent's conversation: Claude Code's default, or at 200k, 300k, 400k, 500k or 700k tokens. An admin sets it in the Admin page's Handoff group, and an agent follows that or sets its own in Agent Profile. Too low and it keeps compacting, since starting up alone can take over 50k. A change applies when the agent next starts.
- **Handing off to a fresh session.** A long conversation is compacted by Claude Code. After a set number of compactions (5 unless an admin changes it, 0 turns it off; an agent can set its own number in Agent Profile), CC Agent saves the agent's memory and recent messages and carries on in a new Claude Code session. You can also press **Continue** to do it by hand.
- **What a handoff carries.** The 12 most recent messages, unless an admin changes it (0 to 50). Pressing **Continue** asks how many first, unless an admin turns that off. With **After a handoff** set to **At the first message**, the new session starts only when the next message arrives, which saves the start-up of a session nobody uses.
- **Deleted agents.** A deleted agent leaves the list and can be restored with its own session. By default it is never purged; an admin can have deleted agents purged after 7 to 365 days.
- **Signing Claude in again.** When Claude's login on this computer runs out, the chat shows a card and you get a push notification. An admin signs in again from that card, or by typing `/login`, with no terminal needed. Every agent on the computer shares that login.
- **Agents that start agents.** The computer's owner can name agents by conversation id in `agent-starters.json` in the data folder (`.local/` by default), as `{"conversationIds": [...]}`. Each must be a full-access Claude agent of an admin. From its next start it can list the Claude agents of active accounts and, while it answers a message its owner typed, start stopped ones, each with its own profile and access, and the started agent's chat says who started it. In the same way it can restart running ones, as **Reconnect** does: one that would lose work (in a reply, compacting, running a background subagent or command, holding an unanswered message, or with someone at its terminal) is left alone, and queued messages are kept. The restarted agent's chat says who restarted it. An agent that has answered an outside chat can neither start nor restart agents.
- **Pictures.** Give an agent its own picture.
- **Order and groups.** Tap **Edit** and each row gets a drag handle. In **All**, the default list, drag an agent to a new place within its source, into or out of a group (an empty group shows a place to drop it), or move a whole group by its handle. Let go outside the agent's source, such as on the source's title, and it goes back with a small shake, with nothing saved. **Recent** keeps its activity order and does not drag. **New group** is in All and in a source's own list.
- **Swipe for actions.** Outside Edit, swipe a row to the left for round buttons: pause, or start when the agent is stopped, and, for an admin, delete. Delete always asks first, and so does pausing an agent that is answering.
- **Edit's buttons stay in reach.** On a phone and in the column on a computer, the row of buttons stays under the search while the list scrolls, on the Agents and Terminal lists.
- **Mark all read.** In Edit, the select-all row ends with a checkmark that marks every one of your own agents read.
- **Pin.** In Edit, a tap on a row chooses it, and the pin button left of **Mark all read** pins the chosen agents. They move into a **Pinned** section at the top, in the order you pinned them, newest last, and outside Edit show a small pin after the name. When every chosen agent is already pinned, the same button is **Unpin**, and each goes back to its group and its place. Pins are kept for each account. Every account chooses its own agents, to pin them or mark them read; pausing, starting, restarting and deleting several at once stay with admins. In Edit, each row's red delete button sits at the right, before the drag handle. A long name ends in an ellipsis before it. On a phone, Edit hides the trash and + buttons so the top bar fits.
- **List on the left, chat on the right.** On by default on a computer; switch it off in Settings (this device only). In a window at least 1280px wide, a tap on an agent narrows the list into a column on the left and opens the chat on the right; a tap on another agent in the column switches the chat, and the back arrow widens the list again. Drag the column's edge to size it, as split view's dividers drag: an accent line shows on hover, the column stays at least 260px wide and always leaves 560px to the chat, the width is remembered on the device, and a double click puts it back. Edit works inside the column, with the chat still open.
- **Groups work the same way.** The group list, opened from the group button beside the Agents search, narrows into the same column, with the group room on the right; a tap on another group switches the room, each room keeps its own draft, and the column shares the Agents tab's width.


<p align="center">
  <img src="../.github/assets/screens/desktop-profile-dark.png" alt="An agent's profile panel">
</p>

<p align="center">
  <img src="../.github/assets/anim/agents-phone-dark.svg" alt="Three phones: Edit, then agents dragged to a new place and into a group, one let go on the source title going back with a shake; a row swiped left for pause or start and delete; two agents chosen and pinned to the top">
</p>

<p align="center">
  <img src="../.github/assets/screens/phones-pins-dark.png" alt="On a phone: Edit with two agents chosen and the pin and Mark all read buttons at the end of the select-all row; then the Pinned section at the top, each pinned agent with a small pin after its name">
</p>

<p align="center">
  <img src="../.github/assets/screens/desktop-list-detail-setting-dark.png" alt="Settings on a computer with List on the left, chat on the right switched on">
</p>

<p align="center">
  <img src="../.github/assets/anim/list-detail-desktop-dark.svg" alt="A click on an agent narrows the list into a column with the chat beside it, a click on another agent switches the chat, and the back arrow widens the list again">
</p>

<p align="center">
  <img src="../.github/assets/anim/list-column-resize-desktop-dark.svg" alt="The column's edge shows an accent line under the mouse, is dragged wider, then narrower, and a double click puts it back">
</p>

<p align="center">
  <img src="../.github/assets/screens/desktop-list-column-edit-dark.png" alt="Edit inside the Agents column, two agents chosen, with the chat still open beside it">
</p>

## Chat

- **Messages and files both ways.** Send text and attachments (up to 10 files a message, each up to 99 MB unless an admin raises it to 256 MB, 512 MB, 1 GB or 2 GB with **Largest file to receive** in the Admin page's System group) and get files back from the agent (up to 5 a reply, 25 MB each), with previews. On a computer, drag files onto the chat to attach them. A large file goes up in parts by itself, so it is not held back by the 100 MB a single request may carry through a proxy such as Cloudflare, and after a dropped connection it goes on from where it stopped. A preview that is still loading a file shows how far it got. On an iPhone home-screen app, saving a file from a bubble, the file list or the preview shows how far the download got and then opens the share sheet; from the preview, the file it already holds goes straight to the share sheet.
- **Mentions, search and jump-to-latest.** Search one conversation's messages and jump to any result. A jump to an old message opens just the part of the chat around it, so it lands at once however far back it is; scroll down to load what follows, or tap the jump-to-latest button to go back to the newest.
- **File list.** The folder button (in the ⋯ menu on a phone) lists every file sent in the conversation, yours, the agent's and the terminal's, newest first, with a small preview for pictures and videos. Tap a row to preview it, go to the message that carries it, or download it. An admin can delete a sent file for good: CC Agent removes its stored copy and its preview, and its messages then say it was deleted. A copy the agent still has in its own folder, or a picture Claude Code already read into its transcript, is not removed. An iPhone's HEIC picture shows in the chat, the preview and this list when CC Agent runs on a Mac: the system's `sips` makes a JPEG of it in the sandbox described below, where it may also write one temporary folder made for that run and use the system's HEVC decoder; downloading it still gives the original. One over 60 million pixels is not converted. On other systems it shows where the browser can draw it, as Safari does. Previews of videos (and a smaller picture for photos) need `ffmpeg` on the computer; without it a picture shows itself and a video its icon. On a Mac, ffmpeg makes them inside the system sandbox: it cannot reach the network, run anything else or write any file, and it cannot read file contents in the home folders, other volumes, system settings and logs, or CC Agent's own data and install folders, other than the one file; the still comes back to CC Agent, which saves it. A Mac without `sandbox-exec` shows no previews; on other systems ffmpeg runs without that sandbox. A file that takes too long is tried again after an hour, three times at most.
- **Reply to a message.** With a mouse, the reply button beside copy under a bubble. On a phone, swipe a bubble to the left until the round reply icon lights up, or long-press it and tap reply. The message you are answering shows in a bar over the box: the agent's words with its small picture, your own with no name. Tap the bar to see that message again, scrolled to and highlighted; the X (or Escape) cancels. The agent is told which message you reply to, with its first words, and can read the whole of it.
- **What a reply answers.** An agent's reply names the message it answers on a line above it, with its first words, when that helps: something else came between, or it answered several at once (a **+N more** chip opens the rest). The agent's words carry its small picture, an agent on another machine its name, and your own words no name at all. Your own replies always show the line. Tap it to jump to that message.
- **Long-press menu.** On a phone, a long press lifts the bubble a little over a dimmed page, with round buttons under it: copy, select text and reply. **Select text** hands the words to the phone's own selection, all selected, so its handles can pick part of them. A tap elsewhere closes it. The dim, the lift and the buttons fade in and out together.
- **Upload progress.** While a message with files goes, the send button turns into a spinner, and each file shows whether it is waiting, uploading with its percent, or done. From 99% a file shows **Processing** until the server has it, since a phone's browser hands the whole file to the network at once. A file that fails is marked, and you can keep typing meanwhile.
- **Pictures waiting to send.** Pictures in the box show above it as 68px thumbnails, each with an ✕ in its corner and, once you send, its own progress. A tap opens a preview that steps through the draft's pictures.
- **The phone's file picker.** On an iPhone, the box lets go of the keyboard before the **+** file picker opens, so the keyboard no longer jumps up and away behind it. While the picker is open, a tap on the box only closes the picker; tap again to type.
- **Messages between agents** show as dashed bubbles: what agents send one another in a group, or to and from another machine, stands apart from what they say to you.
- **An answer closes a question.** When one agent asks another something, the message waits for an answer and the chat marks it **waiting for a reply**, then **answered** with the time once the answer comes. An agent starts a question with `[Reply needed]` and a note with `[No reply needed]`; a note waits for nothing. The agent asked is reminded to answer, and a question still open after 10 minutes gets one reminder from CC Agent. Two agents asking each other back and forth stop being reminded after four rounds.
- **Slash commands.** Type `/` for Claude Code's own commands, such as `/compact`, `/context`, `/mcp`, `/usage`, `/status` and `/diff`. They run in the agent's terminal.
- **Questions from the terminal.** When Claude Code stops to ask something in its terminal, such as a permission prompt or a choice, the chat shows it as a card you can answer. A notice that only waits for Enter ("enter to continue") shows as a card with one choice, **Continue**. One notice CC Agent answers by itself: Claude Code's auto mode notice, which an agent reaching Claude through a gateway gets about once a day. CC Agent presses Enter on it, at most once in 15 seconds, and records it in the monitor log; any other notice waits for you.
- **Stop this turn.** Interrupt a reply in progress without stopping the agent.
- **Messages while it works.** What you send an admin's Claude agent while it is in a reply goes into its terminal, so Claude Code takes it as your words within the same turn instead of a note for later. If something is in the way there (words typed in its input line, a menu, copy mode), the message waits for the turn to end and goes then. Messages from anyone else, a member's agent and Windows go as before.
- **Send now.** A message that went into the terminal still waits there while the step under way runs, and says **Not read yet** beside its time. **Send now** beside the newest one has the agent read all of them at once, as Claude Code's own Ctrl+X Ctrl+S does: a command under way moves to the background and goes on, and a reply being written is cut off. When something is in the way (a menu, a permission request, words in the input line, a compaction), the page says why and the message is read when the step ends.
- **To-dos.** An agent keeps steps, to-dos and things to verify in lists under **To-do list** beside the chat. Tap an item to move it on (to do, doing, done); long-press to mark it blocked, add a note, edit or delete it. You can add your own items too.
- **Finished to-dos.** By default every list is kept. An admin can have a list whose every item is done deleted 1, 3, 7, 14 or 30 days after its last change, with **Keep finished to-dos** in the Admin page's Wrap-up group. A list with anything still to do, in progress or blocked is never deleted, and neither are a deleted agent's lists.
- **Wrap-up check (optional).** It is off until an admin turns it on in the Admin page. Then an agent that has finished a task and sat idle for 10 minutes (the admin can change the wait) is asked to make sure its work is saved and its notes are current. It is not asked after a turn that only read or answered, and it is not asked while the agent still has background commands or subagents running. The admin can change the text it sends, and an agent can be left out by turning off **Automatic wrap-up check** in its Agent Profile.
- **Fewer reminders to write.** Claude Code reminds an agent to write to you only after ten minutes without a word, instead of every few turns. A value of your own for `CLAUDE_CODE_SILENT_TURN_REMINDER_SECONDS` wins.
- **Promises to other agents.** A Claude agent that sent messages to other agents in a turn is asked once, when the turn ends, to put anything it promised in them (a report, a recheck, a follow-up) on its to-do list, where you see it.


<p align="center">
  <img src="../.github/assets/screens/phones-reply-dark.png" alt="On a phone: a reply naming what it answers, the long-press menu, and the reply bar over the box">
</p>

<p align="center">
  <img src="../.github/assets/anim/chat-messages-phone-dark.svg" alt="Three phones: a bubble swiped left to reply, the reply bar over the box; a long press lifts the bubble with copy, select text and reply under it; a tap on the line over a reply jumps up to the message it answers">
</p>

<p align="center">
  <img src="../.github/assets/anim/chat-files-phone-dark.svg" alt="Three phones: the file list from the ⋯ menu and a preview stepped through; Go to the message on an old file, landing far up the chat; three files sent, each waiting, uploading with its percent, then processing">
</p>

<p align="center">
  <img src="../.github/assets/screens/phones-upload-dark.png" alt="Upload progress on a phone: a file at 45%, a file processing, and the sent message">
</p>

<p align="center">
  <img src="../.github/assets/screens/phones-draft-pictures-dark.png" alt="Three pictures as thumbnails over the box with an ✕ each, a preview stepping through them, and each with its own progress once sent">
</p>

<p align="center">
  <img src="../.github/assets/screens/desktop-prompt-dark.png" alt="A question from the terminal answered in the chat">
</p>

## Groups

- **Group chats.** Put several agents in one room and choose a lead. The group button beside the Agents search opens them; on a phone, swipe from the left edge to go back. An admin can give them a tab of their own instead (**Admin → Appearance**).
- **Who answers.** A message goes to the members it opens with `@`, to everyone with `@All`, or otherwise to the lead. What members send one another shows in the group too.
- **Picked, not guessed.** A member picked from the `@` menu is tied to the place of its name, so two members of one name are told apart. When the server cannot tell who a name is for (two of one name typed by hand, a name that begins another, a member named All, or a pick that no longer fits because a member was renamed or left), the message, or a member's command, is refused and you pick again from the menu; it never goes to another member or the lead instead. Apps that send only the members' ids, without where each was picked, can name several only when they are exactly the members the message opens with.
- **When the answer is lost.** If a group message gets no answer (the connection dropped), you choose: retry the same request, which the server stores only once if it checks within 10 minutes of the first try against the group's newest 1000 messages, or send it as a new message, which may make two. Past the 10 minutes, neither is sent and the draft stays for you to check the group. Signing out forgets these.
- **Reply in a group.** A message of the room can be replied to as in an agent's chat: the reply button, a swipe or the long-press menu. The members it goes to are told which message you answer, with its first words.
- **One answer for several messages.** An agent can close several messages of the same group with one answer there.
- **Notifications.** You are notified only when a member calls on you with `@` in the group, once it has a result.

<p align="center">
  <img src="../.github/assets/screens/desktop-group-dark.png" alt="A group chat with its to-do list">
</p>

## Peer link: agents on two machines

Agents on two of your computers can talk to each other, for example a build agent on a desktop and a web agent on a laptop. The two machines can be signed in to different Claude accounts. Messages go over SSH directly between them, not through a third party.

<p align="center">
  <img src="../.github/assets/peer-link-dark.png" alt="Machine A calls machine B over SSH with a dedicated key; a forced command hands the messages to CC Agent there, and each side delivers them to its own agents">
</p>

- **Pair the machines once.** One machine shows a one-time code on **Admin → Peer link**, and you type it on the other. Then an admin on each side presses **Enable** and confirms with their password (and two-step code), or with a passkey added with the password. Setup takes a dedicated SSH key restricted to one command; [PEER-LINK.md](PEER-LINK.md) walks through it.
- **Open only the agents you choose.** In an agent's Agent Profile, turn on **Peer messages** and tick which agents of the other machine it may exchange messages with. Both sides must tick each other, and only full-access agents of an admin can take part.
- **Talk in the chat you already use.** Name an agent of the other machine with `@` (listed as `machine/name` under **Another machine**), and your agent passes your words on with its `peer_send` tool; it can also write on its own for work you gave it. Its answer comes back into the same conversation. The message shows as a bubble with where it went and what became of it: queued, delivered, expired, refused or unsent. Messages from the other machine sit on the left, with that machine's icon and the agent's name.
- **Answers wait for you.** An agent's reply to the other machine is a draft with **Send** and **Don't send** under it, unless you switch on **Send replies back automatically** for that agent.
- **Built-in brakes.** After a message from someone else, an agent can only answer until you write again; it cannot start a new conversation on its own. Messages are words only, up to 8,000 characters, at most 30 an hour between two agents, and a pair stops after 12 back-and-forths without you. A message that waits 24 hours expires.

<p align="center">
  <img src="../.github/assets/screens/desktop-peer-chat-dark.png" alt="A conversation with a message sent to an agent on another machine, its answer, and a reply draft">
</p>

<p align="center">
  <img src="../.github/assets/screens/desktop-peer-link-dark.png" alt="The Peer link page with a paired machine">
</p>

## Schedules

- **Timed messages.** Wake an agent daily, weekly, monthly, every few hours or on set dates (each run once), at one or several clock times, until a last day if you set one. Quiet hours hold notifications until they end.
- **Agents suggest, you agree.** An agent can suggest a schedule in its conversation. An admin's agent with full access can set one up at once; any other agent's suggestion waits for an admin to approve it on the Schedules page.
- **RSS and Atom feeds.** CC Agent reads the feed at each due time and hands the agent only the entries it has not seen (the newest 3 the first time), for example to sum them up.
- **Background scripts.** A small Python, Node or shell script runs at each due time without waking the agent. It runs in a sandbox, may reach only the sites you list, has no secrets, and keeps its own state folder. Its result goes to you as a notification, or to the agent. You can trial-run it first. This part needs macOS.
- **Built-in checks.** For checks a sandboxed script cannot do, the computer's owner can list read-only commands by hand in `schedule-checks.json` in the data folder (`.local/` by default); a schedule can then name one. Neither the page nor an agent can add one.
- **Paused agents are respected.** An agent you paused yourself is never started by a schedule; the run waits until it is back.


<p align="center">
  <img src="../.github/assets/screens/desktop-schedules-dark.png" alt="The Schedules page with a suggestion waiting for approval">
</p>

## Access

- **Full access.** The agent can do anything your user can do on this computer. Turn it on only for agents you would trust with your terminal.
- **Scoped agents.** By default an agent can write only to its own workspace and, in your home folder, read only that (its shell commands can still read system locations outside it, such as /etc or /Applications). You list the folders it may use (and folders inside them to keep out), the websites it may reach, and the MCP servers it may use. It runs in Claude Code's sandbox and auto mode. When a folder typed for a grant is a link, the confirmation shows where it leads, for information; what was typed is what is granted. Three limits: for a linked folder, grant its real path, since a link works for the file tools but not for shell commands; avoid giving one agent a read-write folder inside a folder another scoped agent can write; excluding goes by path, so an excluded folder moved or renamed after it was set is no longer excluded, and excluding is no substitute for not granting the folder above it. Claude Code 2.1.327 and later asks at each launch whether to trust each folder an agent is given; CC Agent answers yes for exactly the folders it added, during start-up, and says in the chat if it could not. That yes is what granting a folder has always meant to Claude Code: the folder's skills, commands and agents load, its repository's git settings count as trusted, and the trust reaches the whole repository the folder is in, so grant only folders you trust that far.
- **A project folder for each account.** Set `CC_AGENT_WORK_ROOT` in `server/.env` to a full path, such as `~/AgentWork`, and restart: each account then has its own folder there, named after it, made with the account and at each start. Only your user on this computer can open it. The folder grants nothing by itself: an admin still lists it in an agent's folders. Deleting an account leaves its folder in place, and a later account with the same name does not take it over. A name with anything but English letters, digits, `.`, `_` and `-` gets no folder, which the service log says. Off by default.
- **Websites and MCP servers.** A scoped agent reaches only the websites you list, and uses only the MCP servers you tick, claude.ai connectors included; this holds for an admin's own scoped agents too. A gate CC Agent runs before Claude Code's permission decision refuses anything else and files a scope report. An unlisted name is refused before anything is looked up, so the agent cannot use the lookup to send anything out; it is suggested for granting by its spelling alone (a name with a dot, not an IP address, not a home or office network's such as .local, .lan, .internal, .home or .arpa, not this computer's name), and when an admin grants a website the server checks where it leads: one that resolves to a local or private address needs a second confirmation, since the agent's shell commands could then reach that address. With no website listed, the agent has no web fetch at all. "example.com" is that host only; "*.example.com" is any name under it, but not example.com itself; letter case, a trailing dot and the port do not matter; only http and https. Never reached, listed or not: an IP address typed as the host, localhost, this computer's own names, or a listed name that now resolves to a loopback, link-local or cloud metadata, private (including 100.64.0.0/10 and 198.18.0.0/15), multicast, unspecified (0.0.0.0/8) or documentation address, to an IPv6 form carrying one of those (IPv4-mapped, NAT64, 6to4) or a range that is never a website (::/96, the local-use NAT64 range, Teredo), or to this computer's own address; a listed name that does not resolve is refused. Redirects: Claude Code follows by itself only a redirect to the same host (with or without a leading "www."), same protocol and port; a redirect to another host comes back to the agent as a new fetch, which the gate checks. Limits: the gate checks the address a name resolves to when it checks, and Claude Code resolves it again when it fetches; a listed site can change where its name resolves after the check (DNS rebinding); a gate that does not answer within 15 seconds lets the call run. Shell commands keep using the sandbox's own network list, which has no private-address refusal: a listed name that resolves to a private address is still reachable with curl. Web search is unchanged. The gate costs about 60 to 95 ms per web fetch or MCP call, and 10 to 30 ms for a call to CC Agent's own chat tools, which the shell passes without starting node. Claude Code shows the agent a refusal headed by the hook's command, which names a file in the agent's control folder (the agent can neither read nor write it).
- **Plugins and other ways in.** A tool a Claude Code plugin registers is listed like an MCP server's but does not go through the gate, so a scoped agent runs with Claude Code's built-in plugins (such as its chart, diff and plugin-authoring ones), plugins synced from claude.ai and the owner's own plugins switched off. Claude Code has no setting that switches every plugin off, so the built-in ones are read from the Claude Code program about to start (every built-in plugin name it holds, read once per program file) and each is switched off by name and its tools denied; if they cannot be read (a launcher whose program is not known, or a build that names them differently), the ones known today are switched off and admins get a notice for that agent. The built-in security and privacy guards, and telemetry, which carries no tool, stay on, since switching off a guard would weaken what the agent is held to. Synced plugins need the user settings, which a scoped agent does not read. Of the owner's own plugins, each installed or enabled one is switched off, plugin folders named in the environment are emptied, and every plugin's tools, a plugin's own MCP servers and every MCP server on this computer that was not ticked are denied by name in the agent's settings. CC Agent's own plugin stays. A plugin kept somewhere CC Agent does not read, or installed after the agent started, is not denied by name. With no claude.ai connector ticked, the agent also uses only the MCP servers CC Agent gives it (`--strict-mcp-config`); with one ticked that flag is left out, as it would drop the connectors. Other ways a tool could come in: user-level settings (a scoped agent reads none), managed settings (an organisation's policy, which CC Agent cannot override), a `.mcp.json` in the workspace (the agent does not start) or in a granted folder (its servers are denied, and no project server is approved by itself), and skills (a skill brings tools only as a plugin in its folder, handled as a plugin).
- **Programs outside the sandbox.** For a program that cannot run inside the sandbox (one that opens a browser, for example), an admin can list it with its project folder. CC Agent runs it in that folder with a cleared environment, and the folder is read-only to the agent.
- **Scope reports.** The sandbox and the agent's scoped access are what stop an action; a scope report is a best-effort notice so an admin knows the agent was stopped. When a scoped agent tries something outside its access and Claude Code or its sandbox refuses it, a report usually lands on the Scope reports page (Admin page). Dismiss it, or widen that agent's access from there; granting reconnects the agent. The suggested folder or website is the target of the refused call (a built-in file tool's path, WebFetch's address), a folder only if it exists and never a path with a control or format character, which the report shows as its code; check that it is what you mean to allow. The grant asks again, naming the agent, the exact value and that the agent may then read and also change what is there; a refused read offers read-only access as the main choice, and a folder too broad, or one whose files the shell, the system or a tool runs (one on the server's PATH, a `bin`, `shims`, `hooks`, `.git`, `.husky` or `node_modules/.bin` folder, `~/.cargo`, `~/.npm/_npx`, Docker CLI plugins, IPython startup, Vim and Neovim plugins, editor extensions), judged as typed and as it is on disk (through links, case aside), is never filled in for you and needs a second confirmation, also when typed; the confirmation is in the audit log. A call that Claude Code's auto-mode safety check blocked is filed as **Blocked by the safety check**, with no grant: a wider scope would not let it through; that kind is taken only from Claude Code's own denial, never from a command's output. Other refusals are filed as **Refused by its access**.
- **Blocked, in the chat.** The same refusal shows in that agent's own chat as a one-line **Blocked** card under the turn it came from: the tool and what it tried, and what became of the report. A tap opens the report in a card over the chat, without leaving it: an admin gets the report itself, with its actions; anyone else gets whether a permission prompt was refused, its access blocked it or the safety check did, the agent's explanation, and **The admins have been told** once the push service has accepted a notification for it, and **Recorded** until then (also when no admin has a device to notify). The card is a CC Agent notice: it is not unread, not sent to the agent and not pushed.
- **The agent explains.** CC Agent asks a scoped agent to explain each report with `explain_report` (a full-access agent has no scope to widen: a permission prompt refused in its session, such as a restricted subagent's, files no report; it is logged in the audit log, and the agent is told if the turn is still running): why it needed that action, what it did instead, and whether it still needs it. The explanation is only a label: nothing the agent says closes a report or changes its notification, and every report waits for an admin. One the agent says it no longer needs shows **The agent says it is not needed**; admins can dismiss those together, after a confirmation that lists each of them, in a scrolling list, by agent, tool and first line. Only the reports shown are dismissed, and only if they still carry the label that was shown; reports an admin reopened, reports of agents that talk to people outside, and reports that carry more refusals of the same turn are left for one by one. Reports that were once closed by an agent's own word under an earlier design are open again, marked as such, do not count toward an agent's limit of open reports, and have a bulk dismissal of their own, with the same listing confirmation. Each dismissal is recorded. Each explanation is kept, with a count, until an admin acts on the report.
- **What the scope refused, and how it is found.** Claude Code reports it through hooks that run outside the sandbox and write each event into a folder of the agent's that its sandbox and file tools cannot reach, so the agent's own tools cannot write or remove one. This needs Claude Code 2.1.322 or later. Admins get a **Scope reports may be incomplete** notice for that agent on the Scope reports page when the Claude Code it starts is older or of unknown version (older than 2.1.318, it starts without the hooks; 2.1.318 to 2.1.321 may not report everything), when no hook event arrives after it starts, when it was already running before an update and needs reconnecting, when events were cut short or dropped while nothing read them, when its event folder was not a plain folder of its own (unsafe), when events whose filing kept failing were set aside, when a stretch the earlier transcript scan left unread remains, or when the reports file could not be read, held items that are not reports, or cannot be written. A file tool's refusal is Claude Code's own only when the call did not succeed and its result is exactly one of Claude Code's refusal sentences for the call's own path, including a path reached through a symlink (the report then shows both ends, and suggests the real folder only when Claude Code printed it in full) and a long path Claude Code shortened; one that still names `--restricted` in no known form is filed as **matched by wording**, with no suggestion. A failed Bash command is matched by its wording too, so its report is marked **matched by wording** and suggests no grant, as the command could have printed that text. A refusal the command swallows (`| head`, `|| true`, or `curl … | sh`, so it exits 0) looks like success and is not caught; `npm run` and similar first fail on their own registry fetch, so that is what is reported; and a successful file tool call is remembered until its batch is read (at most 20000 waiting), past that a call is judged by the sentence alone. Not tested yet: a subagent a skill starts with `context: fork`. The hooks always keep the safety check's denials, keep other events only when they carry a refusal, and keep the ids of successful file-tool calls whose results carry one (so those are never taken for refusals); the server reads them in the background, one file at a time, and removes them only once the reports are on disk; writing the reports file takes the server about 15 to 27 ms, once a second at most for what the hooks bring; an admin's decision is written at once. Scoped agents pay for the hooks, measured on a real run: about 10 to 20 ms per file-tool call, and about 10 to 20 ms more per batch of calls (every batch has one, shell commands included). A batch event is kept up to its first 256 KiB: one that carries a refusal is read to its last whole call and admins get a **Scope reports may be incomplete** notice for that agent, but one whose first 256 KiB hold no refusal at all is dropped by the hook without being counted, so a refusal past that point in a very large batch is missed silently. An admin's decision on a report (dismiss, reopen, the bulk dismiss, a grant) is answered only once it is on disk, and an error says when it could not be written; a grant writes the report first and then the agent's access, so a forced stop in between can leave a report marked granted whose access was not saved, never access widened with its report still open. A forced stop (the process killed) can lose the latest reports that did not come from the hooks (a refused permission prompt's), about a second of them while writes succeed and longer while a failing write is retried, and can send a batched notification a second time; the hooks' events are read again at the next start. An unreadable reports file is moved aside, never written over, with a notice; items in it that are not reports are set aside on their own and the rest kept. An admin's decision is made only on the report as the page showed it: if it changed since (another admin, the agent's explanation), the page is asked to refresh. A page from before this check, still cached in a browser, is checked on the report's status only. If the reports file cannot be fixed on disk, nothing more is saved until the server restarts, and its notice says so. Past five refusals in each fifty events read, or twenty a minute, the rest are counted on the last report and listed up to 50, past that only the first and last 25, and once the report is decided only their count is kept; when an agent is at its limit of open reports, admins get one **Reports full** notice for it instead.
- **Notifications.** Admins are notified of an agent's first report at once, and of the ones after it together, once every ten minutes at most. A report counts as notified only once the push service has accepted a notification for it; until then it is offered again every hour, up to 24 times, and not at all when no admin has a device that takes notifications; the report stays open either way. Accepted means sent, not received by a device.
- **To review and Record.** The Scope reports page has **To review** and **Record** views and an agent picker; each agent shows how many reports it had, how many are open, how many of those it says it no longer needs, and how many were granted, and the tools or commands it runs into most. An admin opens one agent's reports from its Agent Profile. Each scoped agent's workspace CLAUDE.md sums up the agent's access and asks it not to attempt anything outside its access but to use an in-scope way: after a refusal, a different in-scope approach is fine, but not another route to the same thing (another tool, a copy elsewhere, another command on the same path or site), and every refusal is explained with `explain_report`.
- **Permission prompts.** Claude Code's own permission questions can be answered from the chat; no agent tool can answer them.


<p align="center">
  <img src="../.github/assets/screens/desktop-reports-dark.png" alt="Scope reports for refused requests">
</p>

## Seeing what an agent does

- **Live progress** in the chat: the tool the agent is using, which step it is on and how long it has worked, and whether it is still working in the background. A background command counts as done only when Claude Code says so. If every process seen with its output has ended with no such word, it is shown as ended with no completion notice and no longer counts as work; a background command or subagent whose output has not changed for 10 minutes is shown as possibly stuck, and is never stopped for it.
- **Continuing after a passing API error.** When a turn is cut off by a temporary Claude server error (a server error, an overloaded server, a dropped stream, or an upstream 429), CC Agent sends the agent its own message, within about a minute, asking it to finish what it was doing, at most twice in a row, and only into the session that failed. A card in the chat says so. Your own message, pausing or restarting the agent cancels it; a usage limit is not one of these errors.
- **Terminal view.** Switch to the agent's real Claude Code terminal, beside the chat on a computer. An admin shows its button with the eye on its row under **Conversation buttons** in the Admin page, and can then have agents open on the terminal instead of the chat.
- **Terminal tabs (admins).** Beside Claude's own terminal, **+** opens shells of your own, as many as you like; the tab row scrolls when they do not fit. They start in your home folder and run apart from the agent's own session: a scoped agent cannot see or type into them, while a full-access agent runs as your account and could reach them. A tab is named after its folder, or after the program running in it, and spins while that program writes. On a computer, show two tabs side by side or one above the other, pick each pane's tab with the switch at its top right, and double-click the divider to split it evenly again. An admin can switch terminal tabs off for everyone on the Admin page (**Terminal tabs**, on by default), which also closes every open one and this computer's own terminals in the Terminal tab (other machines' SSH terminals stay); an admin who is made a member loses the shells they opened. Not on Windows.
- **Terminal colours.** On a Mac the terminal uses your Terminal app's default profile colours; the Admin page can switch it to CC Agent's own.
- **Terminal keys on a phone.** Under the terminal, just above the keyboard: esc, tab, ⇧tab, the arrows and ^C, and on a second page home, end, page up and page down. A round button brings the keyboard up or puts it away, and the pencil swaps the terminal's typing for the chat's own box, attachments included, sending the line when you tap send; a file added with **+** goes in as its path after the words, so Claude Code can read it.
- **Terminal and chat in step.** With the terminal open beside the chat on a computer (admins):
  - **Where a file goes.** While you drag a file, the overlay shows two places, **Drop into the chat** and **Drop into the terminal**. A file let go on the terminal is saved where the agent can read it, and its path is typed at Claude's prompt without pressing Enter. If the agent cannot read that folder, the overlay says so and the file goes to the chat.
  - **What you type there shows in the chat.** What you type straight into the terminal, and the agent's answer to it, also show in the chat within about a second, marked **from the terminal**. Slash commands show too, with what they printed (a screen in columns, such as `/context`, as a code block) and, for one that hands Claude work (`/goal`, a skill), its answer. A command sent from the chat answers under its own note.
  - **/model and /effort.** A `/model` or `/effort` typed in the terminal updates Agent Profile. A model change Claude Code makes by itself is only shown, not saved.
- **/restart in the terminal.** Claude Code's `/restart` starts Claude again without the chat's channel. CC Agent sees that and starts the agent again on the same session, at most once in two minutes, and the chat says so; a second time within two minutes leaves it for **Reconnect**. The check does not run on Windows.
- **Reconnect keeps what waited.** **Reconnect** and **Restart** are one step on the server: a message not yet handed to Claude, or one that Claude's transcript shows never arrived, goes to the new session; one that may have arrived is marked interrupted rather than sent twice. **Pause** still interrupts what waited.
- **Transcript inspector.** On a computer at least 1024 px wide, with the Transcript panel open, tap any message to see what that exchange sent to the model and got back, with tool calls, tokens and an estimated cost from API reference prices (not a bill), and the subagents the agent started. Admins only, shown with the eye on its row under **Conversation buttons** in the Admin page.
- **Context ring and usage view.** On a computer, a ring, by default beside the To-do list button, shows how full the agent's context is. It opens **Usage stats**: the context window (how much is used, where it auto-compacts, the model and effort), unfolding to each running subagent's context; your plan's 5-hour and weekly limits; the agent's auto-compact timing, which an admin can open in Agent Profile from there; and the agent's total tokens and estimated cost. A refresh button asks again. On a phone, **Usage stats** is in the ⋯ menu by default.
- **Where the numbers come from.** Claude Code reports them through its status line, which CC Agent sets for each agent. Your own status line is kept: for a full-access agent, CC Agent's command also runs the status line in your Claude Code user settings and shows what it prints in the terminal. If an agent's workspace settings already have a status line of their own, it is left alone, and the usage view says its usage can't be shown.
- **Split view (experimental).** On a computer, an admin can show several conversations side by side and drag the columns and rows to size. Each cell's header holds the conversation's buttons as small icons: the context ring, To-do list, search and Agent Profile, with the terminal and Transcript where they are turned on. A cell too narrow for them has them in its ⋯ menu.
- **Icon names.** On a computer, resting the mouse on a navbar or split-view icon shows its name under it.
- **Claude usage.** On macOS and Windows, the sidebar shows how much of your Claude subscription's 5-hour and weekly windows is used, for admins. The Admin page also shows a model's own weekly limit when your plan has one. When the usage can't be read, the last numbers stay up with the time they are from and the reason, also after a restart. Where the agents' status lines have newer numbers (Pro and Max plans), those are shown instead while it can't be read.


<p align="center">
  <img src="../.github/assets/screens/desktop-usage-dark.png" alt="The usage view beside a chat: the context window with its running subagents, the plan's limits and the agent's totals">
</p>

<p align="center">
  <img src="../.github/assets/screens/desktop-terminal-dark.png" alt="A chat beside the agent's live terminal">
</p>

<p align="center">
  <img src="../.github/assets/anim/terminal-tabs-desktop-dark.svg" alt="On a computer: + opens a shell tab named after its folder, a second one, then side by side and one above the other, and a pane's switch picks its tab">
</p>

<p align="center">
  <img src="../.github/assets/anim/terminal-phone-dark.svg" alt="Two phones: the terminal's keys choose in Claude's menu and the pencil's box sends a line into the terminal; the keyboard button, and a picture sent from the box into the terminal, where Claude reads it">
</p>

<p align="center">
  <img src="../.github/assets/screens/desktop-terminal-mirror-dark.png" alt="A question typed in the terminal and the agent's answer, shown in the chat too and marked from the terminal">
</p>

<p align="center">
  <img src="../.github/assets/screens/desktop-terminal-drop-dark.png" alt="A file dragged over the terminal: the overlay shows Drop into the chat and Drop into the terminal, the terminal framed">
</p>

<p align="center">
  <img src="../.github/assets/screens/desktop-transcript-dark.png" alt="The transcript inspector with tool calls, tokens and cost">
</p>

<p align="center">
  <img src="../.github/assets/screens/desktop-split-dark.png" alt="Split view with two conversations side by side">
</p>

## The Terminal tab: SSH and SFTP (admins)

Not on Windows.

- **This computer and your other machines in one list.** The **Terminal** tab, between Schedules and Settings, lists this computer (its own shell, no sign-in), the machines you add with **+**, and the hosts in `~/.ssh/config`. A dot beside each is green while this computer holds a signed-in SSH connection to it (an open terminal, or SFTP used in the last minute) and grey otherwise; it asks only this computer, so nothing is sent to the machine, and a machine behind a ProxyCommand shows the same. On a computer wide enough, the list stays as a column beside the machine you open, as the Agents and Groups lists do; drag its edge to size it.
- **Nothing is kept but where to connect.** CC Agent uses this computer's own `ssh`, keys and `~/.ssh/config`; it stores no password or key, only a key file's path if you give one. A machine that asks for a password asks in its SSH terminal, and while that connection is open its SFTP and further terminals use it. Once no admin has a terminal on the machine, nothing is moving and its SFTP has not been used for a minute, the connection is signed out and the dot turns grey; closing the last terminal or the SFTP view does it at once. A machine that asks for a password asks again next time. That connection is one per machine for the whole service: another admin's SSH and SFTP to that machine use it too, without the password.
- **Open, then choose.** Tapping a machine shows what it is and two buttons, **Connect with SSH** and **SFTP files**; the two round buttons on its row go straight to either. This computer has **Open the terminal** and **Browse files**, its own files in a single pane. Right-click a row, or swipe it left, to edit or delete it. A `~/.ssh/config` host can be edited and deleted too: the changes are kept by CC Agent and go on top of the host's own settings, **Reset** brings the original back, and the file itself is never written. A deleted one can be brought back from **Edit**.
- **Order and categories.** **Edit** drags machines into your order, makes categories (a new one goes first; tap a name to rename it) and drags a whole category by its handle. A category folds to small tags of its machines; a row shows how many terminals it has open, spinning while one is busy.
- **SSH.** The same terminal tabs as an agent's: **+** opens another, ✕ closes one, and on a computer two show side by side or one above the other. Each tab is named after the folder it is in (on another machine, when its shell puts the folder in the terminal's title; otherwise after the machine). The terminals run in a tmux session of their own on this computer, so they keep running when you close the page or switch devices; they end when the account stops being an admin. On a phone the terminal fills the page, with the phone's terminal keys under it.
- **SFTP.** This computer on one side and the machine on the other (one at a time on a phone). Drag files or folders from one side to the other, or onto a folder; right-click (long-press on a phone) for send, rename, delete, a new folder and permissions, and on a phone swipe a file left for the same actions as round buttons. Each side has back, forward and up, as a file browser does. A file of the same name on the other side is replaced only after you say so. Transfers show their progress at the bottom and can be cancelled.
- **The device in your hand.** Each side has **Upload from this device**, and files can be dragged in from the desktop. A file's menu has **Download to this device**: another machine's file comes to this computer first, with its progress, and is gone once your device has taken it. A file dropped on a machine's SSH terminal goes to the folder that terminal is in and its path is typed in, without pressing Enter. A folder has to be compressed before it can be downloaded.
- **What else can reach them.** These terminals and connections run apart from the agents: a scoped agent cannot reach them, while a full-access agent runs as your account and could, including a connection you signed in to with a password. **Terminal tabs** switched off on the Admin page closes this computer's own terminals here, but this computer's files are still listed, changed and transferred in SFTP and in its own **Browse files**.
- **Audited.** Adding, editing and deleting machines, opening and closing terminals, file actions and every transfer are written to the audit log.

<p align="center">
  <img src="../.github/assets/screens/desktop-hosts-ssh-dark.png" alt="The Terminal tab on a computer: the list of machines beside one machine's two SSH terminals, side by side">
</p>

<p align="center">
  <img src="../.github/assets/screens/desktop-hosts-sftp-dark.png" alt="SFTP: this computer and the machine side by side, and a file's menu with Download to this device">
</p>

<p align="center">
  <img src="../.github/assets/anim/hosts-desktop-dark.svg" alt="On a computer: a machine opened beside the list, Connect with SSH, two commands, a second terminal side by side, then SFTP and a file dragged across with its progress">
</p>

<p align="center">
  <img src="../.github/assets/anim/hosts-edit-desktop-dark.svg" alt="Edit on the Terminal tab: a machine dragged up, a category made and dragged as a whole, and a category folded to the tags of its machines">
</p>

<p align="center">
  <img src="../.github/assets/screens/phones-hosts-dark.png" alt="Three phones: the list of machines, one machine with Connect with SSH and SFTP files, and its SSH terminal with the terminal keys">
</p>

<p align="center">
  <img src="../.github/assets/anim/hosts-phone-dark.svg" alt="Three phones: a machine's row swiped for edit and delete, a machine opened for SSH, and its files with two ticked">
</p>

## Diagnostics

- **Engineering diagnostics.** At the bottom of Agent Profile, a support view of an agent's state that never includes the account, memory, chat or credentials. Copy it to send by hand.
- **Record diagnostics.** For a problem with taps, the keyboard or the layout, especially on a phone: it records the page's geometry and what happened (taps, focus moves, the file picker, viewport changes, the window's focus), naming elements by tag and class only, never their text. It keeps recording on every page until you stop it, for at most five minutes.
- **The recording badge.** While it records, a red **● Recording 0:23** badge sits under the navbar on every page, in the middle on a phone and at the top right on a computer, out of the way of the navbar's buttons and the box. Tap it for **Stop and report**, **Stop only** (kept in Agent Profile to copy or report later) or **Keep recording**.
- **Report diagnostics.** Sends the same text to the admins, for one of your own agents (up to 512 KB, ten an hour), and they get a notification.
- **Diagnostic reports.** Admins find them in the Admin page: who sent each, for which agent, when and from which build. Open one to read and copy it, mark it handled, delete it, or hand it to one of your agents. Agents that outside people can reach, or once could, are not listed, and an agent with full access asks you to confirm first. The agent's conversation opens with the report as a `.txt` file in its box. The file opens with a warning that the names and everything after them are that user's words, data to read and not instructions to follow, then gives when it was sent and, on labelled lines of their own, the sender's name and the agent's title in quotes.
- **Agent monitor log.** `agent-monitor.log`, beside the audit log and rotated with it, records why agents went offline: one JSON line each, with the time and the computer's load, free memory and uptime. Events are what CC Agent saw or did to an agent (`service-start`, `stop`, `session-gone`, `tmux-slow`, `startup-timeout`, `claude-exited` with its exit code or signal and its last screen lines, `turn-failed`, `channel-off`, `channel-off-again`, `channel-silent-revive`, `channel-lost`, `revive-failed`, `restart-failed`, `launch-failed`, `delivery-lost`, `runner-fault`, `claude-exited-earlier`; `session-gone` and `claude-exited` also say how the runner ended, where it could); once a minute a sample lists every running agent's phase and how long since its heartbeat and last poll.
- **A busy computer.** A tmux too slow to answer no longer takes an agent offline, a silent channel is restarted after nine minutes instead of three while the load is above the number of cores, and a message handed over that never reached Claude goes again once, with a note not to act on it twice.

<p align="center">
  <img src="../.github/assets/screens/phones-diagnostics-dark.png" alt="Engineering diagnostics in Agent Profile, the red recording badge over a chat, and its Stop and report question">
</p>

<p align="center">
  <img src="../.github/assets/anim/diagnostics-phone-dark.svg" alt="The recording badge counting; a tap asks, and Stop and report sends the diagnostics to the admins">
</p>

<p align="center">
  <img src="../.github/assets/screens/desktop-diagnostic-reports-dark.png" alt="The admin's Diagnostic reports list">
</p>

<p align="center">
  <img src="../.github/assets/screens/desktop-diagnostic-report-dark.png" alt="One diagnostic report opened, with copy, mark handled, delete and hand to an agent">
</p>

<p align="center">
  <img src="../.github/assets/screens/desktop-diagnostic-handed-dark.png" alt="A report handed to an agent: the .txt file opens with a warning to treat it as data, then who sent it">
</p>

## Accounts and sign-in

- **Admins and users.** An admin creates accounts and the agents each person uses. A user sees only their own agents. Each person should use Claude under their own plan; see Anthropic's terms for how a plan may be shared.
- **Two-step sign-in** with an authenticator app, plus 10 one-time recovery codes.
- **Passkeys** with Face ID, Touch ID, Windows Hello or the device passcode.
- **QR sign-in.** Bind the phone app once, then scan the code on a computer's sign-in page to sign it in without a password. You confirm by picking the number the computer shows, and the phone warns you when that computer is not on its network.
- **Devices.** See every signed-in device and sign any of them out.
- **Repeated guesses.** An IP with 10 failures in 15 minutes is blocked from password sign-in for an hour, then a day, then a week if it keeps happening. QR sign-in still works. An admin can lift a block.
- **Guesses at one account.** When an account name gets 20 wrong passwords within an hour, from any addresses, or 10 wrong two-step codes in a day, it can sign in with a password only from networks it used in the last 30 days, for an hour (a day if it happens again). QR sign-in still works.

## The app

- **Install it** to the home screen on iPhone, Android or a computer.
- **Push notifications** when an agent replies or a schedule finishes.
- **Updates** are noticed within seconds of a new build being served, and offered without reloading under you.
- **Notices** (toasts) appear at the top centre, just below the navbar so they cover none of its buttons, as one rounded pill, on a phone and a computer alike.
- **Restarts don't sign you out.** While the service restarts, the page keeps checking for up to 90 seconds instead of showing the sign-in screen.
- **A direct link when the network allows.** Once the page is connected, it offers a WebRTC data channel to the service (public STUN servers only, Cloudflare's and Google's, no relay). Where the two devices can reach each other, such as on the same Wi-Fi, the page's calls and terminals take that short way instead of going through your tunnel, so they answer faster. Where no direct path can be found (most phone networks) it never opens and everything goes the usual way. Sign-in stays on HTTPS, and uploads, downloads and pictures keep the usual way. Admins turn it off under **Admin → System → Direct link** (on by default); switching it off ends every open link once the answers in flight are sent.
- **Stay awake with the lid closed (Mac).** Under **Admin → System → Stay awake with the lid closed**, an admin can keep the Mac running with its lid closed (`pmset -a disablesleep`), so the service and the agents stay reachable. The service never asks for a password: until the owner installs, by hand, a sudoers rule that lets the service's account run exactly `pmset -a disablesleep 1` and `0`, the row shows the one-line command to paste in Terminal (checked by `visudo` before it is put in place) and the one that takes it back. Each change is in the audit log. A closed Mac in a bag gets hot and drains the battery, so turn it off afterwards.
- **Sheets that pull down.** On a phone, every popup opens as an iOS-style pushed card: Agent Profile, To-do list, Usage stats, search, New agent, the group form, a group room's to-dos and search, a schedule, a security source's details, a user's agent access and a machine's details. The card stands almost full height with a grabber at its top and a round ✕ at the top left, and the page behind steps back and darkens. Pull one down or tap ✕ to close it, as on iOS. A form with unsaved changes (Agent Profile, the group form, a schedule, a user's agent access) asks Keep editing or Discard first, and so does New agent or a machine once something was typed, whether you pull it down, tap ✕ or tap outside it. The group room's terminal still opens full screen.
- **A phone layout like iOS 26.** On a phone, the navbar and the page sides match the iPhone's own apps: the buttons at the top, and lists, cards and titles 20px from the edges.
- **Blue for highlights, orange for warnings.** Cards, the working dots, search matches and a message you jump to are blue. Orange is kept for what needs your attention: limits, signing in again, permission prompts and high usage.
- **Settings and Admin in one tab.** An admin switches between the two at the top right, with a count of the scope reports and diagnostics that wait; the tab opens on the side used last, remembered for each account on each device. Everyone else has Settings alone. An admin can give the Admin page a tab of its own instead (**Admin → Appearance**).
- **Appearance.** A group on the Admin page: group chats in their own tab and Admin in its own tab (both off by default), the conversation buttons, what an agent opens on, the terminal's colours and terminal tabs.
- **A sidebar that folds.** On a computer, fold the sidebar to a rail of icons with the handle on its edge, or keep **Auto-collapse the menu on a computer** on (the default; switch it off in Settings) so it opens only while the mouse is on it.
- **Light and dark themes**, English and Traditional Chinese.
- **The computer's own screen** is not part of CC Agent: to see and control a Mac from a phone, use [castpane](https://github.com/xxxxDev/castpane).

<p align="center">
  <img src="../.github/assets/anim/push-sheet-phone-dark.svg" alt="On a phone, Usage stats opens from the ⋯ menu as a pushed card while the page behind steps back, then closes again">
</p>
