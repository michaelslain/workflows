#!/bin/zsh
# usage: new-project.sh <name> [--no-open]
set -euo pipefail

NAME=${1:?usage: new-project.sh <name> [--no-open]}
[[ $NAME =~ '^[a-z0-9][a-z0-9-]*$' ]] || { echo "name must be kebab-case: $NAME" >&2; exit 1 }
SKILL=${0:A:h}
ROOT=${GODOT_PROJECTS:-$HOME/Documents/dev/godot-projects}
DEST=$ROOT/$NAME
G=/Applications/Godot.app/Contents/MacOS/Godot

[[ -x $G ]] || { echo "godot not found at $G" >&2; exit 1 }
[[ -e $DEST ]] && { echo "already exists: $DEST" >&2; exit 1 }

cp -R $SKILL/template $DEST
for f in $DEST/project.godot $DEST/CLAUDE.md; do sed -i '' "s/__NAME__/$NAME/g" $f; done
mkdir -p $DEST/addons
cp -R $SKILL/vendor/gut $DEST/addons/gut
npx -y @satelliteoflove/godot-mcp --install-addon $DEST | grep -i installed

# two imports: the first builds the class cache, the second resolves class_name scripts against it
$G --headless --path $DEST --import >/dev/null 2>&1 || true
$G --headless --path $DEST --import >/dev/null 2>&1 || true
$G --headless --path $DEST -s addons/gut/gut_cmdln.gd 2>&1 | grep -E 'Passing Tests|All tests passed|FAILED|ERROR' || true

[[ ${2:-} == --no-open ]] || open -n -a Godot --args --path $DEST --editor
echo "created $DEST"
