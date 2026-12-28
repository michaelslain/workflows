#!/usr/bin/env bash
# Workflow retro: measure what each landed ticket cost and hand that, with the sessions behind the
# commits, to a detached Opus (high) run that changes user-scope skills and rules to cut the time and
# usage a ticket takes without losing quality, or changes nothing when nothing went wrong.
# Covers both roadmap systems: the terminal /roadmap and the coordinated one share these skills.
#
# Two entries:
#   printf '%s\n' "$refs" | workflow-retro-on-push.sh "<repo>"   from a git pre-push hook: only notes the
#       pushed commits in pending/<repo>. A push never starts a run.
#   workflow-retro-on-push.sh --start "<repo>"                    starts a run over the noted commits. Called by
#       `roadmap/scripts/retro.ts hourly`, which the roadmap session's watcher runs once an hour, when
#       `retro.ts due` says enough work landed and there is a reason to look; `retro.ts start` by hand.
# stdin of the first: git's pre-push lines  <local ref> <local sha> <remote ref> <remote sha>
#
# Never blocks or fails a push, and every failure path exits 0.
# Output per run: ~/.claude/workflow-retro/<stamp>/{manifest.md,numbers.md,inputs.md,digests/,report.md,claude.log,outcome}
# (untracked: the ~/.claude .gitignore is an allow-list). Skip with WORKFLOW_RETRO=0; WORKFLOW_RETRO=dry
# builds and prints the manifest in the foreground and launches nothing.
# The run's edits are kept only when `project.ts leaks` and the roadmap scripts' tests pass on them;
# otherwise every file it changed is put back and the report says so.
set -u

mode=${WORKFLOW_RETRO:-${SKILL_RETRO:-1}}
[ "$mode" = "0" ] && exit 0

start=0
[ "${1:-}" = "--start" ] && { start=1; shift; }
[ "${1:-}" = "--run" ] || repo=${1:-$(git rev-parse --show-toplevel 2>/dev/null)} || exit 0
claude_bin=${CLAUDE_BIN:-$HOME/.local/bin/claude}
retro_root=$HOME/.claude/workflow-retro
seen=$retro_root/seen-commits
prompt_file=$HOME/.claude/hooks/workflow-retro-prompt.md

say() { printf '\033[2m[workflow-retro] %s\033[0m\n' "$*" >&2; }

# Find the sessions behind the pushed commits and write <run>/manifest.md plus one digest per
# session (workflow-retro-digest.py), and <run>/numbers.md when the repo has a Roadmap. Runs in the detached half: searching every transcript of the repo
# takes about a minute, and a push must not wait for it. Returns 1 when no transcript matches.
build_manifest() {
    local run=$1 repo commits slug transcripts
    repo=$(cat "$run/repo") commits=$(cat "$run/commits")
    slug=$(printf '%s' "$repo" | sed 's#[/.]#-#g')
    # What a transcript would contain: each short hash, and each squashed/merged branch's worktree
    # path (the work happened in the worktree session; main only sees the squash hash).
    transcripts=$(
        for c in $commits; do
            git -C "$repo" rev-parse --short=8 "$c"
            git -C "$repo" log -1 --format=%B "$c" |
                sed -nE 's/^squashed from ([A-Za-z0-9._\/-]+).*/\1/p; s/^merge ([A-Za-z0-9._\/-]+)$/\1/p' |
                sed 's#^#worktrees/#'
        done | python3 -c '
import glob, os, sys
pats = {line.strip().encode() for line in sys.stdin if line.strip()}
skip = sys.argv[2]
for f in glob.glob(sys.argv[1] + "*/*.jsonl"):
    if skip and skip in f: continue
    data = open(f, "rb").read()
    if any(p in data for p in pats): print(f)
' "$HOME/.claude/projects/$slug" "$(cat "$run/pushing-session")" | sort
    )
    # the roadmap thread or terminal session: it lands every ticket, so it is behind every push
    roadmap=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("sessionId",""))' "$repo/.claude/coord/roadmap-session.json" 2>/dev/null)
    [ -n "$roadmap" ] && transcripts=$(printf '%s\n%s\n' "$transcripts" "$(ls "$HOME/.claude/projects/$slug"*/"$roadmap.jsonl" 2>/dev/null)" | grep . | sort -u)
    [ -n "$transcripts" ] || return 1
    # what each ticket landed since the last run cost, and the last run's numbers to compare with
    since=$(cat "$run/since" 2>/dev/null || echo $(( ($(date +%s) - 86400) * 1000 )))
    (cd "$repo" && bun "$HOME/.claude/skills/roadmap/scripts/numbers.ts" --since "$since") >"$run/numbers.md" 2>/dev/null
    [ -s "$run/numbers.md" ] || rm -f "$run/numbers.md"
    # per-stage minutes and tokens, the signals, engine requests, faults, and what earlier changes did
    (cd "$repo" && bun "$HOME/.claude/skills/roadmap/scripts/retro.ts" inputs --since "$since" $([ "$mode" = dry ] || printf -- '--record %s' "$(basename "$run")")) >"$run/inputs.md" 2>/dev/null
    [ -s "$run/inputs.md" ] || rm -f "$run/inputs.md"
    previous=$(ls -d "$retro_root"/20*/numbers.md 2>/dev/null | grep -v "^$run/" | tail -1)
    mkdir -p "$run/digests"
    for t in $transcripts; do
        "$HOME/.claude/hooks/workflow-retro-digest.py" "$t" >"$run/digests/$(basename "$t" .jsonl).md"
    done
    {
        echo "# workflow retro manifest"
        echo
        echo "repo: $repo"
        echo "pushed at: $(date '+%Y-%m-%d %H:%M')"
        echo "run dir: $run"
        [ -f "$run/numbers.md" ] && echo "numbers: $run/numbers.md (each ticket landed since the last run)"
        [ -n "$previous" ] && echo "previous numbers: $previous"
        [ -f "$run/inputs.md" ] && echo "inputs: $run/inputs.md (stages, signals, engine requests, faults, earlier changes)"
        echo "run stamp (the ledger's \"run\"): $(basename "$run")"
        # rounds: a run started by hand over the same window lists the reports of the rounds before it
        if [ -s "$run/earlier" ]; then
            echo "earlier rounds over this same window, already applied:"
            sed 's/^/- /' "$run/earlier"
        fi
        echo
        echo "## commits"
        for c in $commits; do git -C "$repo" log -1 --format='- %h %ad %s' --date=short "$c"; done
        echo
        echo "## sessions (subagents live in <session>/subagents/)"
        for t in $transcripts; do
            printf -- '- %s  (%s, modified %s)\n  digest: %s\n' "$t" "$(du -h "$t" | cut -f1)" \
                "$(date -r "$t" '+%Y-%m-%d %H:%M')" "$run/digests/$(basename "$t" .jsonl).md"
        done
    } >"$run/manifest.md"
}

# Rounds, started by hand: make a run dir holding commits, repo, since (epoch ms) and earlier (one
# report path per line), mkdir the lock, then run `<this script> --run <run dir>` in the foreground.
# The detached half, re-entered by step 3 below as: <this script> --run <run dir>
# Claude Code refuses every write under ~/.claude in headless mode ("sensitive file") and no allow
# rule overrides that, so the agent edits COPIES of ~/.claude/skills and ~/.claude/rules in a temp
# workdir (skills/synced and node_modules left out), and this script,
# not the agent, syncs them back and commits. The agent gets no write access to ~/.claude at all.
if [ "${1:-}" = "--run" ]; then
    run=$2 lock=$retro_root/.lock
    work=$(mktemp -d "${TMPDIR:-/tmp}/workflow-retro.XXXXXX")
    trap 'rm -rf "$lock" "$work"' EXIT
    echo $$ >"$lock/pid"
    if ! build_manifest "$run"; then
        echo "no transcripts mention these commits" >"$run/report.md"
        echo nothing >"$run/outcome"
        exit 0
    fi
    sync_opts=(-a --delete --exclude '*.bak-*' --exclude __pycache__ --exclude .DS_Store
        --exclude node_modules --exclude /synced)
    for d in skills rules workflow roadmap-projects; do
        mkdir -p "$work/$d" "$work/orig/$d"
        rsync "${sync_opts[@]}" "$HOME/.claude/$d/" "$work/$d/"
        rsync "${sync_opts[@]}" "$HOME/.claude/$d/" "$work/orig/$d/"
    done
    cp "$run/manifest.md" "$work/manifest.md" && cp -R "$run/digests" "$work/digests"
    [ -f "$run/numbers.md" ] && cp "$run/numbers.md" "$work/numbers.md"
    [ -f "$run/inputs.md" ] && cp "$run/inputs.md" "$work/inputs.md"
    cd "$work" || exit 0
    env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u CLAUDE_CODE_SESSION_ID WORKFLOW_RETRO=0 \
        "$claude_bin" -p "Run the workflow retro. Manifest: $work/manifest.md. Skill copies to edit: $work/skills/. Rule copies to edit: $work/rules/. Optimizations list to edit: $work/workflow/optimizations.md. Report: $work/report.md. Commit subject: $work/commit-msg." \
        --model "${RETRO_MODEL:-claude-opus-5-6}" --effort high \
        --append-system-prompt "$(cat "$prompt_file")${RETRO_DEEP:+$(printf '\n\n'; cat "$HOME/.claude/hooks/workflow-retro-deep.md")}" \
        --add-dir "$HOME/.claude" \
        --permission-mode acceptEdits \
        --allowedTools 'Read' 'Grep' 'Glob' 'Edit' 'Write' \
            'Bash(grep:*)' 'Bash(jq:*)' 'Bash(wc:*)' 'Bash(head:*)' 'Bash(tail:*)' 'Bash(sed -n:*)' \
            'Bash(ls:*)' 'Bash(du:*)' 'Bash(date:*)' 'Bash(diff:*)' "Bash($HOME/.claude/skills/roadmap/scripts/timing:*)" \
        --disallowedTools 'Bash(git:*)' 'Agent' 'Workflow' \
        >"$run/claude.log" 2>&1
    status=$?
    [ -f report.md ] && cp report.md "$run/report.md"
    exec 2>>"$run/claude.log"
    changed=""
    if [ $status -eq 0 ]; then
        # Copy back only what the agent changed. A file that also changed live since the snapshot gets
        # both edits merged; where they touch the same lines the live edit wins and the file is skipped.
        # Every skip is listed in the report, and the ledger loses the lines that name a skipped file.
        files=$(python3 - "$work" "$HOME/.claude" <<'PY'
import filecmp, json, os, shutil, subprocess, sys
work, home = sys.argv[1:]
def walk(root):
    out = set()
    for d, _, fs in os.walk(root):
        for f in fs:
            if f.endswith('.pyc') or '.bak-' in f or f == '.DS_Store': continue
            out.add(os.path.relpath(os.path.join(d, f), root))
    return out
orig = {f'{t}/{r}' for t in ('skills', 'rules', 'workflow', 'roadmap-projects') for r in walk(f'{work}/orig/{t}')}
new = {f'{t}/{r}' for t in ('skills', 'rules', 'workflow', 'roadmap-projects') for r in walk(f'{work}/{t}')}
def same(a, b):
    return (not os.path.exists(a) and not os.path.exists(b)) or (
        os.path.exists(a) and os.path.exists(b) and filecmp.cmp(a, b, shallow=False))
LEDGER = 'workflow/retro-ledger.jsonl'
skipped = []
def merged(o, n, live, union=False):
    # both edits in one text, or None where they touch the same lines (or a side is missing)
    if not all(os.path.exists(x) for x in (o, n, live)): return None
    r = subprocess.run(['git', 'merge-file', '-p'] + (['--union'] if union else []) + [n, o, live], capture_output=True)
    return r.stdout if r.returncode == 0 else None
# the ledger last, so it knows what was skipped
for rel in sorted(orig | new, key=lambda r: (r == LEDGER, r)):
    o, n, live = f'{work}/orig/{rel}', f'{work}/{rel}', f'{home}/{rel}'
    if same(o, n): continue
    if rel == LEDGER and os.path.exists(n):
        both = n if same(o, live) else None
        text = open(n, 'rb').read() if both else merged(o, n, live, union=True)
        if text is None:
            skipped.append(rel); continue
        had = set(open(o, 'rb').read().splitlines()) if os.path.exists(o) else set()
        keep = []
        for line in text.splitlines():
            try:
                names = json.loads(line).get('files') or []
            except Exception:
                names = []
            if line not in had and any(f in skipped for f in names): continue
            keep.append(line)
        open(live, 'wb').write(b'\n'.join(keep) + b'\n'); print(rel); continue
    if not same(o, live):
        text = merged(o, n, live)
        if text is None:
            skipped.append(rel); continue
        open(live, 'wb').write(text); print(rel); continue
    if os.path.exists(n):
        os.makedirs(os.path.dirname(live), exist_ok=True); shutil.copy2(n, live)
    else:
        os.remove(live)
    print(rel)
if skipped:
    for rel in skipped: print(f'skipped (changed live during the retro): {rel}', file=sys.stderr)
    with open(f'{work}/skipped.txt', 'w') as f: f.write('\n'.join(skipped) + '\n')
PY
        )
        if [ -f "$work/skipped.txt" ]; then
            printf '\n## Skipped\n\nThese files also changed while the retro ran, on the same lines, so the live edit stays and the retro'"'"'s is dropped:\n\n%s\n' "$(sed 's/^/- /' "$work/skipped.txt")" >>"$run/report.md"
        fi
        # the same checks an engine edit by a session passes: no project's own words in the engine,
        # and the scripts' tests (the blank project among them). A failure puts every file back.
        if [ -n "$files" ]; then
            checks=$( (cd "$(cat "$run/repo")" && bun "$HOME/.claude/skills/roadmap/scripts/project.ts" leaks &&
                env -u TK_PROJECT bun test "$HOME/.claude/skills/roadmap/scripts" "$HOME/.claude/skills/coordinated-roadmap/scripts") 2>&1) || {
                # shellcheck disable=SC2086
                git -C "$HOME/.claude" checkout -q -- $files 2>/dev/null
                git -C "$HOME/.claude" clean -fdq -- $files 2>/dev/null
                printf '\n## Not kept\n\nThe checks failed on these edits, so every file was put back:\n\n```\n%s\n```\n' "$(printf '%s' "$checks" | tail -30)" >>"$run/report.md"
                files=""
            }
        fi
        if [ -n "$files" ]; then
            subject=$(head -1 commit-msg 2>/dev/null | tr -d '\r')
            [ -n "$subject" ] || subject="workflow retro from push of $(head -c 8 "$run/commits")"
            # shellcheck disable=SC2086
            git -C "$HOME/.claude" add -A -- $files &&
                git -C "$HOME/.claude" commit -q -m "$subject" -- $files && changed=" + committed"
        fi
        cat "$run/commits" >>"$seen"
    fi
    # read by roadmap/scripts/improver.ts, for the watcher's next words and the dashboard's Scheduled panel
    if [ $status -ne 0 ]; then echo "failed: exit $status"
    elif [ -n "$changed" ]; then echo "changed: $subject"
    else echo nothing; fi >"$run/outcome"
    exit 0
fi

[ -x "$claude_bin" ] || { say "no claude binary at $claude_bin, skipping"; exit 0; }
mkdir -p "$retro_root" && touch "$seen"

# 1. The commits this push publishes, minus any a previous retro already covered.
pending=$retro_root/pending/$(printf '%s' "$repo" | sed 's#[/.]#-#g')
mkdir -p "$retro_root/pending" && touch "$pending"
commits=$(
    { while read -r _ lsha _ rsha; do
        [[ -z $lsha || $lsha =~ ^0+$ ]] && continue   # all-zero = deletion
        if [[ $rsha =~ ^0+$ ]]; then
            git -C "$repo" rev-list "$lsha" --not --remotes
        else
            git -C "$repo" rev-list "$rsha..$lsha"
        fi
    done 2>/dev/null; cat "$pending"; } | sort -u | grep -vxF -f "$seen"
)
# a start with nothing noted (a project that does not push, or a start before the push) takes what
# landed on the default branch since the last run
if [ -z "$commits" ] && [ "$start" = 1 ]; then
    last=$(stat -f %m "$retro_root/last-run" 2>/dev/null || date -v-1d +%s)
    commits=$(git -C "$repo" log --since="@$last" --format=%H 2>/dev/null | grep -vxF -f "$seen")
fi
[ -z "$commits" ] && { say "no new commits to retro"; exit 0; }

# 2. One run at a time; a push during a running retro just queues its commits for the next push.
lock=$retro_root/.lock
if [ "$mode" != "dry" ]; then
    printf '%s\n' $commits >"$pending"
    if [ "$start" != 1 ]; then
        say "$(wc -l <"$pending" | tr -d ' ') commits noted for the next retro"
        exit 0
    fi
    if ! mkdir "$lock" 2>/dev/null; then
        say "a retro is already running ($(cat "$lock/pid" 2>/dev/null))"
        exit 0
    fi
    since=$(( $(stat -f %m "$retro_root/last-run" 2>/dev/null || date -v-1d +%s) * 1000 ))
    touch "$retro_root/last-run"
    : >"$pending"
fi

run=$retro_root/$(date +%Y-%m-%d-%H%M%S)
mkdir -p "$run"
printf '%s\n' $commits >"$run/commits"
printf '%s\n' "$repo" >"$run/repo"
printf '%s\n' "${CLAUDE_CODE_SESSION_ID:-}" >"$run/pushing-session"
[ -n "${since:-}" ] && printf '%s\n' "$since" >"$run/since"
if [ "$mode" = "dry" ]; then
    build_manifest "$run" && cat "$run/manifest.md" && cat "$run/numbers.md" 2>/dev/null
    rm -rf "$run"
    exit 0
fi

# 3. Detached in its own session (setsid), so neither the push ending, the terminal closing nor a
#    parent Claude session killing its process group takes the run down with it.
nohup perl -MPOSIX=setsid -e 'setsid; exec @ARGV' "$0" --run "$run" </dev/null >/dev/null 2>&1 &

say "retro started in the background → $run"
exit 0
