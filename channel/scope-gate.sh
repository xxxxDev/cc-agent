# CC Agent's scope gate, the shell in front of channel/scope-gate.mjs: a call to CC Agent's own
# executive server goes through at once (most MCP calls are its, and node would cost each one
# tens of milliseconds); every other call the hook is given goes to the gate, which decides.
#   /bin/sh scope-gate.sh <node> <scope-gate.mjs> <spool> <scope-hook.sh> <rules.json> <marks>
# <marks>: a folder that gets an empty file for each executive call let through, here or by the gate,
# before the call goes on. A call that arrives without one tells CC Agent that this Claude Code does
# not run the gate (server/scopeHooks.js gateArrival); so one whose mark cannot be made is not run.
# Anything that goes wrong refuses (exit 2): this hook never lets a call through by failing. Not
# answering is one way to fail (Claude Code lets a call go on when a hook reaches its time limit,
# unless told to block it, channel/runner.mjs), so nothing here waits without a limit: 4 s for the
# call's first bytes and 9 s for the gate, together under the hook's own 15 s. The end of the input
# in particular may never be seen (macOS can miss waking a read for it).
PATH=/usr/bin:/bin
LC_ALL=C
export PATH LC_ALL
# 3 is the call, 4 what a program run by within finds as its fd 3, 5 where its errors go (Claude
# Code shows them to the agent). The shell's own notes on the jobs it ends are dropped.
exec 3<&0 4</dev/null 5>&2 2>/dev/null
# within <seconds> <program> [arguments]: the program with the call as its input, killed when the
# time is up (124). Only the program itself is killed: what it started ends on its own (dd and cat
# start nothing; the gate only the hook that files a refusal, which it gives 2 s). The timer is
# waited for here and the program in a subshell, which ends the timer when the program is done
# first, by KILL (128 + 9), which nothing can have set it to ignore. A timer that ended any other
# way, or could not run, counts as time up.
within() {
  sleep "$1" </dev/null >/dev/null 3<&- 4<&- 5>&- &
  timer=$!
  shift
  {
    trap 'kill -9 "$job"; exit 124' TERM
    "$@" <&3 2>&5 3<&4 4<&- 5>&- &
    job=$!
    wait "$job"
    code=$?
    kill -9 "$timer"
    exit "$code"
  } &
  worker=$!
  wait "$timer"
  [ $? -eq 137 ] || kill "$worker"
  wait "$worker"
}
# A call that could not be checked is not run either, but it is no refusal by the scope: the agent
# is told so and may try once more (as scope-gate.mjs words it), and a byte in the spool counts it
# for the admins (server/scopeHooks.js).
spool=$3
unchecked() {
  { printf x >>"$spool/unchecked.count"; } 2>/dev/null
  printf "CC Agent check: %s, so this call was not run. This is not a refusal by your scope. Try the same call once more; if it happens again, leave it, go on with what does not need it, and tell the user that CC Agent's check did not answer.\n" "$1" >&5
  exit 2
}
# Only the call's first 2 KiB at most is looked at here (Claude Code's own fields come first,
# tool_name among them); matching in the shell takes time that grows with the square of what it
# reads, and what the agent puts in a call is not bounded. dd takes what one read gives, so a short
# call is not waited on for more.
h=$(within 4 dd bs=2048 count=1 5>/dev/null && printf x)
case $h in *x) h=${h%x} ;; *) unchecked 'the call did not arrive in time' ;; esac
# A quote inside any string is escaped, so "tool_name" with a colon after it can only be a key. The
# first one is Claude Code's own field when nothing before it is the tool's input (an MCP tool's
# input may have a key of that name) and every object opened before it is closed again: the pairs
# are taken out one by one, the first closed first. Anything else (another spacing, a second one
# before the input) is for the gate to decide.
t=${h#*\"tool_name\"}
case $t in "$h") t= ;; ':"'*) t=${t#??} ;; ': "'*) t=${t#???} ;; *) t= ;; esac
p=${h%%\"tool_name\"*}
case $p in *\"tool_input\"*) t= ;; esac
p=${p#*\{}
while case $p in *\{*\}*) ;; *) false ;; esac; do q=${p%%\}*}; p=${q%\{*}${p#*\}}; done
case $p in *[{}]*) t= ;; esac
case ${t%%\"tool_input\"*} in *\"tool_name\"*) t= ;; esac
# The tool's name ends at the next quote (without one it is cut, and the gate decides); the
# executive server's tool, whose name holds no other "__", passes here, as the gate would pass it
# (a name of other characters is for the gate, which can write any as a file's name). That is decided
# whatever follows, so the rest is only read away, for 2 s at most, and the mark made last.
case $t in *\"*) n=${t%%\"*} ;; *) n= ;; esac
r=${n#mcp__executive__}
case $n in mcp__executive__?*) case $r in *__* | *[!A-Za-z0-9_-]*) ;; *)
  within 2 cat >/dev/null 5>&1
  [ -z "$6" ] || { [ -d "$6" ] && [ ! -L "$6" ] && printf '' >"$6/$r.$$"; } || unchecked "CC Agent's own mark of the call could not be written"
  exit 0 ;; esac ;; esac
# The gate reads what was read here first, from its fd 3, and the rest of the call from its input.
printf '%s' "$h" | within 9 "$1" "$2" "$3" "$4" "$5" "$6" 4<&0
case $? in
  0) exit 0 ;;
  2 | 142) exit 2 ;;  # 142 (128 + SIGALRM): the gate has said that it could not check the call
  124) unchecked 'the call could not be checked in time' ;;
  *) unchecked 'the call could not be checked' ;;
esac
