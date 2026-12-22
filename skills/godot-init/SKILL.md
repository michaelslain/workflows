---
name: godot-init
description: Create a new Godot 4.7 project in ~/Documents/dev/godot-projects/<name> with the godot and godotlens MCP servers, GUT tests, gdtoolkit lint and a CLAUDE.md, then open it in the Godot editor. Use when the user runs /godot-init <name> or asks for a new Godot project.
argument-hint: <name>
---

# godot-init

Creates `~/Documents/dev/godot-projects/<name>` from this skill's template and opens it in the Godot editor. Works from any session.

## Steps

1. Take `<name>` from the arguments. It must be kebab-case; if missing, ask for one.
2. Run `~/.claude/skills/godot-init/new-project.sh <name>`.
3. Confirm the output contains `All tests passed!` and `created <path>`. If tests did not pass, run `godot --headless --path <path> -s addons/gut/gut_cmdln.gd` and report the error.
4. Tell the user the project carries its own `.mcp.json`, so a session started in the project folder has the `godot` and `godotlens` tools; a session started elsewhere does not, and one that started before the folder existed needs `/reload-plugins`. The `godot` server talks to whichever editor is open, so only one project's editor should be open at a time.

## What the project contains

| Path | Purpose |
|---|---|
| `addons/godot_mcp` | editor plugin for the `godot` MCP server (run game, screenshots, input, runtime state); installed fresh from npm |
| `addons/gut` | GUT 9.7.1 test framework, the release built for Godot 4.7 |
| `.mcp.json` | registers `godot` and `godotlens` |
| `CLAUDE.md` | commands, GDScript 4 conventions, traps (copied from `template/CLAUDE.md`; edit that file to change every new project's) |
| `scenes/main.tscn` | empty `Node2D` main scene, so running the project works before any game code exists |
| `scripts/hello.gd`, `tests/test_hello.gd` | sample script and passing test |

## Failure modes

- If the folder exists, the script refuses; pick another name.
- Projects go under `~/Documents/dev/godot-projects`. Set `GODOT_PROJECTS=<dir>` before the script to create one elsewhere.
- If the project has no main scene, the `godot` server's run action has nothing to start; keep `run/main_scene` in `project.godot` pointing at a real scene.
- Pass `--no-open` as the second argument to skip launching the editor.
- The script launches the editor with `open -n -a Godot`, so the project opens in a new window even when Godot is already running. Without `-n`, macOS only focuses the running instance and drops `--path`. If no window appears, check `pgrep -fl Godot` for a process with the project's `--path`, and run that `open -n` line by hand.
- The script imports headlessly only before the editor opens. Once the editor is open on a project, a headless `--import` re-saves `project.godot` and the editor blocks on a "modified outside Godot" dialog; use the godot MCP `rescan` action instead.
- `godot` on PATH is a symlink in `/opt/homebrew/bin` to `/Applications/Godot.app/Contents/MacOS/Godot`. If Godot moves, fix the symlink and `G=` in the script.
- `vendor/gut` is not tracked in the `~/.claude` git repo. To restore or upgrade it for a new Godot minor version, copy the matching release's `addons/gut` into `vendor/gut` (see the version table at github.com/bitwes/Gut).
