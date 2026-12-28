#!/usr/bin/env python3
"""PreToolUse guardrails for rules a script can check, so they need no prose in skills.

  agent-model      an Agent call with no `model` is denied, except subagent_type fork (model-allocation-policy)
  no-browser-open  a Storybook start without --no-open, any --open flag, or `open <url>` is denied
                   (never-auto-open-browser-tabs)
  one-review       a second code-review skill run in a ticket's session is denied (ticket/reference/
                   claude-project.md): one ticket ran ten full reviews on 2026-12-14
  kill-by-pid      pkill, killall, `kill -1`, `kill 0`, and a kill fed by pgrep, a ps/grep search or an lsof
                   without -sTCP:LISTEN are denied. 2026-12-13: `pkill -f a -u $USER -f b` took the username
                   `m` as a pattern on macOS and quit the user's apps and every session's servers.

  agent-room       an Agent call is denied while this session already has as many agents running as the
                   machine has cores free (cores less the one-minute load, at least one): the number
                   `roadmap/scripts/agents.ts` prints. Every session sees the same load, so it holds what the
                   other sessions' agents use. GUARD_CORES and GUARD_LOAD stand in for the readings in tests.

  heavy-step       inside a project's repo, a command matching one of the `heavy` patterns of its project.json,
                   or the design skill's look.ts, is denied unless it runs through roadmap/scripts/heavy.ts:
                   asked for in words alone, three story sweeps used it and more than thirty did not.

  test-app         inside a project's repo, a command that starts its desktop app (the `testApp` patterns of
                   project.json) is denied unless it runs through roadmap/scripts/hidden.ts, which kills the app
                   the moment it can be seen. The scripts a command runs are read too: a loop in a script file
                   put a window on the user's screen over and over, minutes after the rule was written.

  engine-edit      an Edit or Write to an engine path (workflow/engine.json: skills, rules, hooks, agents) is
                   denied unless this session ran `project.ts edit-engine`, which /workflow-edit tells it to.
                   Ticket and roadmap sessions therefore cannot put one project's line into the global engine.

Reads the hook payload on stdin; prints a permission decision or nothing.
"""
import json, os, re, sys, time

def decide(decision, reason):
    print(json.dumps({'hookSpecificOutput': {
        'hookEventName': 'PreToolUse',
        'permissionDecision': decision,
        'permissionDecisionReason': reason,
    }}))
    sys.exit(0)

try:
    p = json.load(sys.stdin)
except Exception:
    sys.exit(0)
tool = p.get('tool_name')
inp = p.get('tool_input') or {}

HOME = os.path.expanduser('~/.claude')
MARKS = os.path.join(HOME, '.engine-edit')

def engine_path(path):
    """The path inside ~/.claude when it is an engine file, else None."""
    try:
        rel = os.path.relpath(os.path.realpath(os.path.expanduser(path)), os.path.realpath(HOME))
        conf = json.load(open(os.path.join(HOME, 'workflow', 'engine.json')))
    except Exception:
        return None
    under = lambda roots: any(rel == r or rel.startswith(r + '/') for r in roots)
    return rel if not rel.startswith('..') and under(conf.get('paths', [])) and not under(conf.get('skip', [])) else None

if tool in ('Edit', 'Write', 'NotebookEdit'):
    rel = engine_path(inp.get('file_path') or inp.get('notebook_path') or '')
    mark = os.path.join(MARKS, p.get('session_id') or '-')
    if rel and not (os.path.exists(mark) and time.time() - os.path.getmtime(mark) < 12 * 3600):
        decide('deny', f'engine-edit hook: ~/.claude/{rel} is the global engine, shared by every project and machine. '
                       'A rule or step that names anything of one project (a file, command, port, gate, feature) goes in that '
                       "project's overlay instead: ~/.claude/roadmap-projects/<slug>/project.md under `## Only here`. "
                       'A fix every project should have: a ticket or roadmap session writes it to the overlay and adds one '
                       'line to ~/.claude/workflow/engine-requests.md; any other session reads '
                       '~/.claude/skills/workflow-edit/SKILL.md, runs '
                       '`bun ~/.claude/skills/roadmap/scripts/project.ts edit-engine`, then edits.')
    sys.exit(0)

if tool == 'Bash' and re.search(r'project\.ts\s+edit-engine\b', inp.get('command') or ''):
    try:
        os.makedirs(MARKS, exist_ok=True)
        open(os.path.join(MARKS, p.get('session_id') or '-'), 'w').close()
        for f in os.listdir(MARKS):  # marks of sessions long over
            if time.time() - os.path.getmtime(os.path.join(MARKS, f)) > 7 * 86400:
                os.remove(os.path.join(MARKS, f))
    except Exception:
        pass

if tool == 'Agent':
    if inp.get('subagent_type') != 'fork' and not inp.get('model'):
        decide('deny', 'agent-model hook: name `model:` (haiku/sonnet/opus/fable) on every Agent call, '
                       'and set `effort:` deliberately — see ~/.claude/rules/model-allocation-policy.md')
    try:
        subs = os.path.join(re.sub(r'\.jsonl$', '', p.get('transcript_path') or ''), 'subagents')
        running = 0
        for f in os.listdir(subs):
            if not f.endswith('.meta.json'):
                continue
            log = os.path.join(subs, f[:-len('.meta.json')] + '.jsonl')
            with open(os.path.join(subs, f)) as m:
                meta = json.load(m)
            # an agent started inside another agent (a review's own) never gets a finished mark: its parent counts
            if (meta.get('spawnDepth') or 1) > 1:
                continue
            done = meta.get('finished')
            # as tree.ts reads it: no finished mark, and its transcript moved within the hour
            if not done and os.path.exists(log) and time.time() - os.path.getmtime(log) < 3600:
                running += 1
        cores = int(os.environ.get('GUARD_CORES') or os.cpu_count() or 1)
        load = float(os.environ.get('GUARD_LOAD') or os.getloadavg()[0])
        room = max(1, int(cores - load))
    except Exception:
        sys.exit(0)
    if running >= room:
        decide('deny', f'agent-room hook: this session has {running} agent{"s" if running != 1 else ""} running and the '
                       f'machine has room for {room} ({load:.1f} of {cores} cores are busy, counting every session). '
                       'Start this one when one of yours returns, or do the step in this session. '
                       '`bun ~/.claude/skills/roadmap/scripts/agents.ts --want <n>` prints how many fit.')
    sys.exit(0)

if tool == 'Skill':
    if inp.get('skill') != 'code-review' or 'user asked' in (inp.get('args') or ''):
        sys.exit(0)
    ran, failed, ticket = set(), set(), False
    try:
        with open(p.get('transcript_path') or '', errors='ignore') as f:
            for line in f:
                ticket = ticket or bool(re.search(r'skills/ticket/SKILL\.md and follow it for [A-Z]{1,3}\d+', line))
                if 'code-review' not in line and 'is_error' not in line:
                    continue
                content = (json.loads(line).get('message') or {}).get('content')
                for x in content if isinstance(content, list) else []:
                    if x.get('type') == 'tool_use' and x.get('name') == 'Skill' and (x.get('input') or {}).get('skill') == 'code-review':
                        ran.add(x.get('id'))
                    elif x.get('type') == 'tool_result' and x.get('is_error'):
                        failed.add(x.get('tool_use_id'))
    except Exception:
        sys.exit(0)
    if ticket and ran - failed - {p.get('tool_use_id')}:
        decide('deny', 'one-review hook: this ticket had its full review. Fix what it found, have one reviewer agent '
                       '(sonnet, effort high) read only the diff of the fixes, fix what that finds, run the tests, '
                       'and finish: no further review (~/.claude/skills/ticket/reference/claude-project.md). '
                       'Only when the user asked for another review in their own words: add "user asked" to args.')
    sys.exit(0)

if tool != 'Bash':
    sys.exit(0)
raw = inp.get('command') or ''
# Match commands, not prose: drop heredoc bodies and quoted strings first, so a commit message that
# merely MENTIONS `--open` is not blocked. Known gaps (accepted): a flag inside a script file, in a
# `"$(…)"` in double quotes, or in a heredoc piped into `sh`.
cmd = re.sub(r"<<-?\s*['\"]?(\w+)['\"]?[^\n]*\n.*?\n\s*\1\b", ' ', raw, flags=re.S)
unquoted = re.sub(r"'[^']*'|\"(?:\\.|[^\"\\])*\"", ' ', cmd)
# ...except a quoted string handed to a shell IS a command: scan `sh -c "…"`, `bash -lc '…'`, `eval "…"`
for m in re.finditer(r"\b(?:(?:ba|z)?sh\s+(?:-\w+\s+)*-\w*c\w*|eval)\s+('([^']*)'|\"((?:\\.|[^\"\\])*)\")", cmd):
    unquoted += ' ; ' + (m.group(2) if m.group(2) is not None else m.group(3))

# command position: the start, after ; & | ( ` { or a newline, or behind a word that runs its arguments.
# Shell text inside "$(...)" and a heredoc fed to a shell count too.
shell_text = unquoted + ''.join(' ; ' + m for m in re.findall(r'\$\(([^()]*)\)', cmd)) + ''.join(
    ' ; ' + m[1] for m in re.findall(r"\b(?:ba|z)?sh\b[^\n|;]*<<-?\s*['\"]?(\w+)['\"]?[^\n]*\n(.*?)\n\s*\1\b", raw, flags=re.S))
READS = {'grep', 'egrep', 'rg', 'ps', 'pgrep', 'cat', 'head', 'tail', 'sed', 'awk', 'ls', 'wc', 'find', 'echo', 'printf', 'git', 'less', 'cut', 'sort', 'lsof', 'stat', 'file', 'which', 'cd', 'test', '['}
cwd = os.path.realpath(p.get('cwd') or os.getcwd())

def of_project(key):
    out = []
    projects = os.path.join(HOME, 'roadmap-projects')
    for slug in (os.listdir(projects) if os.path.isdir(projects) else []):
        try:
            conf = json.load(open(os.path.join(projects, slug, 'project.json')))
            repo = os.path.realpath(os.path.expanduser(conf.get('repo') or ''))
            if repo and (cwd == repo or cwd.startswith(repo + os.sep)):
                out += conf.get(key) or []
        except Exception:
            pass
    return out

def runs(text, patterns):
    """The first match of a pattern where the script or binary is what runs, else None."""
    for pat in patterns:
        # only where the script is what runs: a grep, a ps or a cat that names its path reads, it does not run
        for part in re.split(r'[;&|\n]+|\$\(|`', text):
            words = [w for w in part.split() if not re.match(r'^(\w+=\S*|nice|-n|\d+|nohup|time|env|exec|command|sudo|then|do|else|\(|\{)$', w)]
            if not words or os.path.basename(words[0]) in READS:
                continue
            try:
                hit = re.search(pat, part)
            except re.error:
                break
            if hit:
                return hit.group(0).strip()
    return None

if 'heavy.ts' not in raw:
    hit = runs(shell_text, [r'design-system/scripts/look\.ts'] + of_project('heavy'))
    if hit:
        decide('deny', f'heavy-step hook: `{hit}` takes several cores or gigabytes, and every ticket on '
                       'this machine shares one budget for such steps. Run it as: bun ~/.claude/skills/roadmap/scripts/heavy.ts '
                       'run --cores <its peak cores> --gib <its peak GiB> --what "<a few words>" -- <the same command>. '
                       'It waits for room, then runs.')

def scripts_of(text, at, names, depth=2):
    """The text of every shell script `text` names, and of those they name: `S=/x; bash $S/loop.sh` too."""
    names = dict(names)
    for m in re.finditer(r'(?:^|[\s;&|(])(\w+)=("[^"\n]*"|\'[^\'\n]*\'|[^\s;&|]*)', text):
        names[m.group(1)] = re.sub(r'\$\{?(\w+)\}?', lambda v: names.get(v.group(1), v.group(0)), m.group(2).strip('"\''))
    for m in re.finditer(r'(?:^|[\s;&|(])cd\s+("[^"\n]*"|[^\s;&|]+)', text):
        to = os.path.expanduser(re.sub(r'\$\{?(\w+)\}?', lambda v: names.get(v.group(1), v.group(0)), m.group(1).strip('"')))
        at = os.path.join(at, to)
    used = ' '.join(part for part in re.split(r'[;&|\n]+', text) if (part.split() or ['cat'])[0] not in READS | {'chmod', 'mv', 'cp', 'rm', 'diff', 'touch'})
    for word in set(re.findall(r'[^\s;&|()<>"\'`]+\.(?:sh|bash|zsh|command)\b', used)):
        path = os.path.join(at, os.path.expanduser(re.sub(r'\$\{?(\w+)\}?', lambda v: names.get(v.group(1), v.group(0)), word)))
        try:
            body = open(path, errors='ignore').read(200_000)
        except OSError:
            continue
        yield body
        if depth > 1:
            yield from scripts_of(body, at, names, depth - 1)

starts_app = of_project('testApp')
if starts_app:
    # `hidden.ts run … -- <binary>` is the one way in; the patterns are looked for in what is left without it
    without = lambda text: re.sub(r'hidden\.ts\s+run\b[^\n;|]*?\s--\s[^\n;&|]*', ' ', text)
    hit = runs(without(shell_text), starts_app)
    if not hit:
        # a script this command writes is not on disk yet: its text is the heredoc
        written = [m[1] for m in re.findall(r"\.(?:sh|bash|zsh|command)[\"']?\s*<<-?\s*['\"]?(\w+)['\"]?[^\n]*\n(.*?)\n\s*\1\b", raw, flags=re.S)]
        for body in written + list(scripts_of(cmd, cwd, {'HOME': os.path.expanduser('~'), 'PWD': cwd})):
            hit = runs(without(re.sub(r'(?m)^\s*#.*$', '', body)), starts_app)
            if hit:
                break
    if hit:
        decide('deny', f'test-app hook: `{hit}` starts the desktop app on the screen the user works on. Start the binary '
                       'hidden, in scripts too: bun ~/.claude/skills/roadmap/scripts/hidden.ts run -- <binary> [args]. It kills '
                       'the app the moment a window, a Dock icon or the app itself can be seen, so build the hidden kind '
                       "first (the project's notes, \"A test copy of the app\"). A check that needs it seen: ask the user, and only "
                       'after their yes add --user-said "<their words>".')
AT = (r'(?:^|[;&|(`{\n]|\b(?:then|do|else|sudo|command|exec|nohup|xargs|env|time|timeout)\b)'
      r'\s*(?:(?:-\S+|\w+=\S*|\d+[smh]?)\s+)*(?:/\S*/)?')
by_name = re.search(AT + r'(?:pkill|killall)\b(?!\s*\()', shell_text)
everything = re.search(AT + r'kill\s+(?:(?:-s\s+\w+|-n\s+\d+|-[A-Za-z]\w*|-\d+|--)\s+)*(?:-1|0)(?=\s*(?:$|[;&|)\n]|\d?>))', shell_text)
searched = re.search(r'\b(?:pgrep|ps|grep|egrep|rg)\b[^;\n]*\|\s*xargs\b[^;|\n]*\bkill\b', shell_text) or re.search(
    r'\bkill\b[^;\n]*(?:\$\(|`)[^)`\n]*\b(?:pgrep|pidof|ps|grep|egrep|rg)\b', cmd)
clients = any('LISTEN' not in m.group(0) for m in re.finditer(
    r'\blsof\b[^;\n]*\|\s*xargs\b[^;|\n]*\bkill\b|\bkill\b[^;\n]*(?:\$\(|`)\s*lsof\b[^)`]*', cmd))
if by_name or everything or searched or clients:
    decide('deny', 'kill-by-pid hook: stop only processes you started, each by its exact pid. Never pkill, killall, '
                   '`kill -1`, or a kill fed by a name or pattern search: one wrong pattern quits the apps the user '
                   'has open. Use the pid you saved at start, or for a server on a port '
                   '`lsof -nP -iTCP:<port> -sTCP:LISTEN -t`, check its folder with `lsof -a -d cwd -p <pid>`, '
                   'then `kill <pid>`. Do not look for another way to kill by name.')

starts_storybook = re.search(r'\bstorybook(@\S+)?\s+dev\b|\brun\s+storybook(?![:\w-])|\bstorybook\b.*\s-p\s',
                             unquoted)
if starts_storybook and '--no-open' not in unquoted:
    decide('deny', 'no-browser-open hook: start Storybook with --no-open '
                   '(e.g. `bun run storybook -- -p <port> --no-open`)')
if re.search(r'(^|\s)--open(=true)?(\s|$)', unquoted):
    decide('deny', 'no-browser-open hook: drop --open; agents never open browser tabs unless the user asked')
# command position only (start, or after ; & | ( ), so a commit message mentioning `open https://…` passes
if re.search(r'(^|[;&|(]\s*)open\s+(-\w+\s+("[^"]*"|\'[^\']*\'|\S+)\s+)*["\']?https?://', cmd, re.M):
    decide('deny', 'no-browser-open hook: paste the URL in chat instead of opening it '
                   '(~/.claude/rules/links-go-in-chat.md)')
sys.exit(0)
