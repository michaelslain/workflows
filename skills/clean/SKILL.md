---
name: clean
description: Use when asked to clean up the codebase, standardize patterns, remove duplication, simplify, fix inconsistencies or bugs found in passing, resync or rewrite the repo's docs and CLAUDE.md against the code, or run a code-quality maintenance pass over the whole repo rather than build a feature.
disable-model-invocation: true
---

# clean — whole-codebase quality sweep

Code-quality maintenance, not feature work: a codebase that is more standardized, less duplicated,
simpler, cheaper to run, better organized, consistent with its own CLAUDE.md, described truly by its
docs, and free of the bugs the sweep turns up. Three kinds of change are in scope:

1. **Refactors** (dedup, simplification, standardization, dead-code removal, reorganization,
   efficiency, altitude corrections, convention compliance) — **must preserve externally-observable
   behavior**.
2. **Bug fixes** — the one place behavior changes, wrong → right. Only **confirmed, high-confidence**
   bugs with a stated correct behavior. Ambiguous or design-judgment "bugs" are **deferred, not
   fixed**.

3. **Docs fixes** — a page or `CLAUDE.md` line changed to say what the code does. The code is the
   source: a docs task never changes code.

**Asked only about docs** ("resync the docs", "the docs are stale", "rewrite the docs"): survey the
`docs` angle alone, on the docs slices, and skip the code slices.

**This skill finds and triages. `/ticket` builds.** The sweep ends by writing a findings brief
and handing it to `/ticket`, which plans it, creates the worktree, builds the tasks with builder
agents behind a green gate, reviews the branch once, and reports what is left. Never implement the
units from here — not with a Workflow, not with `Agent`, not by hand.

> **`/simplify`** runs the same quality angles over **the current diff**, single-shot. `/clean` runs
> them over **the whole codebase**. Reach for `/simplify` after writing a change; `/clean` as a
> periodic sweep.

The fan-out phases run through the **`Workflow` tool** (this skill authorizes it). You are the
orchestrator: judgement, clustering, the plan. The agents read.

## The ten angles

The vocabulary of the whole skill — the survey `category` enum, the plan's task kinds, the report.

- **duplication** — the same logic, config or constant written more than once, AND code that
  re-implements something a shared/utility module already provides. Grep shared modules and files
  adjacent to the candidate, and **name the existing helper to call instead**. A per-workspace
  `.gitignore` repeating root IS duplication.
- **complexity** — redundant or derivable state, copy-paste with slight variation, deep nesting,
  defensive code for cases that cannot occur, an abstraction with one caller. **Name the simpler
  form that does the same job.**
- **inconsistency** — divergent naming, patterns, error handling or config for the same kind of
  thing. Divergent `tsconfig` options across packages ARE inconsistency.
- **dead-code** — unused exports, unreachable branches, commented-out code, dead config, stale
  scripts, orphaned files. **"Unused" is a claim about a symbol, so it is established with the
  language server, not grep**: the `LSP` tool's `findReferences` / `incomingCalls` (zero results =
  dead). Grep sees imports, comments and strings; a grep-only claim is `confidence: low`.
- **organization** — wrong-place files, modules to split or merge, redundant config files, a
  directory that no longer matches how the code is grouped.
- **efficiency** — wasted work: redundant computation or repeated I/O, independent operations run
  sequentially, blocking work on startup or a hot path, a superlinear walk over something now
  large, and **long-lived objects built from closures** (they keep the whole enclosing scope alive —
  prefer a class copying only the fields it needs). **Name the cheaper alternative.**
- **altitude** — a fix at the wrong depth: a symptom patched with a bandaid instead of the cause,
  or special cases layered onto shared infrastructure. **Name the general change** that deletes
  the special cases.
- **conventions** — clear violations of the governing CLAUDE.md files: `~/.claude/CLAUDE.md`, the
  repo root, and any `CLAUDE.md`/`CLAUDE.local.md` in an ancestor directory (a directory's file
  applies only at or below it). **Only with the exact rule quoted and the exact line that breaks
  it** — no style preference, no "spirit of the doc".
- **bug** — a genuine defect: logic error, wrong condition, off-by-one, unhandled case, race,
  incorrect output. **State the correct behavior and why.**
- **docs** — a docs page, README or `CLAUDE.md` that disagrees with the code: a claim the code
  contradicts (**quote the claim and what the code does**), something real and important with no
  page (**name the page it belongs on**), a page describing what does not exist, the same fact on
  several pages with no owner, and text that breaks `~/.claude/workflow/writing-standard.md`
  (history narration, hand-written counts, a page that opens by describing itself). For `CLAUDE.md`
  also: a command or path it cites that does not exist, a workspace it does not name, detail that
  belongs on a reference page, and its size against the standard's budget. No opinions on tone.

## Phase 0 — Preflight

1. `date '+%s %Y-%m-%dT%H:%M:%S%z'` — the run's start, for the plan header.
2. `git status`, `git rev-parse --abbrev-ref HEAD`, `git worktree list`. Note them. A dirty tree is
   fine — the build happens in a worktree of its own, so nothing here mixes
   with the user's WIP.
3. Find the verify commands (typecheck, test, lint, build) in CLAUDE.md / `package.json`. They go
   into the plan's `## Rules for builders` as the one-command gate. **Run the gate now on the untouched
   tree: a green baseline is required before a sweep.** A red baseline means every later failure is
   unattributable — report it and stop (or defer the sweep) rather than surveying on top of it.
   Record the **test count** from that run; the brief's no-decrease gate (Phase 3) compares to it.
   Golden and story snapshots are **re-blessed deliberately by you or the user, never by a
   builder** — a refactor task that needs a re-bless is reported, not self-approved.
4. **Collect the governing CLAUDE.md files** — `~/.claude/CLAUDE.md`, the repo root, and
   `find . -name 'CLAUDE*.md' -not -path '*/node_modules/*'` — and note which paths each governs.
5. Map the **whole repo, not just source**, and partition into ~5–6 non-overlapping slices that
   cover everything, including one dedicated **repo-config slice**: root + per-workspace
   `.gitignore`, every `package.json` (scripts, deps, workspace members, bin names),
   `tsconfig*.json`, `bunfig`/CI/`.npmrc`/lockfile, and empty or dangling directories. Code slices
   only see `.ts`/`.tsx`; duplicated or contradictory config is invisible to them, and this slice
   closes that gap. The remaining slices partition the source by workspace or directory.
6. **Docs slices** (`angle: 'docs'`), when the repo has docs: each pairs pages with the code they
   describe, about 2,000 to 4,000 lines of docs a slice. A page's own `Source:` line names its code;
   the index names it for pages without one. One **cross-cutting slice** holds `CLAUDE.md`, the
   index, the architecture overview and the codebase map, with whole-repo sources (root
   `package.json`, the workspace list, the command and settings catalogues): a page that counts or
   lists things across the repo is wrong more often than any area page. Run the repo's docs gate
   now and put its output in that slice. List every heading, table or phrase a test or tool parses
   (grep the tests for `docs/`): it goes in the brief as a do-not-break list.

## Phase 1 — Survey and refute (one Workflow, pipelined)

**Sample, tune, then sweep.** Run this Workflow first on ONE small slice (the repo-config slice or
the smallest code slice). Read its findings and the refuter's verdicts yourself: vague `instead`
lines, false positives, an angle that over- or under-fires all mean the prompt (`ANGLES`, the
rules below) is wrong. Fix the prompt, re-run the sample until its findings are what you would
accept, and only then run the full slice list (Airbnb's migration pattern: tune the brief on a
sample, then sweep).

`args` = the slice list: each `{ name, paths, claudeMd, model?, angle? }`. Every slice is surveyed, and its
judgement findings (bug, efficiency, altitude, conventions, docs) are handed straight to a refuter while
other slices are still being read — `pipeline`, not two barriers.
The survey runs on the default agent type, which receives CLAUDE.md; `Explore` does not.

| Role | Model / effort |
|---|---|
| survey (judges findings) | `sonnet` / `medium` |
| refuter | `sonnet` / `high` — keep it for any visual or behavioral claim |
| repo-config slice (`model: 'haiku'`) | `haiku`, **no effort** (Haiku has no effort parameter) |

```js
export const meta = {
  name: 'clean-survey',
  description: 'Survey the codebase for quality findings, then refute the judgement ones',
  phases: [{ title: 'Survey' }, { title: 'Refute' }],
}
const CATEGORIES = ['duplication','complexity','inconsistency','dead-code','organization','efficiency','altitude','conventions','bug','docs']
const JUDGEMENT = new Set(['bug','efficiency','altitude','conventions','docs'])
const FINDING = { type: 'object', required: ['category','file','detail','cost','instead'], properties: {
  category: { type: 'string', enum: CATEGORIES },
  file: { type: 'string' }, line: { type: 'number' }, detail: { type: 'string' }, snippet: { type: 'string' },
  cost: { type: 'string' },      // what is concretely duplicated, wasted, harder to maintain, or which rule is broken
  instead: { type: 'string' },   // the named alternative: existing helper, simpler form, cheaper path, deeper fix
  rulePath: { type: 'string' }, ruleQuote: { type: 'string' },   // conventions only
  correctBehavior: { type: 'string' },                             // bug only
  confidence: { type: 'string', enum: ['high','medium','low'] },   // required on bug/efficiency/altitude/dead-code
}}
const SURVEY = { type: 'object', required: ['findings'], properties: { findings: { type: 'array', items: FINDING } } }
const VERDICTS = { type: 'object', required: ['verdicts'], properties: { verdicts: { type: 'array', items: {
  type: 'object', required: ['index','verdict','reason'], properties: {
    index: { type: 'number' }, verdict: { type: 'string', enum: ['confirmed','refuted','unsure'] }, reason: { type: 'string' } } } } } }
const ANGLES = `
- duplication: the same logic/config/constant written more than once, OR code re-implementing something a shared/utility module already provides. Grep shared modules and adjacent files; name the existing helper. A per-workspace .gitignore repeating root IS duplication.
- complexity: redundant or derivable state, copy-paste with slight variation, deep nesting, defensive code for impossible cases, an abstraction with one caller. Name the simpler form.
- inconsistency: divergent naming/patterns/error-handling/config for the same kind of thing. Divergent tsconfig options across packages ARE inconsistency.
- dead-code: unused exports, unreachable branches, commented-out code, dead config, stale scripts, orphaned files. Establish "unused" with the LSP tool (findReferences / incomingCalls returning nothing), not grep; if LSP is unavailable say so and set confidence low.
- organization: wrong-place files, modules to split or merge, redundant config files, directories that no longer match how the code is grouped.
- efficiency: redundant computation or repeated I/O, independent operations run sequentially, blocking work on startup or a hot path, superlinear walks over data now large, long-lived objects built from closures that keep the enclosing scope alive. Name the cheaper alternative.
- altitude: a symptom patched with a bandaid instead of the cause, or special cases layered onto shared infrastructure. Name the general change that deletes the special cases.
- conventions: violations of the governing CLAUDE.md files listed below. Read them, then check the code. Only when you can quote the EXACT rule and the EXACT line that breaks it; fill rulePath and ruleQuote. No CLAUDE.md applies → nothing for this angle.
- bug: a genuine defect — logic error, wrong condition, off-by-one, unhandled case, race, incorrect output. Fill correctBehavior.
- docs: a docs page, README or CLAUDE.md that disagrees with the code. detail quotes the doc claim, instead says what the code does, with the file and symbol you read. Also: something real and important with no page (instead names the page), a page describing what does not exist, one fact on several pages with no owner, a cited command or path that does not exist, and text that breaks ~/.claude/workflow/writing-standard.md (read it first). Verify in the code, never from a filename or the doc itself. No tone or formatting opinions. No findings on a well-kept page is a valid answer.
`
const results = await pipeline(args.slices,
  s => agent(
    (s.angle === 'docs' ? `Report ONLY the docs category: audit the pages among these paths against the code among them. ` : '') +
    `Survey ONLY these paths for quality issues: ${s.paths.join(', ')}. Source and config/meta files ` +
    `(.gitignore, package.json, tsconfig, CI, scripts) get the same rigor.\n` +
    (s.claudeMd?.length ? `CLAUDE.md files governing this slice: ${s.claudeMd.join(', ')}\n` : '') +
    `Categories:\n${ANGLES}\n` +
    `Every finding fills cost and instead; a finding with no named alternative is not actionable — drop it. ` +
    `Fill confidence on bug, efficiency, altitude and dead-code: high = provably right with a clear change. ` +
    `Quote the snippet. Read-only — do NOT edit anything.`,
    { label: `survey:${s.name}`, phase: 'Survey', model: s.model ?? 'sonnet',
      ...((s.model ?? 'sonnet') === 'haiku' ? {} : { effort: 'medium' }),   // haiku rows carry no effort
      schema: SURVEY }),
  async (r, s) => {
    if (!r) return null
    const judged = r.findings.map((f, i) => ({ ...f, index: i })).filter(f => JUDGEMENT.has(f.category))
    if (!judged.length) return { slice: s.name, findings: r.findings, verdicts: [] }
    const v = await agent(
      `Try to REFUTE each of these findings by reading the code they cite. For each index return confirmed ` +
      `(you read the code and the finding is right as stated), refuted (wrong, and why — an import that does ` +
      `exist, a case that cannot occur, a rule quoted out of context), or unsure (real but a design call, or ` +
      `behavior someone may depend on). Default to refuted when the cited code does not support the claim. ` +
      `A conventions finding whose ruleQuote is not verbatim in rulePath is refuted. Read-only.\n` +
      JSON.stringify(judged, null, 1),
      { label: `refute:${s.name}`, phase: 'Refute', model: 'sonnet', effort: 'high', schema: VERDICTS })
    return { slice: s.name, findings: r.findings, verdicts: v?.verdicts ?? [] }
  })
return results.filter(Boolean)
```

## Phase 2 — Triage and cluster (you)

1. **Apply the verdicts.** `refuted` → dropped, reason kept for the report. `unsure` → the deferred
   list. `confirmed` → candidate. Spot-check the confirmed bugs yourself — two agents agreeing is
   still not you having read the line. Mechanical angles (duplication, complexity, inconsistency,
   organization) need only a spot-check; a **dead-code finding with `confidence: low` is deferred**,
   not planned.
2. **Altitude gate.** An altitude fix changes shared infrastructure, so its blast radius is the
   widest and it is the likeliest to be an opinion in a structural costume. Plan one only when
   (a) the special cases it deletes are named and (b) the verify commands cover the mechanism it
   touches. Otherwise defer.
3. **Discovery and transform method.** A finding that is a *pattern* (the same rename, the same
   import swap, the same call-shape rewrite across many files) is cheaper and safer found by a
   deterministic query (LSP `findReferences`, ast-grep/codemod, a grep that is then verified) and
   applied by an AST transform than by an agent editing each site: note the method in the task so
   the planner assigns a script, not N agent edits. Judgement findings stay with agents. Every
   task's context includes **sibling files and a worked example** (an already-correct instance of
   the same shape) so builders copy the established form rather than inventing one.
4. **Cluster into tasks.** Findings from different angles often point at one change — a
   duplication and an altitude finding on one module are one task. Prioritize by impact ÷ risk;
   prefer mechanical, verifiable changes.
5. **Docs tasks are one page each**, or one `CLAUDE.md` section. The index, the migration page and
   `CLAUDE.md` have one writer: all their findings are one task each. For a fact several pages
   state, name the page that owns it; the others keep a line and a link. A page whose trouble is
   its shape, not its facts, is a `docs` task marked *rewrite*, with the standard's skeleton as its
   target; its path and every anchor other pages link to stay.
6. **Disjoint `Files:` sets.** The ticket's plan runs steps side by side from them, so give its planner them pre-cut. Two changes on one file are one
   task. A bug fix and a refactor on one file are one task, labelled bugfix.

## Phase 3 — Write the findings brief

Not a plan — the ticket's Plan stage writes the plan. The brief is what its planner plans from, so it carries
everything the planner cannot re-derive without re-surveying:

- **Path:** `<main checkout>/.claude/plans/$(date +%F)-clean-findings.md` (`-clean-<area>-findings`
  if scoped). Confirm `.claude/` is gitignored.
- **Header:** the user's goal verbatim, `started: <epoch> <iso>` from Phase 0, the
  one-command gate and what counts as a pass, and this line for every task: *"a refactor task
  preserves externally-observable behavior exactly; a bugfix task changes the described wrong
  behavior to the described correct behavior and adds or updates a test pinning it"*.
- **Validation block, in every task:** validate **cheapest-first** (typecheck, then lint, then
  the affected tests, then the full gate) and **discard on fail** — a task whose change fails any
  step is reverted, never patched forward on a broken tree. Retry **once** with the validation
  error fed back verbatim into the builder's prompt before escalating the tier or deferring
  (Google's migration paper pattern).
- **Tests are read-only to refactor tasks.** A refactor task may not edit, delete, skip or
  re-bless any existing test or snapshot; if one needs to change, behavior changed and it is not a
  refactor. The gate carries a **no-decrease check on test count** (baseline from Phase 0) — a
  drop fails the task. Only a bugfix task adds or updates a test, and only the one pinning its fix.
- **One section per clustered task** from Phase 2: kind and angle on its first line —
  `refactor · duplication`, `bugfix · bug`, `docs · docs` — its `Files:` set, the finding's `cost` and `instead`
  verbatim, the snippet, and for a bugfix `correctBehavior`; for conventions the `rulePath` +
  `ruleQuote`; for efficiency *"output identical; do not change ordering callers can observe"*; for
  altitude *"delete the special cases you subsume — name every call site checked"*.
- **Every docs task** carries: *"read `~/.claude/workflow/writing-standard.md` first; read the source and verify
  every fact you keep or write; edit only your page; keep its path, its `Source:` line and the
  do-not-break list; the docs gate exits 0"*, and the do-not-break list from Phase 0.
- **`## Needs the user`**: every `unsure` verdict, every altitude finding that failed
  the gate, every low-confidence dead-code claim, with the reason. The ticket's Checks put each one to the user (build now / drop); none is left deferred.
- Print the brief path on one line and the refuted findings (one line each, with the reason). Do
  not ask whether to proceed.

## Phase 4 — Hand to `/ticket`

Read `~/.claude/skills/ticket/SKILL.md` (the Skill tool refuses it; it is user-only) and follow it
with this as its argument:

```
clean sweep: build every task in <absolute brief path> exactly as specified there — kinds, files, verbatim findings, the needs-the-user list. slug: clean
```

The brief already IS the exploration and diagnosis, so the ticket's explore step reads the brief,
not the codebase, and its Brainstorm stage is skipped — nothing here is ambiguous. Follow `/ticket`
to its End report; it is the deliverable: branch, commits ahead of main, rulings, what was left,
that nothing was pushed, and how it lands. **Do not merge, push, or offer to.**

## Rationalizations

| Thought | Reality |
|---|---|
| "Six small units, I'll just run them in a Workflow here" | Then they land unreviewed, on the main checkout, on the session model. That is the whole reason this phase hands off to `/ticket`. |
| "I'll write the plan myself and dispatch builders here" | `/ticket` owns the plan shape, ports, worktree and report. Hand it the brief. |
| "The refuter is overhead, I'll triage myself" | Triage is where the orchestrator's tokens go. The refuter reads code on sonnet; you read verdicts. |
| "grep shows one hit, the export is dead" | The one hit is the definition. `findReferences` or `confidence: low`. |
| "This convention is clearly intended even if not written" | Not written = not a conventions finding. Drop it or raise it with the user. |
