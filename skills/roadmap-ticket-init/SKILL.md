---
name: roadmap-ticket-init
description: Use when the user types /roadmap-ticket-init, or asks to set up the roadmap and ticket system (/roadmap, /ticket, TICKET, the merge queue, a Roadmap kanban) or /coordinated-roadmap (the same Roadmap run automatically from a Claude project) in a repo that does not have it yet, such as portfolio or a beetle-in-a-box repo
argument-hint: "[repo path]"
---

# roadmap-ticket-init — give a repo its own Roadmap

`/roadmap-ticket-init` sets up one repo for both ways of running a Roadmap: `/roadmap` and `/ticket` in
terminals, and `/coordinated-roadmap` in a Claude project. Both use one Roadmap kanban in the vault, one
merge queue and the same scripts, so the user can switch between them at any time. The skills stay
shared; only the project files are this repo's. The Roadmap is a Bismuth base, so the machine needs
the `bismuth` CLI (`bismuth --version`) and a vault to keep it in.

```text
~/.claude/roadmap-projects/portfolio/project.json config, read by tk, mq and dash
~/.claude/roadmap-projects/portfolio/project.md   notes, read by /roadmap and /ticket sessions
~/.claude/roadmap-projects/portfolio/coordinated.json   ticket cap and dashboard page
~/.claude/roadmap-projects/portfolio/coordinated.md   links to try, what has nothing to try
<vault>/projects/Portfolio/Roadmap.base.jsonl      the Roadmap, created by `tk init`
```

The blank files in `~/.claude/skills/roadmap/template/` are the reference: copy them, then fill every
value from this repo. A change to the shared system itself goes through `/workflow-edit`.

## Steps

1. **Find the repo.** The target is the argument, else the cwd. Run
   `git -C <target> rev-parse --path-format=absolute --git-common-dir`; its parent directory is the
   main checkout, and that is the repo. Not a git repo → list the git repos one level down
   (`for d in <target>/*/; do git -C "$d" rev-parse --show-toplevel 2>/dev/null; done`) and ask
   with `AskUserQuestion` which one to set up, one option per repo with its remote; each repo gets
   its own project, so a folder of three repos means up to three runs. No repo anywhere → stop and
   say so; never `git init` here.
2. **Stop if it is set up.** `bun ~/.claude/skills/roadmap/scripts/project.ts next <repo>` says `is set
   up` → do its `do:` lines and report what it then prints. Both
   `roadmap-projects/<slug>/coordinated.*` files there too → stop. Missing → do only the coordinated
   parts: the last bullets of steps 3 and 5, then steps 8b, 10 and 11.
3. **Read the repo's facts**, each from a command, never from memory:
   - `git -C <repo> rev-parse --verify refs/heads/main`: the engine lands on `main`. No `main` →
     stop and ask the user, naming the repo's default branch.
   - `git -C <repo> remote get-url origin`: a remote → `"push": true`; none → `"push": false`,
     and the roadmap session never pushes.
   - `git -C <repo> check-ignore -q .claude/coord/x`: not ignored → add `.claude/` to the repo's
     `.gitignore` and say in the report that the line is uncommitted.
   - The checks a merge can run: `package.json` scripts (`test`, `typecheck`, `lint`, `build`), a
     `Makefile`, `Cargo.toml`, a Godot project's GUT tests (`addons/gut`), anything the repo's
     `CLAUDE.md` names as its gate.
   - The hooks: `git -C <repo> config core.hooksPath`, `.githooks/`, `.husky/`, `.git/hooks/`
     (non-sample files). Read each hook: what a commit and a push run, and any environment variable
     that skips it (`*_SKIP_*`).
   - A machine-wide test lock: only when the repo has one (a lock file its test scripts take).
   - What a link to try needs: how the app and Storybook start, the flag for a port, the flag that stops
     a browser tab opening, how story ids are listed; and which code writes or deletes the user's data.
4. **Choose the names.** `slug` = the repo folder's name, kebab-case (`portfolio`,
   `beetle-in-a-box-website`). `name` = how the user writes it (`Portfolio`). The Roadmap path is
   `projects/<name>/Roadmap.base.jsonl` in the vault the other projects use (`project.ts list`
   shows it); with no other project, ask the user which vault, listing the folders that hold a
   `.settings` file. When
   `<vault>/projects/` already holds a folder for this project under another spelling, use that
   folder. Refuse a slug that `project.ts list` already has.
5. **Ask what only the user knows**, in one `AskUserQuestion`:
   - **How to rank queued tickets.** Draft the options from what the repo is: what visitors or
     players see first, then size; a deadline the user names; the order they add items in.
     Recommend the first that fits. A rule that measures evidence (daily use from logs, error
     counts) fits only a repo that records that evidence.
   - **The design skill**, only when the repo has a UI: the design-system skill for tickets that
     change it, or none. With one, find which files are UI (globs) and the command that checks the
     design system, if the repo has one: they go in the config's `design`. Setting a repo up for
     it (its `DESIGN.md`, gate and catalogue) is that skill's `reference/setup.md`.
   - **Tickets with nothing to try** (speed, refactors, tests), when a Claude project runs the Roadmap:
     land on their own after a clean code review, changes to saved data included (recommended), or
     always wait for the user.
6. **Write the config** `~/.claude/roadmap-projects/<slug>/project.json` from `template/project.json`,
   4-space indent:
   ```json
   {
       "name": "Portfolio",
       "repo": "~/Documents/dev/portfolio",
       "vault": "~/Documents/<vault>",
       "base": "projects/Portfolio/Roadmap.base.jsonl",
       "prefix": "P",
       "push": false,
       "closeIssues": false,
       "pushTestLabel": null,
       "mergeGate": { "cmd": "<merge verify, $M is the merge>", "pass": ["<its log's last line when green>", "<and when a cached green skips the run>"] },
       "design": {
           "read": ["DESIGN.md", "design/catalogue.md", "~/.claude/skills/design-system/SKILL.md", "~/.claude/skills/design-system/reference/constraints.md"],
           "ui": ["app/**/*.tsx", "components/**/*.tsx", "components/**/*.scss"],
           "check": null
       },
       "cli": ["bismuth"],
       "testLock": null,
       "heavy": [],
       "testApp": [],
       "testTemp": []
   }
   ```
   `design` is `null` for a repo with no UI or no design skill. `read` is what a ticket's session reads
   before it changes UI, `ui` the globs of UI files, and `check` a command run in the worktree that exits
   0 when the UI follows the design system, or `null`. `tk waits` enforces all three, and asks
   which of the app's components the UI is built from.
   `prefix` is the one to three capital letters this project's ticket ids start with (`P12`). Take them
   from the project's name and pick ones no other project in `project.ts list` uses, so an id names
   its project when several run at once; `project.ts check` notes two projects that share one. The
   engine's text writes `T<n>` for an id of any prefix.
   `mode` is where a landing's gate runs, `local` or `cloud`; `cloud` is `{ "check": "<job name>" }` for a
   repo whose CI runs the gate on pushes to `gate/**`, else `null`, and cloud mode needs it
   (`roadmap/reference/landing.md`, "Where the gate runs").
   `tickets` (`local` or `cloud`) and `cloudEnvironment` say where tickets are built; `/cloud-init` sets both, so
   a new project keeps `local` and `null`.
   `closeIssues` is `true` once the user has said that a GitHub issue a ticket fixed is answered and closed from
   their account (`roadmap/reference/tickets.md`, "A GitHub issue"); the comment is public, so it starts `false`.
   `pushTestLabel` is the test-lock label of the pre-push run, for a repo with a test lock only.
   `cli` is the command that runs the Bismuth CLI (`["bun", "<checkout>/cli/src/index.ts"]` runs it
   from a source checkout). `testLock` is `{ "script": "<the lock script>", "slotsEnv": "<the variable
   that overrides its DEFAULT_SLOTS>" }` for a repo with a machine-wide test lock, else `null`.
   `heavy` lists regular expressions for the repo's commands that take several cores or gigabytes (a
   sweep over every story, a production build): a hook refuses one that is not run through `heavy.ts`.
   `testApp` lists those that start the repo's own desktop app (the built binary, its dev command): a hook refuses
   one, also inside a shell script, that does not start it through `hidden.ts`, which kills the app once it can be seen.
   `testTemp` lists how the names of the folders the repo's tests make in the temp folder start (names nothing
   else uses): the watcher removes the empty ones once they are a week old.
   `own` lists words only this project has (an env-variable prefix, a gate's script name), which
   `project.ts leaks` then refuses in the engine.
   `mergeGate` lets `land.ts` land a branch in one command; leave it out when the merge verify has no
   pass line of its own, and the roadmap session lands by hand (`roadmap/reference/landing.md`).
7. **Write the notes** `~/.claude/roadmap-projects/<slug>/project.md` from `template/project.md`, with exactly the sections
   below, each filled from step 3 and 5 or saying `none`. The skills read them by name.
8. **Check it:** `bun ~/.claude/skills/roadmap/scripts/project.ts check <slug>` prints `ok: …`.
   A `bad:` line is fixed before going on.
8b. **Write the coordinated pair** in `~/.claude/roadmap-projects/<slug>/`, from
   `template/coordinated.{json,md}`. `coordinated.json`:
   ```json
   {
       "maxTickets": null,
       "dashboardPage": null,
       "jobs": null,
       "panels": null,
       "look": null,
       "font": null
   }
   ```
   `null` means the number of tickets is computed, and the roadmap thread makes the dashboard at
   its first start, with the roadmap, the agent tree and the scheduled jobs as its panels. `<slug>.md` has the sections in "The coordinated notes file".
9. **Create the Roadmap:** `cd <repo> && bun ~/.claude/skills/roadmap/scripts/tk.ts init`, then
   `tk.ts list`, which prints every column empty.
10. **Commit** the project files to `~/.claude`, per `~/.claude/rules/commit-user-scope-config.md`.
    The repo's `.gitignore` line stays uncommitted: project commits wait for the user.
11. **Report** what was made (the paths, push on or off, the gate), then how to start, the
    commands each alone in a fenced block: `/roadmap` in a session in the repo's main checkout,
    `TICKET add <items>` there, and the dashboard:
    ```
    bun ~/.claude/skills/roadmap/scripts/dash.ts --project <slug>
    ```
    Then the other way, a Claude project: paste the standing instructions from
    `~/.claude/skills/coordinated-roadmap/reference/coordinator.md` ("The standing instructions", with
    `<slug>` filled in) into the project's instructions, once. They never change with an update: the
    roadmap thread sends the coordinator its rules as a message each time they change.

## The notes file

Every notes file has these sections, in this order, under `# <name>: roadmap notes` and a two-line
opening naming the repo:

| section | holds | read by |
|---|---|---|
| `## Gates` | merge verify command and its pass line; the quick checks, those of the commit's gate that take seconds and no test lock, as commands; pre-push run and the markers of its failure; bypasses never used; test lock and how to find a holder that outlived its push | `/roadmap` loop, Cancel a push, `/ticket` |
| `## Ranking` | the sorter's ranking rule and the evidence it measures | the sorter, through `TICKET add` |
| `## Sorter reads` | the directories the sorter may read: the repo, the vault, the memory dir | the sorter |
| `## Design tickets` | the design skill, or `none` | `/ticket` Start step 6 |
| `## What a ticket builds` | what a ticket may change, and what belongs to someone else | `/ticket` |
| `## Daily reviews` | reviews of outside sources (an error log, a nightly job's findings) that add items to the Roadmap once a day, each with its own section, or `none` | `/roadmap` loop step 7 |
| `## Only here` | rules and steps of this project alone, one per line, or `none`; a line that names nothing of the project is also filed in `~/.claude/workflow/engine-requests.md` | `/roadmap` and `/ticket`, after the engine's text; it wins |

The pass line must be text the log ends in. A gate that prints none is run as
`<command>; echo "exit $?"`, and its pass line is `exit 0`. A repo with no checks at all says so
under Gates: merges then land on a clean merge alone, and the report says that.

The memory dir is `~/.claude/projects/<repo path, / as ->/memory`
(`/Users/m/Documents/dev/portfolio` → `~/.claude/projects/-Users-m-Documents-dev-portfolio/memory`).
`ls ~/.claude/projects | grep <repo folder name>` shows it; take the name without a `.<hash>`
suffix. List it even when it does not exist yet.

## The files a project may add

None is needed to start; each is made when the project has something to put in it.

| in the overlay | holds | read by |
|---|---|---|
| `product.md` | who the project is for, what they come for, what is decided and what is open | every ticket before its plan |
| `security.md` | what is protected and from whom, what every change keeps, what is accepted on purpose | every ticket before its plan, and the security reviewer |
| `verify/<name>.md` | how to check one kind of thing in this project by using it; `paths:` and `when:` at the top | a ticket's Review stage, through `verify.ts` |
| `routines/<name>.md` | a check that repeats every few days; `every:`, `model:`, `effort:` and `minutes:` at the top, `does:` the line the dashboard shows | the roadmap session, through `routines.ts` |

They are private: they reach a cloud ticket inside its brief and never go in a repo. A page an agent wrote says it is a draft until the user
has read it.

## The coordinated notes file

`roadmap-projects/<slug>/coordinated.md` has these sections, under `# <name>: coordinated roadmap notes`:

| section | holds |
|---|---|
| `## Links` | how a ticket makes a link the user can open, and how to check it serves the ticket's worktree |
| `## Nothing to try` | the kinds of change that land on review alone, or `none` when the user sees everything |
| `## Saved data` | the code that can lose the user's data, or `none` |

## Failure modes

- A slug or Roadmap path another project uses: `project.ts check` prints `bad: shares its repo or
  Roadmap with project <slug>`. Pick another.
- `tk init` in a repo whose config is missing prints `no Roadmap is set up for <repo>`: step 6 did
  not write the file, or wrote it under another `repo` path.
- `"push": true` with no `origin`: the roadmap session tries to push when the queue empties, and
  the push fails. `project.ts check` catches it.

## Verify

```bash
cd <repo> && bun ~/.claude/skills/roadmap/scripts/project.ts check   # ok: <slug> (…)
bun ~/.claude/skills/roadmap/scripts/tk.ts list                     # queued (0) …
bun ~/.claude/skills/roadmap/scripts/dash.ts --once --project <slug>
bun ~/.claude/skills/coordinated-roadmap/scripts/capacity.ts --project <slug>   # start <n> now, with the limits
```

Source: `~/.claude/skills/roadmap/scripts/project.ts`, `~/.claude/skills/roadmap/scripts/tk.ts` (`init`)
