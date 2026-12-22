#!/bin/bash
# Install or update the workflow system on this machine from this checkout of the workflows repo.
#   git pull && bash install.sh
# Copies the shared folders into ~/.claude, wires the two guard hooks into settings.json (keeping what is
# there), then puts this machine's own edits back (~/.claude/machine-edits, see WORKFLOW.md).
set -euo pipefail

SRC="$(cd "$(dirname "$0")" && pwd)"
DEST="${CLAUDE_HOME:-$HOME/.claude}"
[ -d "$SRC/skills" ] && [ -f "$SRC/WORKFLOW.md" ] || { echo "install: $SRC is not a workflows checkout" >&2; exit 1; }
# the machine the system is written on publishes with /update-workflows; installing over it would undo unpublished work
if [ -d "$DEST/skills/update-workflows" ] && [ "${1:-}" != "--force" ]; then
    echo "install: $DEST is the machine this system is published from; nothing to install (--force to do it anyway)" >&2
    exit 1
fi
command -v rsync >/dev/null || { echo "install: rsync is needed" >&2; exit 1; }

# a shared file changed on this machine outside a recorded edit would be overwritten: keep a copy and say so
if [ -f "$DEST/workflow/installed-from" ] && command -v bun >/dev/null; then
    CLAUDE_HOME="$DEST" WORKFLOWS_REPO="$SRC" bun "$SRC/skills/roadmap/scripts/edits.ts" stray "$(cat "$DEST/workflow/installed-from")" || true
fi

mkdir -p "$DEST/skills" "$DEST/rules" "$DEST/agents" "$DEST/hooks" "$DEST/workflow"
# each shared skill replaces its own folder; skills only this machine has are left alone
for d in "$SRC"/skills/*/; do
    rsync -a --delete --exclude 'node_modules/' "$d" "$DEST/skills/$(basename "$d")/"
done
# a rule or agent type removed upstream goes here too; this machine's inbox file stays
rsync -a --delete --exclude '/relay.md' "$SRC/rules/" "$DEST/rules/"
rsync -a --delete "$SRC/agents/" "$DEST/agents/"
# hook scripts of this machine alone are kept
rsync -a "$SRC/hooks/" "$DEST/hooks/"
rsync -a "$SRC/workflow/" "$DEST/workflow/"
cp "$SRC/WORKFLOW.md" "$DEST/WORKFLOW.md"
chmod +x "$DEST"/hooks/*.py "$DEST"/hooks/*.sh 2>/dev/null || true

python3 - "$DEST/settings.json" <<'PY'
import json, os, sys
path = sys.argv[1]
settings = json.load(open(path)) if os.path.exists(path) else {}
pre = settings.setdefault('hooks', {}).setdefault('PreToolUse', [])
wanted = [('*', 'agent-budget.py'), ('Bash|Agent|Skill|Edit|Write|NotebookEdit', 'guardrails.py')]
added = []
for matcher, name in wanted:
    if any(name in h.get('command', '') for e in pre for h in e.get('hooks', [])):
        continue
    command = f'[ ! -f "$HOME/.claude/hooks/{name}" ] || "$HOME/.claude/hooks/{name}"'
    pre.append({'matcher': matcher, 'hooks': [{'type': 'command', 'command': command, 'timeout': 10}]})
    added.append(name)
if added:
    json.dump(settings, open(path, 'w'), indent=2)
    print('install: wired ' + ', '.join(added) + ' into settings.json')
PY

echo "$SRC" > "$DEST/workflow/source"
git -C "$SRC" rev-parse --short HEAD > "$DEST/workflow/installed-from" 2>/dev/null || true
echo "install: the workflow system is in $DEST, from $(cat "$DEST/workflow/installed-from" 2>/dev/null || echo 'this folder')"

if command -v bun >/dev/null; then
    CLAUDE_HOME="$DEST" bun "$DEST/skills/roadmap/scripts/edits.ts" replay || {
        echo "install: an edit of this machine no longer fits. Start Claude and say: redo my machine edits" >&2
        exit 2
    }
else
    echo "install: bun is not installed, so this machine's edits were not put back and the scripts will not run" >&2
fi
echo "install: done. WORKFLOW.md, \"Check an install\", lists five commands that confirm it."
