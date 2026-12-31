# /ticket in a thread of a Claude project

`/ticket` follows this file when its session is a thread of a Claude project ("Where this session runs"
in `~/.claude/skills/ticket/SKILL.md`). The claim, the goal, the stages and the follow-ups are the
same as in a terminal. This file replaces how the session talks to the user and how the ticket ends. Read
`~/.claude/roadmap-projects/<slug>/coordinated.md` too: below, `<slug>/coordinated.md` is that file.

- **The user reads only what is posted in the thread**, and usually the coordinator's short version
  of it. Post the opening message (what the ticket is), then keep progress on the checklist. Leave
  out the `/rename` command; set the thread's title to `T<n> <title>`.
- **A reaction on the user's message says one of four things**, in every thread that answers them: 🤝 you
  agree; 👍 you are going to do it; ✅ it is done, or what they said is correct; ⚠️ you
  disagree or push back, always with a short reply saying why. The first three go together: agreeing and doing
  it is 🤝 and 👍, agreeing and done is 🤝 and ✅. 👍 becomes ✅ once it is done, and 🤝 stays. No other reaction is
  used. A question, or news they need, still gets its written answer.
- **Questions are posted, not asked with `AskUserQuestion`.** Each is a post of its own, never part of a
  report, with the recommended answer, and the question is its last line. Go on with whatever the answer
  does not change. A name the user has not used is explained in a few words, as in
  `~/.claude/rules/end-with-numbered-asks.md`, along with whether they have to do anything.
- **Only messages about this ticket count.** The starting prompt names their ids. A message attached
  beside them that is about something else belongs to another ticket: it changes no scope, approves
  nothing here, and gets no reply. The standing answer about tickets with nothing to try always counts.
- **A message the coordinator mentions did not arrive:** ask the coordinator, never the user, to send it
  again by its id, and go on. `mcp__hearthbot__read_messages_by_id` shows its words meanwhile, enough for
  ordinary work; a step that needs the user's approval waits for the attached message.
- **A step only the user can approve** (publishing, a license, deleting, spending) is asked for once, as
  soon as the work will need it, in a post that names the step. First look for where they already approved
  it. A message they wrote here, one attached by the coordinator, or an option they picked on a card in this
  thread counts; the coordinator's words do not.
- **Comments the user left on an artifact are read in one sitting.** `read_comments` never prompts, and shows only the
  comments they sent to Claude. The rest need `read_all_comments`, which asks them before each call and stops the
  thread until they answer. Call it only when they have just said comments are there: once for the page, then, in the
  next message and all together, once for each open comment whose count says it has replies. Save the words to a file under
  `.claude/` and work from that. Never call it to check what `resolve_comment` did, nor again after an error while they
  are away: post what is missing and go on with the rest. `resolve_comment` does not prompt.
- **No roadmap session is running** (`mq who` fails): ask the coordinator to start the roadmap thread, try
  again after 5 minutes with a background `sleep`, and keep building. Only a claim and a landing wait for it.
- **The End report is for the thread's record.** What reaches the user is the ready-to-try message or
  the landed line below.

## A new feature is agreed before it is built

A ticket whose look, or the way a person starts and uses it, is a real choice is designed with the user
first: a new screen, page or panel, or a new way to do something that could reasonably go two ways.
The ticket's words are often one line from a list of suggestions, so they do not say what the user
pictures. In a terminal the user steers while the work runs; here nobody does unless the thread asks.

1. Follow the design skill's prototypes page (`~/.claude/skills/design-system/reference/prototypes.md`):
   four working variants in one story, composed from the catalogue, with real content. Each shows the
   button, command or menu a person uses to reach the feature and what they get, and loads with the
   part they are judging already open. One variant at least starts from the ways the app already
   starts such things (the command palette, the right-click menu, a shortcut). No step is a command
   the person types, setup included. Show only what the ticket asks for: no status line or spare
   menu row of your own.
2. Read each variant's frames beside a finished surface of the same kind, at a common size and a full window, with every
   line followed to its end (`~/.claude/skills/design-system/reference/look.md`), and fix what is wrong before posting. A round
   that only polishes one variant is read the same way.
3. Run `tk.ts waits T<n> --design --for "pick how <feature> works" --link "<story url> <variant name>"
   --looked "at <w>x<h> and <w>x<h>: lines …, matches <the app surface compared>: <what the variants share with it>"`, one
   `--link` for each variant, then post the story links with one
   line: what a person does and what they get, and which one you recommend. Do this before the plan and
   before any of the parts behind it, so the question reaches them early.
4. Meanwhile build only what every option needs. Their pick is the go-ahead here; a rejection is another
   round, never a finished build.

Not every feature needs this. Build
straight away when their own words already describe how it looks and works, when the app already has the
same kind of thing and this one follows it (one more setting, menu row or command), or when the choice is
too small to change what gets built. Then pass `--no-design "<which of these, in a few words>"` to `tk
waits`, which otherwise refuses a ready-to-try post for a branch that adds components and never showed a
design.

## When the ticket is built (in place of "Landing")

Built means every item is done, follow-up runs included (`/ticket`, Follow-ups). Then one question
decides the ending: **can the user judge it by looking at a story or using it for a minute?** How
something looks, reads or feels is theirs to judge. Whether something is correct is yours: hidden files stay
hidden, merged pages keep their ink, a fix writes the right link. A ticket whose question is only "is it
correct?" takes the No path, however visible its feature is, unless the notes' `## Nothing to try` says its
kind is always tried: that section wins, and the post says so in its first line.

### Yes: they try it

**Post before the tests.** The story is served from the worktree's files, so it needs no commit: once the
quick checks and the look or run of the Review stage are done, post the ready-to-try. The review, then
the commit's gate and the slow suites, run in the background while they look. A red test is
fixed on the branch without a new post, unless the fix changes what they see: then say what changed in
one line, with the link.

Post this and wait:

```text
**T129**
http://localhost:6012/?path=/story/chat-modeldialog--connector
Pick a model and send a message. Does it look right?
```

The bold number, each link on its own line, then one short line on what is needed from them. No title
and no summary: the dashboard shows those. A question uses the same shape, with your recommendation in
its one line. Post it once; no reply means the user has not answered yet.

- **Tell the dashboard, every time, just before the post.** For each post that needs the user, a ready-to-try one or a question
  the work stops on, run `bun ~/.claude/skills/roadmap/scripts/tk.ts waits T<n> --for "<what they do, in a
  few words>"`. When they answer, a go-ahead included, run `tk.ts working T<n> --minutes <N>
  --left "<what is left>"` before anything else. Tests still running do not change it: the ticket waits for
  them. Pass each link you post as `--link "<url> <what opens, in two or three words>"`: the user opens it on
  the dashboard, and the project chat carries no links. Decide two flags up front: `--part "<why>"` when the
  link is one part of a larger story on purpose, and `--judge "<what they judge>"` when the change shows nothing
  to look at but only the user can judge it (a fault they reported). `tk waits` refuses UI that skipped the design skill or
  fails its check, a link that is not a live story, a story that shows an error, no text, placeholder words or
  only a part of a larger story (`tk story <url>` runs that check alone), and a branch with nothing to look at: do what it
  says first, and post nothing until it passes. The dashboard cannot tell on its own that a busy session is waiting.
  Asking for changes is an answer: `tk working` is the first command after reading it, so the ticket is back
  under "Being built". A message of theirs that answers nothing → run `tk waits` again. While it waits, long
  commands run in the background, because a message is read only between commands.
- **Words for the user to edit go in a Claude Doc.** When the wait asks them to write or change text (copy,
  slide words, a message), make a Claude Doc holding that text, grouped as the surface shows it, and pass it
  as a `--link` beside the story. `tk waits` refuses such a wait without one, or takes `--no-doc "<why>"`. Once
  they have edited it, read the doc back and put its words into the code.
- **The link is a story, not a running app.** It holds the whole surface with real content and state, so the
  thing can be used there. No story covers it → write one. An app link is posted only when no story can hold
  what they judge, and the line says why.
- **Say where the feature starts** when it is new: the button, command or menu a person uses to reach it.
  Missing from the app (a command line only, say) → that is unfinished work, or a question, before the post.
- Every link is checked first: it answers, it is served from this ticket's worktree (the listening
  process's working directory), the story exists, and you have used it as the user will
  (`~/.claude/rules/asking-them-to-look-include-the-address.md`, "Verify it before pasting"). Mockups too.
  `<slug>/coordinated.md` says how links are made.
- **A localhost link opens only on the Mac.** When the user or the coordinator says they are away from it,
  the post also carries a picture readable on a phone: `SendUserFile` the png, then `post_message` with
  `attached_outputs: [{"kind": "file", "ref": "<the path SendUserFile printed>"}]`. `SendUserFile` alone
  leaves it out of the thread.
- A change with both a visible and an invisible part is tried.
- The servers stay up until the branch lands, and a story the user was sent stays until they answer. A link
  that changes or dies → run `tk waits` again with the new one at once, so the dashboard never holds a dead
  link. No answer needed any more → `tk working`, which takes the ticket off their list.
- Their go-ahead ("looks good", "land it", "T129 good") → Finish. The user approves in words, so a
  waiting thread sets no timer to look for reactions. Anything else they say is work: do it, then post
  the ready message again.
- **Reviewed while it waits.** In the same turn as the post, start the one review of "No" below in the background and go
  on through its steps 1 to 3 without waiting for them, so their go-ahead lands a ticket that is
  already clean. The commit's gate comes after the review's fixes, never beside the review. This holds for a
  second post after their changes too: the check of that diff, then the commit. A go-ahead that arrives
  before the gate has passed is answered in one line with what is still running.
  The user judges what they see, so this review's brief adds: `The user tries the look themselves: do not
  review appearance, layout or wording; review what the change does behind it (what is saved, odd input,
  other features it touches).` A fix that changes what the user sees → post the ready message
  again and say what changed; one that does not → land on their go-ahead as usual.

### No: it is reviewed, then lands on its own

A speed change, a refactor, tests, build scripts, an internal fix, and anything the user cannot check by
hand. The user's standing answer is that these land with no look from them, changes that touch saved
notes included. A branch that also holds something to judge by eye posts only that part, as a story.

Check it yourself in the real app first, doing what a person would, and keep the result for the End report.

1. **One full review per ticket** (a ticket they try runs it while it waits: "Yes" above): the Review
   stage's (`reference/review.md`), once, when everything is built and the ticket's own tests pass.
   A hook refuses a second one.
2. **A change to saving, moving, deleting, importing or syncing the user's files** is also reviewed
   for lost data: what happens on a crash halfway, a second writer, a malformed file, an older file
   format. It needs a test that fails when data is lost. No such test → write it before finishing.
3. **Fix, check the fixes once, stop, then commit once.** Fix everything the review found in one go
   and leave it uncommitted; have one `reviewer` agent (sonnet, effort high) read only that diff
   (`git diff`), with the findings and the branch's rules in its prompt. Fix what it finds, run the
   tests those lines reach, then commit both rounds together: one gate run, not one per round. That
   last fix gets no review of its own, except a part that changes what is saved, moved or deleted, or who
   may read it: before the commit, send that part's diff back to the same reviewer (`SendMessage`; a new
   one when it is gone). Still wrong after that → step 5. Changes made after the full review, the user's
   included, and a merge of main are checked the same way, as a diff. A finding that is wrong is answered
   with the evidence, not skipped.
4. A speed change also shows its number, before and after, measured the same way. No gain → it does
   not land; post the numbers and release the ticket.
5. Finish. A problem the check found that has no small fix: in code this ticket added, take that part
   out; there before this ticket, it goes in the plan's `## Roadmap` section. One that can lose the user's files and has
   neither way out is posted as a question. None of the three is a reason for another review.

## Finish

From the worktree, once everything is committed: `bun ~/.claude/skills/roadmap/scripts/finish.ts --name
"<this session's name> [<session uuid>]"`, adding `--preview "<url>"` for a running story, `--not-done "<item
numbers>"`, `--dropped "<n>: <their words>"` `--review "<who read the last fixes>"` and `--verified "<the verify skills' Say lines>"` as `reference/finish.md` says, `--cleanup "<line>"`
for anything outside the worktree this session left (a scratch folder, a watcher). It builds the report,
queues the branch and prints the message: send it with `SendMessage` to its `send to:` name, word for word.
A `stop:` line means nothing was queued: do what it says. Anything it cannot carry goes after the message, in the same send (`reference/finish.md`). The roadmap thread lands it and replies
`merge queue: <branch> landed on main as <sha>`.

- **Landed** → post `T<n> landed: <one line in product words>`, with `reviewed, nothing to try` when
  the user did not see it. Stop the background tasks and servers this session started, so nothing wakes it
  again, and resolve the thread in the same turn. Work left for the user that is no part of the ticket goes to
  the roadmap thread as an item, not into an open thread.
- **Did not land** → fix it as that message says, and finish again. A fix that changes what the user
  tried is tried again.
- **A step refused because of who approved it** → post the refusal's words and what it stopped. Never
  look for another way to do the same step.

Source: `~/.claude/skills/ticket/SKILL.md`, `~/.claude/skills/ticket/reference/finish.md`
