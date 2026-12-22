# __NAME__

A Godot 4.7 project (standard build, GDScript only, no C#) driven by Claude Code through two MCP servers.

## Commands

The Godot binary is `/Applications/Godot.app/Contents/MacOS/Godot`; the examples below call it `$G`.

```bash
G=/Applications/Godot.app/Contents/MacOS/Godot
$G --headless --path . --import                          # rebuild the import and class cache
$G --headless --path . -s addons/gut/gut_cmdln.gd        # run every test in tests/
$G --headless --path . --check-only --script res://scripts/hello.gd   # type-check one script
~/.local/bin/gdlint scripts tests                        # style lint
~/.local/bin/gdformat scripts tests                      # format
```

Expected test output ends with `---- All tests passed! ----`.

## Where things live

| To do this | Read or use |
|---|---|
| Edit scenes and scripts | Edit `.tscn` and `.gd` files directly |
| Run the game, take screenshots, inject input, read runtime state | the `godot` MCP server (needs the editor open with the Godot MCP plugin enabled) |
| Find real call sites, signatures and compile errors | the `godotlens` MCP server (`gdscript_*` tools) before grep |
| Write a test | a file in `tests/` named `test_*.gd` that extends `GutTest` |
| Add a game script | `scripts/`, snake_case file names |

## Conventions

- Godot 4.7 APIs only. Models often mix in Godot 3 syntax (`onready`, `yield`, `connect("sig", obj, "method")`); write `@onready`, `await` and `signal.connect(callable)`.
- Type every variable, parameter and return value. Use `:=` only when the right side has a known static type.
- Indent with tabs in `.gd` files.
- Run the test command and `gdlint` after every script edit.

## Traps

- `gdlint` checks style only. A type error passes `gdlint` and fails at load; run `--check-only` to catch it.
- A parse error in a test file prints `Ignoring script ... because it does not extend GutTest` and `Nothing was run`. The message names the wrong cause; run `--check-only` on that file to see the real error.
- `load("res://x.gd").new()` has no static type, so `var x := load(...).new()` fails to parse. Use `const X := preload("res://x.gd")` and `X.new()`.
- Headless `--import` re-saves `project.godot` (same content, newer timestamp), and an editor open on that folder then blocks on a "Files have been modified outside Godot" dialog. While the editor is open, refresh the class cache with the godot MCP (`godot_editor_edit` action `rescan`) instead; `--import` is safe when the editor is closed and in git worktrees. The test run and `--check-only` do not touch `project.godot`.
- `-gtest=res://tests/x.gd` does not narrow a run: `.gutconfig.json` lists `res://tests/`, so every test still runs. Use `-gselect=<file name>`.
- The `godot` MCP server serves one client at a time and only works while the editor is open.
- Reading the scene tree returns `[NO_SCENE]` when no scene tab is open in the editor. Open the scene first; it is not a connection failure.
- If the `godot` or `godotlens` tools are missing, run `/reload-plugins`; the servers come from `godot-projects/.mcp.json`.
- Subagents and background servers must not open browser tabs or editor windows without being asked.
