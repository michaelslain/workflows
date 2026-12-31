# Tickets — a project's Roadmap

The roadmap session (`~/.claude/skills/roadmap/SKILL.md`) reads this file when the user types
`TICKET …` in it, and when a landed branch's report lists Roadmap items.

A project's Roadmap is the one list of that project's work: a kanban base in the vault, at the
`base` path its config names (`bun ~/.claude/skills/roadmap/scripts/project.ts` prints it), one card per
**ticket**, a ticket being the work one `/ticket` session builds on one branch. The columns:

| column | a ticket in it |
|---|---|
| `ready` | can start now |
| `waiting` | needs another ticket or something outside the Roadmap first (a release, an account) |
| `question` | needs the user's answer before it can start |
| `back burner` | was set aside by the user |
| `in progress` | is being built by one `/ticket` session |
| `landed` | is on main |

The tickets of the first four columns are the **queued** tickets: one ranking runs through all four,
highest priority first (`order` 1 is the top card). Items that touch the same part of the app share a
ticket.

```bash
bun ~/.claude/skills/roadmap/scripts/tk.ts list
```

Every read and write goes through `tk` (the path above, typed in full every time), never an edit
of the file and never a raw `bismuth row` call: `tk` holds the Roadmap's lock and keeps `order`
numbered. `tk` with no command prints its command list. `tk` resolves the project from the cwd's
repo, so it runs from the main checkout or one of its worktrees.

## Where it runs

Every Roadmap write (`add`, `release`, `drop`, `apply`, `start`, `land`) is made by the roadmap
session, the one the user started with `/roadmap`. `TICKET` is typed there. Any other session may
read with `tk` (`list`, `show`, `check`); a write it needs goes to the roadmap session with
`SendMessage` to the `to:` that `mq who` prints, quoting the user's exact words. A `/ticket` session
never writes the Roadmap: it asks the roadmap session by message.

## `TICKET N`: hand out the top N tickets

`TICKET 3` prints `/ticket T<n>` prompts for the 3 highest `ready` tickets that no session has
claimed, one prompt per new session. `/ticket` (`~/.claude/skills/ticket/SKILL.md`) is the client
side: it claims the ticket, writes its goal file from the live card, and builds it through its own
stages.

1. Run `tk check`. When it prints a `resort:` line, re-sort first (see "Re-sort").
2. Run `tk next N`. It prints one `/ticket T<n>` line each.
3. Run `tk resumes`. A ticket on it that is queued and not marked `held`, or `in progress` under a session
   `claude agents --json` does not list, was handed off mid-build: print its `/ticket T<n>` line
   first, labelled `resumes its handoff`, counted toward N. `/ticket` reads the ticket file's
   `Resume: <file>` line and continues there (`/ticket`, `reference/start.md` case A).
4. Run the stale check (below); a ticket printed in step 3 is not also printed as `stale?`.
5. Reply with the `/ticket` lines, each alone in its own fenced block so each copies in one click,
   then any `stale?` and `check:` lines. Nothing else.

`tk next` marks nothing: a ticket moves to `in progress` only when the `/ticket` session that builds it
starts and claims it (`tk start`). It skips every
queued ticket outside `ready` and prints why (`question: <question> (T<n>)`); see "Why a queued ticket
cannot start". A ticket the sorter marked `after` an in-progress ticket is in `waiting` until that one
lands. The prompt carries no mode: each ticket's size (its `mode`,
set by the sorter) is a hint `/ticket` reads when it plans.

## `ADD <items>` or `TICKET add <items>`: put work into the Roadmap

`ADD <items>` and `TICKET add <items>` are the same command. Everything after the word is the user's
own description of the work: several lines, or several separate changes in one sentence, are several
items. It always goes through the sorter below, which groups each item with the tickets that touch
the same part of the app. Never ask the user which ticket an item belongs to, and never build it here.

Work enters the Roadmap only when the user hands it over, or when the roadmap session lands a branch whose
finish report lists `Roadmap:` items (a `/ticket` session never runs `TICKET add`; it
hands its follow-up items to the roadmap session through that report).
Nothing reads the user's notebook or inbox on its own: an item comes from there only when they
name it. When they name a page of a scan or a recording, read the source the notes' `## Only here`
names, not a transcript of it, and take exactly the items they name.

`TICKET add` with no items is a re-sort: the same steps with an empty items file.

**A GitHub issue** is picked up when the user says so, never on its own.

- **Picked up:** its item says `GitHub issue <n>:` and then what is right once it is fixed. The number is how the fix finds its way
  back, so an item that only mentions an issue words it another way. Nothing changes on GitHub: no label, no comment.
- **Fixed, landed and pushed:** `issues.ts due` lists it after the push. Run `issues.ts close <n> --says "<one line>"`,
  which comments `Fixed in <link to the commit>` with the line under it and closes the issue as completed. It goes out from
  the user's account in a project whose config says `closeIssues: true`, which is their standing yes: no asking per issue.
- **The line** says what is different for the person who reported it, in the issue's own words. It is public, so it holds no
  ticket number, nothing private and no note on who or what wrote it.
- An issue fixed in part stays open until the item that holds the rest has landed too.

0. **A big idea is written up before it is split.** An item whose parts take more than one ticket, or that adds a surface or
   subsystem the project does not have, follows `reference/ideas.md` first: two short pages the user approves, then its
   parts come back here as items.
1. **Write each item as a goal, one line, ending in its source** (`(from: <where> <date> p<N>)`,
   `(from: <slug>)` for a branch's follow-up, or `(from: chat)`), one per line in an items file.
   The Roadmap keeps goals, never plans. A goal says, in this order and only as far as each is
   known: what is wanted; `done when` what a person can then see or do; `touches` the surface or
   files it most likely changes (one search of the repo per item, no more); `open:` a question only
   the user can answer. It keeps every specific the user gave (names, numbers, a label in quotes)
   and adds no step, no approach and no order of work: how to build it is the ticket's Plan stage.
   An item that arrives already written this way (a branch's follow-up) is kept as it is. The
   sorter never rewords a line after this step.
2. Dispatch ONE agent, `effort: "high"`: `model: "sonnet"` for up to ten new items, `model: "opus"` for
   more, for a re-sort of the whole queue, and for an answer `tk apply` refused twice. It gets the sorter prompt below, the new items, the output of `tk list --json`,
   the `repeat:` lines of `tk check`,
   and the notes' `## Ranking` and `## Sorter reads` sections pasted in. It stays an agent even
   when this session is Opus at high effort: measuring the ranking evidence can read a week of
   history and logs, which would otherwise fill the long-lived roadmap session's context, and the
   agent sorts while the next merge's gate runs.
3. Run `tk apply <answer file> --new <items file>`. Under the lock it re-reads the Roadmap and
   checks the whole answer before writing anything, and refuses it whole when a named ticket is no
   longer queued (a `/ticket` session claimed it meanwhile), a ticket is named twice, any item of any queued
   ticket is missing from the answer, or a new item is reworded, merged, dropped or placed twice.
   On a refusal, send it back to the sorter with a fresh `tk list --json` until the answer applies.
   **Pairs under `same` are yours to settle**, not the sorter's: `apply` refuses until each one carries `merge`. Read both
   items whole. They ask for the same thing → `"merge":"<one line that says both>"`, with every specific and source of
   either; the kept item takes that line and the other is marked dropped on its ticket. They do not → `"merge":false`,
   and the pair is never named again. A `repeat:` line `apply` prints at the end is a pair the sorter missed: the
   next sort gets these lines and names it, so re-sort now only when one of the two is about to start.
4. Reply with `tk list`'s queued tickets and what `apply` printed.

**The sorter prompt** (fill in the project's name, the items, the list, the notes' Ranking and
Sorter reads sections, today's date and the answer path):

```
You sort the <project> Roadmap: the queued tickets of a kanban where one ticket is the work one
session builds on one branch through /ticket. Current Roadmap (JSON): <tk list --json>. New items: <items>.

1. Group. Put each new item into an existing queued ticket or a new one. Items that touch the same
   part of the app belong in one ticket (one session holds that context once, and parallel tickets
   then do not collide at merge). Group hard: starting and landing a ticket costs the same for a
   one-line fix as for a day's work, so a small fix never gets a ticket of its own while another
   queued ticket can hold it. Put small fixes together by area first, then by workspace, up to about
   six to a ticket, even when they are unrelated. Keep apart an item that is a feature of its own, one
   that waits for something the others do not, and one so urgent it must land before the rest. A
   ticket stays what one session builds; more than that splits.
   You may also regroup existing queued items. Never touch in-progress or landed tickets.
   Items that name the same idea, `(idea: <name>)`, are the parts of one thing: keep them in the order their text
   gives, one ticket a part or neighbours together, the later ones "after" the earlier.
   A new item that a queued or in-progress ticket already holds is not placed: list it under
   "already" with that ticket. Two open items that ask for the same thing are listed under "same", the fuller one as
   "keep" and the other as "drop": two queued items, or a queued one ("drop") and one of an in-progress ticket ("keep").
   Look for an item written again in other words or with more to it, and for one that says it replaces another. The
   `repeat:` lines are pairs that share words: judge each by what it asks for. Related items that each need their own
   work are not the same. Both items of a pair still stand in "queued". A queued ticket that touches the same part of the app as an
   in-progress ticket carries "after":"T<n>" for that ticket. Never reword, merge or drop an item.
2. Rank all the queued tickets, whatever their `state`, highest priority first, by this project's ranking rule:
   <the notes' Ranking section>
   On a tie, a ticket that changes something the user sees or meets ranks above one that only
   fixes a test, a check or tooling; size breaks what is still tied (smaller first). Measure the
   rule's evidence, do not guess. Every re-sort ranks the whole column from scratch; the current
   order is not a constraint.
   Read the user's rulings first: every file in <memory dir> whose frontmatter says `type: feedback`
   or `type: project`. A queued ticket whose premise a ruling contradicts (the ruling says that work
   answers nothing, is not wanted, or waits for something that has not happened) is listed under
   "conflicts" with the ruling's name and one line why. It stays in "queued" with its items; the
   conflict holds it until the user answers. A ticket's own leftovers (a half-done run, cached
   data) are no evidence the work is still wanted.
3. Pick each queued ticket's size, written as its mode: "default" when one session can make
   the change from a short plan of its own, which is most tickets, a group of small fixes included;
   split a large feature into default tickets first, each one a whole part that is useful and can land
   on its own, about an hour of work (a default ticket lands 24 minutes after its claim in the middle
   case, a deep one 172: measured 2026-12-14 on 132 landed tickets). Parts that need each other stay in one
   ticket: a part that must wait for another to land gains nothing from the split;
   "deep" only when the work cannot be split so and is too large for one session: several subsystems that can be built side by
   side, about 1,600 changed lines or more. Below that size deep costs over twice as much for the
   same lines (measured 2026-12-14 on 103 landed tickets); "deep inf" when it is deep work made of many small tasks of one
   shape (a mechanical sweep), which one script of uniform steps builds. Re-pick every queued ticket's mode on every sort.
   A ticket that can only be built on this machine carries "local":"<why, a few words>": it reads private
   data that is not in the repo (chat logs, a cache, the user's own files, vault or skills), or needs a program, device or
   sign-in only this machine has, or the user said it is on their computer. One that merely names a file to send along does not.
   <only when `smallModel` in the project's coordinated.json is set:> A default ticket without a `model` carries
   "model":"sonnet" when every item is a small fix whose mistake is easy to see and to undo, small design changes included:
   spacing, alignment, a colour, an icon, a label, moving or swapping a control for one the app has. It gets "model":"opus"
   when any item is about privacy or who may read or write something, saved data (undo, moves, deletes, sync, file formats),
   a security check, a new look, screen or way to use something that the user picks from versions, a change to the whole
   design system, styling inside a third-party text editor, or a fault whose cause is unknown. In doubt: opus. A mark that is
   there stays, and changes only from sonnet to opus, when a new item calls for it.
4. Write the answer as JSON to <answer path>:
   {"queued":[{"ticket":"T3" or null for a new ticket,"title":"<lowercase, a few words>",
     "items":["<item text with its (from: …) source>", …],
     "about":"<what it changes for the user, plain words, under 60 characters, no file or command names>",
     "why":"<the ranking evidence, one line>",
     "mode":"default" | "deep" | "deep inf","after":"T<n>" (only when step 1 says so),
     "local":"<why>" (only when step 3 says so),"model":"sonnet" | "opus" (only when step 3 says so)}, …],
    "already":[{"item":"<item text>","ticket":"T5"}, …],
    "same":[{"keep":"<item text>","drop":"<item text>"}, …],
    "conflicts":[{"ticket":"T5","ruling":"<memory name>: <why, one line>"}, …]}
   It lists EVERY queued ticket, in priority order. A queued ticket you leave out is deleted, so
   leave one out only when all its items moved into other tickets. Keep every item's text exactly,
   source included. Every new item appears exactly once, in a ticket's items or under "already".
You may read these directories (the notes' Sorter reads, the memory dir among them):
<the notes' Sorter reads section>
Read only; write only the answer file. Searches stay inside those directories, never / or ~.
Verify the JSON parses before you finish.
```

## Why a queued ticket cannot start

A ticket set aside is on the `back burner`, whether it was started or not; there is no other word or place for it. A ticket whose `after` names one on the back burner keeps waiting for it.

A queued ticket that cannot start is in `waiting`, `question` or `back burner`. It keeps its place in the
order, `tk next` skips it, and `tk unhold T<n>` moves it to `ready`:

| column | set with | ends when |
|---|---|---|
| `waiting`, for a ticket being built | the sorter's `after`; `tk` moves the card | that ticket lands; `tk` moves the card back to `ready` |
| `waiting`, for something outside | `tk block T<n> --on "<what it needs>"` | it is done: `tk unhold` |
| `question` | `tk ask T<n> --question "<the question>"`, plus `--link "<url> <words>"` for each thing they open to answer it | they answer: `tk unhold`, or `tk drop T<n> --reason "<their words>"` |
| `back burner` | `tk hold T<n> --reason "<why>"`, also for a ticket in progress: its claim ends, its branch and ticket file stay, and it takes no place | the user resumes it: `tk unhold` |

The card's `reason` field holds the text. The roadmap session checks the outside things of `waiting`
tickets when a landing or a release could have settled one.

The roadmap session runs `tk ask` in the same turn it asks the question, and `tk apply` does it for
every ticket the sorter lists under `conflicts`. No answer keeps it waiting; it is never handed out on a
guess. Only the user puts a ticket on the back burner. Name the columns to the user by these words, never
"on hold" or "queued". A built ticket the user has to try is waiting for them too, with no command.

## Bare `TICKET`

Run `tk check` and re-sort when it prints a `resort:` line (see "Re-sort"), then run `tk list` and
the stale check, and reply with their output.

## Re-sort

The queued order follows the notes' ranking rule, whose evidence (usage data, commits, whatever the
notes name) moves, so the order goes stale without new items.
`tk check` and `tk list` print a `resort:` line when the queued order differs from the last sort
(`.claude/coord/roadmap-sorted.json`, written by `tk apply`) or the last sort is older than 24
hours. `TICKET N` and bare `TICKET` then run `TICKET add`'s steps with no new items before they
hand out or show anything. `TICKET release T<n>` is followed by a re-sort, since the released
card returns to the top of the queue whatever the ranking rule says.

## Stale tickets

An `in progress` ticket whose session is gone is stale. On every `TICKET` run, compare each
`in progress` ticket's session id (the `[…]` of its session) with `~/.local/bin/claude agents
--json` (sessions rename themselves, so the name does not match): an id that is not listed prints
as `stale? T<n> (<session>, branch <branch>)`. The user decides: `TICKET release T<n>` puts it back in the queue
and re-sorts, or the session is resumed. Never release one on your own.

## `TICKET show T<n>`, `TICKET release T<n>` and `TICKET drop T<n>`

`show` runs `tk show T<n>`: the ticket with its items numbered. `release` runs `tk release T<n>`:
back to the top of `queued`, branch and session cleared, then the re-sort. `drop` runs `tk drop
T<n> --reason "<the user's words>"`, which deletes a queued or landed card, only when the user says
so in that message; an `in progress` card is released first. `tk drop T<n> --items 3,4 --reason
"<the user's words>"` marks items dropped on any card: they stay on it, recorded with those words,
and no later landing re-adds them.

## Handing off from a /ticket session

A `/ticket` session continues this branch's own unfinished work in the same session, as new plan
steps. Anything else goes in its plan's `## Roadmap` section, and the
roadmap session runs `TICKET add` with it once the branch lands. An item a ticket already holds
stays with that ticket. The `/ticket` session never runs `TICKET add` and never starts a new session
for it. `~/.claude/skills/ticket/SKILL.md` holds the client side in full.

## How it works

- **Claiming.** A `/ticket T<n>` session claims its own ticket before it creates a worktree: `tk
  start T<n> --branch <branch> --session "<name> [<session id>]"`, then `mq ticket <branch> T<n>`.
  The write holds the Roadmap's lock. A `/ticket <idea>` session, which has no ticket yet, asks the
  roadmap session with `ticket: new …`; it creates the card, claims it for that session and replies
  `ticket T<n> → <branch>`. `tk start` refuses a ticket
  already `in progress` and names who holds it, so two sessions never build one ticket; the same
  session (matched on its session id, the `[…]` part) claiming again only moves the ticket to a new branch name.
  `tk next` reserves nothing, so two `TICKET` runs before either prompt is pasted hand out the
  same tickets, and the second `/ticket` stops at its claim. After the claim, `tk goal T<n> --branch
  <branch>` writes the goal file from the live card under the main checkout's `.claude/tickets/`
  and prints its path. A `/ticket` run that stops with nothing to
  land messages
  `ticket: release T<n> (<reason>)`, or `ticket: T<n> dropped: "<their words>"` when the user
  dropped the work, and the roadmap session runs `tk release` or `tk drop`.
- **Landing.** Every final landing the roadmap session records prints a `tk land` line, and the roadmap session
  runs it. `tk land` lands the `in progress` ticket on that branch, ticks every item and prints `no
  ticket on <branch>` when there is none. With an
  explicit `T<n>` and a different recorded branch, it lands that ticket and prints a note. Items the
  branch did not do (the End report's `Ticket:` bullet names them) stay open with `--keep-open <item
  numbers>` (the numbers `tk show` prints); `tk land` prints them, and the roadmap session hands them to
  `TICKET add` as new work. Items the user dropped use `--dropped <numbers> --reason "<their
  words>"`: `tk land` records them as dropped, prints them under `dropped:`, and they never go to
  `TICKET add`.
- **Reading items.** `tk list` prints titles only. A check of whether a ticket already holds an
  item uses `tk list --items` or `tk list --json`.
- **Writes.** The Roadmap is a Bismuth base, so `tk` writes it with the Bismuth CLI: the command the
  config's `cli` names (default the installed `bismuth`; a project can run it from a source checkout,
  as `["bun", "<checkout>/cli/src/index.ts"]`). Its writes are `bismuth row set --match ticket=T<n>`
  (merges fields into one row, refuses an ambiguous match), `row add` and `row delete`, all under
  `<main checkout>/.claude/coord/roadmap.lock`, a file holding its holder's pid; a lock whose pid is
  gone, or older than 10 minutes, is taken over. A failed write prints the writes made before it.
  Ticket ids come from `<main checkout>/.claude/coord/roadmap-next-id` and are never reused.
- **The app.** Dragging a card in the Bismuth app writes whole rows outside `tk`'s lock, so a drag in the
  second after a `tk` write can put back what `tk` just changed. `tk check` names the result when
  it is an impossible state. A drag is not a priority override: the queue is always sorted by the
  ranking rule, so the next re-sort puts the card where the rule ranks it. Its column is kept: a card dragged to `back burner` is paused, and one dragged to
  `ready` can start, unless its `after` ticket is still being built.
- **Checks.** `tk check` (also printed by `tk list`) names impossible states: two cards with one
  id, `in progress` with no session, `landed` with no sha, a queued ticket that still names a session, a column `tk` does not know, two `in progress` tickets on one branch. It also prints the `resort:` lines, and a `repeat:` line for two open items that say nearly
  the same or one that says it replaces an item still open, which the next sort settles (`same`, above). With `--json`,
  `tk list` prints these lines to stderr so its stdout stays one JSON document.
  `tk` never repairs one on its own.
- **Which project.** `scripts/project.ts` resolves it: `TK_PROJECT=<slug>`, else `TK_REPO`'s
  project, else the cwd's main checkout. Outside any git repo it is the only project when there is
  one; inside a repo with no project `tk` refuses and names `/roadmap-init`.
- **Testing.** `TK_VAULT`, `TK_REPO` (with `TK_PROJECT`, that project on another repo) and `TK_CLI`
  point `tk` at a scratch vault, a scratch coordination directory and a CLI source entry;
  `TK_PROJECTS` points every script at another projects folder.

Source: `~/.claude/skills/roadmap/scripts/tk.ts`, `~/.claude/skills/roadmap/scripts/project.ts`
