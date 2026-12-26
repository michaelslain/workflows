#!/bin/bash
# The setup script of a Claude cloud environment: puts the workflow system (skills, rules, agent types, guards)
# into every session started in it. Paste it whole into the environment's "Setup script".
# It never stops a session from starting: a failed install is written to ~/.claude/workflow-install.log instead.
export HOME="${HOME:-/root}"
mkdir -p "$HOME/.claude"
(
    set -e
    command -v rsync || { apt-get update && apt-get install -y rsync; }
    src="$HOME/.workflows-src"
    rm -rf "$src"
    git clone --depth 1 https://github.com/michaelslain/workflows "$src"
    bash "$src/install.sh"
) > "$HOME/.claude/workflow-install.log" 2>&1 || echo "FAILED" >> "$HOME/.claude/workflow-install.log"
exit 0
