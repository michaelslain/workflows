# Ideas — a big idea gets two short pages before it gets tickets

Read by the roadmap session when an item is a big idea, and when the user answers one.

**A big idea** is one thing whose parts take more than one ticket, or a surface or subsystem the project does not have. A
fix, a setting, a view beside the others or anything one ticket builds is not one: it goes straight through `TICKET add`.
Unsure → it is not. The user saying "write it up first" makes anything one.

Its pages are one note in the vault, `ideas/<name>.md` beside the Roadmap, where the user reads and edits it. Every ticket
of the idea carries the note whole: a part built alone still knows what the whole is for.

## Write it

1. `bun ~/.claude/skills/roadmap/scripts/idea.ts new "<name>" --words "<their words, unchanged>"` makes the note and prints its path.
2. Put the idea on the Roadmap as ONE item through `TICKET add`, then `tk ask` its ticket with `the idea's pages are being
   written`, so nothing starts it.
3. One agent writes it (`model: "opus"`, `effort: "high"`), given the path, the user's words, the project's notes and its
   product and security pages, the repo, and this:

   ```
   Fill the three sections of <path>. Keep the user's words at the top as they are. Plain words, present tense, each of the
   first two sections about one page and never more.
   "What we want and why": who it is for, what they do today instead, what they can do afterwards, how we know it worked,
   and what it leaves out.
   "How it is built": the shape of it, what it reuses of what the repo has (read the code), what is new, where the data
   lives, what could go wrong with the user's data, privacy and safety, and for each real choice the one you recommend with why.
   "Parts": one "- " line for each piece that can land on its own and is useful or harmless by itself, in the order they
   must land, each a goal: what is wanted; done when; touches; "after: <an earlier part>" when it needs one.
   A choice only the user can make goes under a last heading "## For you to decide", with your recommendation. Look nothing
   up from memory that the repo or the web can answer. Change no other file.
   ```
4. Read it as the user would. A part that is really three, or a page that explains instead of deciding, goes back once.
5. Ask for their yes: `tk ask T<n> "<one line>" --link "<where they can read it> read the two pages"`. In a Claude project
   attach the note to the post as a file, since the user may be on a phone.

## When they answer

- **They edited the note, or say what to change** → their edits stay; the rest is changed around them, and they are asked again only when the change was more than what they said.
- **Yes** → `idea.ts approve "<name>" --words "<their yes>"`. It prints one Roadmap item per part, each naming the idea.
  Put them in with `TICKET add`, then drop the idea's own item with the reason `now its parts`. The sorter keeps the order the
  parts name through `after`.
- **No** → the ticket is dropped or goes to the back burner as they say. The note stays.

An item that names an idea without an approved note does not start: `cloud.ts brief` refuses it, and `tk goal` writes the
reason in the goal file.

## When building shows the note is wrong

The ticket says so in its report's Roadmap lines as `idea <name>: <what is not true, and what it did instead>`. The roadmap
session corrects "How it is built" in the note, so the next part reads the truth. A change to "What we want and why" is asked first.

Source: `~/.claude/skills/roadmap/scripts/idea.ts`
