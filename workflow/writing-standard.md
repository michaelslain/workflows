# Writing standard — docs that serve people, engineers and agents

The rules every writer follows when it creates or rewrites a docs page. **[E]** marks a rule backed by a measured study
or primary vendor documentation; unmarked rules are convergent practice (Diátaxis, Google's developer
style guide, Write the Docs, Next.js/Bun/Django contributor guides).

One docs tree serves three readers. **People** using the product want to get a task done. **Engineers**
want to know how it works and where to change it. **Agents** read one page, often ONE heading-delimited
section, with no memory of the rest. The rules below make a single page work for all three.

## The page skeleton

```markdown
# <The thing's name>

<Sentence 1: what it is and what it is for.> <Sentence 2: who needs this page, or what to know first,
with a link.>

<A minimal working example (a fenced, language-tagged block) or the key table. Before any internals.>

## <User-facing sections: tasks and questions, in the order a reader meets them>

## How it works

<Engineer section(s), LAST. The only place source files and symbols are named.>

Source: `path/to/a.ts`, `path/to/b.ts`
```

- **The opening describes the thing, never the page.** Not "This page covers…", "Use this
  reference to…", "Read this before…", and not a contents block. [Next.js contribution guide]
- **User sections never name a source file.** Paths, symbols and module names go under
  `## How it works` (or a heading that starts with it, e.g. `## How it works: layout cache`). An
  agent reading by section can then skip the internals, and a person never wades through them.
- **One `Source:` line, last, on any page that describes code.** Symbols or files, never line
  numbers. Guides and pure user pages need none.
- **A page over ~300 lines may carry a one-line-per-section contents list — after the opening and
  example, never before.** Over ~500 lines, split it (keep the old path as the parent page).

### Page types

| type | for | fixed H2s |
|---|---|---|
| **guide** (how-to, agent "read this before X") | doing one task | the task's steps, then `Working example`, `Config keys` (or `Keys`), `Failure modes`, `Verify` |
| **reference** | looking things up | one section per item or group; tables of key / type / default / effect |
| **concept** | understanding | what it is, how it fits, why it is this way |
| **tutorial / getting started** | a first success | numbered steps, each with a visible result |

A repo's existing per-type headings win where tests pin them; the project's notes name them.

## Content rules

1. **Present tense, current behaviour only.** Describe what IS. Delete "was removed", "no longer",
   "previously", "used to", "is gone", "formerly", "retired", "legacy", "vestigial", "EPITAPH",
   "now", "new", "currently", "not yet", "soon". [Google: timeless documentation] A page never
   mentions deleted code: the name of a removed thing, read in an isolated section, looks like a live
   identifier to an agent. [E: Anthropic skill guidance; negation-priming preprints]
2. **History has one home.** Git and the changelog hold the story. What a user with an OLD install
   or vault must DO goes on one migration page (e.g. `overview/migrating.md`), keyed by symptom and
   action, never by commit. That is the only page allowed the words in rule 1.
3. **No commit hashes, issue/PR numbers, "as of <date>", or measured snapshots** ("629 test files",
   "~11s") in prose. If a number matters, say how to get it (`bun test --list | wc -l`).
4. **No hand-written counts or inventories** ("ten backends", "55 commands", "seven workspaces")
   unless a test pins them. Write the property ("every command in `COMMAND_CATALOG`") or link to the
   one page that owns the list. Counts are the first fact to rot and the one agents quote. [E: Cursor
   rules docs, Neon]
5. **One owner page per fact.** Before writing a fact, decide which page owns it; every other page
   gets one line and a link. Duplicates drift, and an agent resolves contradictions arbitrarily.
   [E: Anthropic memory docs]
6. **Every `##` section stands alone.** Its first sentence names the subject ("A base's `source:` key
   …"). No "see above", "as mentioned", "the previous section", no pronoun whose noun is under another
   heading. Define a term where it is used, in a clause, or link it. [E: Anthropic contextual retrieval
   — context-free chunks retrieve 35–67% worse]
7. **Front-load.** The answer, rule or command is in the first two lines of a section; the why and
   the caveats follow. [E: lost in the middle]
8. **Headings say the question or task**, in sentence case, no skipped levels: "Filter a base by
   tag", not "Filtering". The heading is half of a search hit. Headings are link anchors: when you
   rename one, fix every `page.md#anchor` link to it.
9. **Tables for 3+ attributes per item; lists for single items; prose for reasoning.** Introduce
   each table with a sentence. A table cell holds a phrase, not a paragraph — over ~200 characters,
   move it to prose under the table. Every config key gets a row: key, type, allowed values,
   default, effect.
10. **Bold only for UI labels and a term's first definition.** At most one bold span per paragraph;
    no ALL-CAPS emphasis. Emphasis everywhere is emphasis nowhere.
11. **Short paragraphs, short lines.** A paragraph is at most ~5 lines; a source line in the
    markdown stays under ~300 characters (one sentence per line is fine).
12. **Examples are real.** Copy them from tests, fixtures or a run you did, in a fenced block with
    a language tag. Agents reuse example lines verbatim. [V: Vercel — 61% of answers with code reused
    page lines]
13. **Voice.** Second person and imperative for tasks ("Open the base, then…"); active voice; plain
    words; no "simply", "just", "easily", "obviously".
14. **Guides an agent must follow** carry: one-line scope, numbered imperative steps with ONE default
    path, one complete working example, a key table, failure modes written as "if X, then Y happens
    silently; do Z", and a verify step with a command and its expected output. [E: Anthropic skill
    best practices; Claude Code best practices]
15. **Say what silently fails.** A wrong value that falls back to a default without an error is the
    most valuable line on the page.
16. **Verify every fact against the code** — path, command, flag, key, default, enum value, and
    every "to do X, do Y" step. A claim you cannot verify goes in your report as unresolved; never
    guess, and never keep a claim just because the old page made it. A sentence the request did not
    ask for, inferred instead of read, is the likeliest wrong line on the page: verify it or cut it.

## Size budgets

| surface | budget |
|---|---|
| guide | under ~200 lines; agent guides under 500 [E: Anthropic skills] |
| reference page | under ~500 lines; generated or table-shaped reference may run longer |
| section | ~150–600 tokens of prose plus its code |
| CLAUDE.md | under 200 lines [E: Anthropic memory docs] |

## The always-loaded layer (CLAUDE.md, MCP server instructions)

- **A routing table, commands and traps — not an overview.** Overview-style context files measured
  no accuracy gain and ~20% more cost [E: ETH Zurich, arXiv 2602.11988]. Keep: commands a session
  cannot guess, gates, conventions that fail silently, traps, and "to do X, read Y" rows.
- **Put the trigger in always-loaded text, with the verbs agents use.** Opt-in docs were never
  opened in 56% of one vendor eval; an always-present index scored 100% [V: Vercel].
- Ask of every line: "would removing this cause a mistake?" If not, cut it or move it to its page.

## Lint what you can

Rules 1, 3 and 8 are mechanical: a docs gate can fail on history words outside the migration page,
on commit hashes, and on `page.md#anchor` links whose heading does not exist. Prefer adding such a
check to the repo's docs gate over repeating the rule in prompts.
