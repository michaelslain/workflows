#!/usr/bin/env bun
// tk — a project's Roadmap's only writer. The Roadmap is a kanban collection base in the vault
// (the project's `base`): one card per ticket, columns ready / waiting /
// question / back burner (together: the queued tickets), in progress, landed. The queued tickets are one
// ranking, `order` 1 = top = highest priority. Every read and write goes through
// the Bismuth CLI the project's config names (`cli`, default the installed `bismuth`). Which project: project.ts (the cwd's repo, TK_PROJECT or TK_REPO). Writes hold one lock, so the roadmap session, /bust sessions and TICKET never interleave.
//
//   tk init                                  create the Roadmap if it does not exist
//   tk list [--json] [--items]               every column, queued tickets in priority order (--json groups
//                                            them as `queued`, each with its column in `state`);
//                                            --items numbers each ticket's items under it, as tk show does
//   tk check                                 impossible states, one line each (exit 1 if any), then
//                                            `resort:` lines: queued order differs from the last sort,
//                                            last sort older than 24 h (non-fatal, never change the exit code;
//                                            tk list prints them too)
//                                            and `repeat:` lines: two open items that say nearly the same,
//                                            or one that says it replaces an item still open (non-fatal too)
//   tk show T<n> [--json]                    one ticket, its items numbered (the --keep-open/--dropped numbers)
//   tk next <N>                              one `/ticket T<n>` line each for the top N unclaimed tickets; a
//                                            ticket whose `after` ticket is still in progress is skipped
//                                            (`waits for T<m>: T<n>`) and the next one taken
//   tk goal T<n> --branch <b>                write the ticket's goal file from its live items (after the claim)
//                                            and print `<mode words> <goal file>`, mode words
//                                            empty, `deep` or `deep inf` from the ticket's mode
//   tk start T<n> --branch <b> --session "<name> [<session id>]"
//                                            claim: queued → in progress (refuses a taken ticket, naming its
//                                            session; the same session again just moves it to branch <b>:
//                                            matched on its [<ref>] when both sessions carry one, else on
//                                            the exact string). --takeover: a handed-off ticket (its file
//                                            carries `Resume:`) in progress under a session that is gone
//                                            moves to the new session and branch
//   tk resumable                             one line per paused ticket: `resume T<n>` when every ticket its
//                                            pause names (T<m> in --until) has landed, else `hold T<n>: …`;
//                                            the only way to decide a resume. A later tk pause replaces the
//                                            earlier condition
//   tk resumes                               one line per unlanded ticket handed off mid-build: `T<n> <status>
//                                            [held] <file>` (held: not in ready), from the `Resume: <file>` line of
//                                            .claude/tickets/T<n>.md; `(missing)` when that file is gone
//   tk lost                                  one block per in-progress ticket whose session is not running
//                                            and has no current handoff (no Resume line, or a file
//                                            older than the session's transcript): session, transcript, branch,
//                                            worktree, head, uncommitted count, run file and plans;
//                                            `no lost tickets` when there are none
//   tk land [T<n>] --branch <b> --sha <sha> [--keep-open 2,3] [--dropped 5,6 --reason "<words>"]
//                                            the in-progress ticket on branch <b> → landed, ticks its items
//                                            but the kept ones (printed "for TICKET add") and the dropped
//                                            ones (`- [-] <item> (dropped <date>: <words>)`, printed under
//                                            `dropped:`, never for TICKET add); --dropped needs --reason, a
//                                            number in both lists is refused. With a T<n> that was recorded on
//                                            another branch it lands anyway and prints `note: T<n> was
//                                            recorded on <old branch>`. No ticket on <b> → says so, exit 0.
//                                            Refused while the merge queue still holds <b> unlanded
//   tk release T<n>                          in progress → queued, top of the queue
//   tk ask T<n> --question "<question>"      → question: it needs the user's answer before it starts
//   tk block T<n> --on "<what>"              → waiting: it needs something outside first (a release, an
//                                            account). Waiting on a ticket being built is `after`, kept by tk
//   tk hold T<n> --reason "<why>"            → back burner: the user set it aside; a ticket in progress
//                                            gives up its claim and keeps its branch and ticket file
//   tk unhold T<n>                           → ready, from any of the three; tk next may hand it out again
//   tk model T<n> sonnet|opus|--off         the model its session runs on, in a project whose coordinated.json names a
//                                            `smallModel`; a re-sort keeps it
//   tk local T<n> --why "<why>"              it is built on this machine even when the project's tickets are built
//                                            in the cloud (private data, a program only here); --off undoes it
//   tk eta T<n> --minutes <N> --left "<what>" the ticket's estimate of when it is built, in minutes of work
//                                            from now; the dashboards add the time the computer sleeps
//   tk ask T<n> --question "<q>" [--link "<url> [<words>]"]...   a queued ticket's question, links shown under it
//   (every story --link is rendered headless first: an error panel, no text, placeholder words or a part
//    of a larger story is refused; --part "<why>" accepts a part)
//   tk story <url> [--part "<why>"]                the story check alone
//   tk waits T<n> --for "<what>" [--uses "<components>"] [--link "<url> [<words>]"]... [--question | --design]
//                                            [--looked "at <w>x<h> and <w>x<h>: lines …, alignment …, contrast <ratio>, hierarchy …"] (required with --link)
//                                            an in-progress ticket needs the user now (a look, an answer);
//                                            the dashboards list it under "waiting for you". Refused when the
//                                            branch changes UI and its session never read the project's
//                                            design files, names no shared components in --uses, or fails the
//                                            design check (project.ts `design`);
//                                            Every --link shows under the ticket on the dashboards, with its
//                                            words (a few, what opens) as the label; it is where the user
//                                            opens it, so --design needs one too.
//                                            A ticket claimed by a cloud thread is never refused: it is
//                                            listed at once with every link that opens, a dead one is left
//                                            out and named, and what is still to put right is printed
//                                            (cloud.ts waits checked it there)
//                                            --question skips the check, for a question with no link to try;
//                                            --design records that the user is being shown how a new feature
//                                            would look and work, before it is built.
//                                            A ready-to-try wait on a branch that changes UI also needs:
//                                            a live Storybook story in --link (or --no-story "<why>"); the
//                                            design shown first when it adds components (or --no-design
//                                            "<why>"). A branch with nothing to look at needs --judge
//                                            "<what only the user can judge>"; without one it lands on review
//   tk built T<n>               the build is done: ready to try, or to queue (the dashboards read it)
//   tk handoff T<n> --file <path>   the file the ticket's next session continues from (its `Resume:` line)
//   tk thread T<n> <thread id>                 the Claude project thread a ticket runs in (tree.ts and the page show it)
//   tk stage T<n> <stage> --doing "<one line>" [--plan <path>]
//                               a stage starts: what the ticket is doing now, kept on its ticket file
//                               (`Doing:`, and `Plan:` with --plan) and timed in its run file
//                               (`stage: <epoch> <stage>`), so a session that dies leaves where it was
//   tk lost [--hand [T<n>]]     --hand writes each lost ticket's resume file from what is on disk (stage,
//                               plan and its ticked steps, head, uncommitted files) and prints its
//                               /ticket prompt; a ticket waiting for the user or paused is only named,
//                               unless it is given by number
//   tk pause T<n> --until "<what has to happen first>"
//   tk unpause T<n>             end a pause only; a waits-for-user mark stays (tk working clears both)
//                                            a ticket in progress that stops on purpose, for another
//                                            ticket say: the dashboards show it as paused until tk
//                                            working, and the time counts for nothing; a question to
//                                            the user (tk waits) stays open beside it
//   tk working T<n> --minutes <N> --left "<what>"
//                                            they answered and there is work again: clears the wait and
//                                            writes the new estimate
//   tk drop T<n> [--reason <text>]           delete a queued or landed card (only on the user's word)
//   tk drop T<n> --items 3,4 --reason "<words>"
//                                            mark those items of a card in ANY column `[-]` (dropped <date>:
//                                            <words>); the card stays
//   tk apply <answer.json> [--new <items file>]
//                                            the sorter's answer: the whole queued column, in order. The
//                                            file has one new item per line (empty or omitted: a re-sort).
//                                            Answer: {"queued":[{"ticket":"T3"|null,"title","items":[..],
//                                            "about","why","mode":"default"|"deep"|"deep inf","after":"T<n>"?,
//                                            "local":"<why it needs this machine>"?, "model":"sonnet" | "opus"? (left out: the mark stays)}],
//                                            "conflicts":[{"ticket":"T<n>","ruling":"<memory>: <why>"}]?: those
//                                            tickets go to question (tk ask)"already":[{"item","ticket":"T<n>"}]}.
//                                            "same":[{"keep":"<item>","drop":"<item>"}]?: two items that say the
//                                            same; refused until each pair carries "merge":"<the one line that says
//                                            both>" (the kept item takes it, the other is marked dropped) or
//                                            "merge":false (not the same: never named again).
//                                            Refused whole (nothing written) when a new item is not in the
//                                            answer exactly once (queued items + already), any item appears
//                                            twice, an `already` ticket is not queued or in progress, or an
//                                            `after` ticket is not in progress. Writes
//                                            .claude/coord/roadmap-sorted.json (what tk check compares).
//
// Env: TK_PROJECT (a slug in ~/.claude/roadmap-projects), TK_REPO (a main checkout: its project, or with
// TK_PROJECT that project on this repo), TK_PROJECTS (another projects folder), TK_VAULT, TK_CLI (a CLI
// source entry to run with bun).
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { helpIfAsked } from './help.ts'
import { withFileLock } from './lock.ts'
import { changesMarkup, drawnBoxes, lookProblem, uiFiles, unread } from './uiChange.ts'
import { notesFor } from './idea.ts'
import { alike, pairKey, replaced, type Item } from './repeats.ts'
import { COLUMNS, isTicketId, project, QUEUED, ticketIdsIn, ticketNum, type Queued } from './project.ts'

helpIfAsked(import.meta.path)
const PROJECT = (() => {
    try {
        return project()
    } catch (e) {
        console.error(`tk: ${(e as Error).message}`)
        process.exit(1)
    }
})()
const REPO = PROJECT.repo
const PREFIX = PROJECT.prefix
/** The links of a queued ticket's question (`tk ask --link`); state.ts `askLinks` reads them. */
const askLinksPath = (ticket: string) => join(REPO, '.claude/bust/asks', `${ticket}.md`)
const VAULT = PROJECT.vault
// the Bismuth CLI command (the project's `cli`); TK_CLI names a source entry to run with bun instead
const CLI = process.env.TK_CLI ? ['bun', process.env.TK_CLI] : PROJECT.cli
// a CLI run from source runs from its own checkout, so bun finds that checkout's config
const CLI_CWD = (() => {
    const src = CLI.find(a => a.includes('/') && existsSync(a))
    if (!src) return REPO
    const r = Bun.spawnSync(['git', '-C', dirname(src), 'rev-parse', '--show-toplevel'], { stdout: 'pipe' })
    return r.exitCode === 0 ? r.stdout.toString().trim() : dirname(src)
})()
const BASE = PROJECT.base
const COORD = join(REPO, '.claude/coord')
const LOCK = join(COORD, 'roadmap.lock')
const NEXT_ID = join(COORD, 'roadmap-next-id')
const SORTED = join(COORD, 'roadmap-sorted.json')
// pairs of items a sort named as the same and this session ruled are not, one pairKey each
const DIFFER = join(COORD, 'roadmap-differ.json')
const TICKETS = join(REPO, '.claude/tickets')
const STAGES = ['start', 'checks', 'brainstorm', 'plan', 'build', 'review', 'repeat', 'finish']
// the three stages; on the card, `queued` is one of the QUEUED columns (read() splits the two)
const STATUSES = ['queued', 'in progress', 'landed'] as const

type Ticket = {
    ticket: string
    title: string
    status: string // a stage
    state?: Queued // a queued ticket's column
    order?: number
    items?: string
    why?: string
    branch?: string
    session?: string
    landed?: string
    after?: string
    mode?: string
    reason?: string
    about?: string
    local?: string
    model?: string
    [k: string]: unknown
}

// the size the sorter gave a ticket: default (a short plan), deep (a full plan, usually several builders), deep inf
// (deep with one whole-branch review). A card with none is built in default mode.
const MODES = ['default', 'deep', 'deep inf'] as const
const TICKET_MODELS = ['sonnet', 'opus'] as const
const modeOf = (t: Ticket): string => (MODES as readonly string[]).includes(t.mode ?? '') ? t.mode! : 'default'

// die throws instead of exiting, so withLock's finally always releases the lock; main() turns it
// into exit 1.
class Die extends Error {}
const die = (msg: string): never => {
    throw new Die(msg)
}

// Every write this run made, so a CLI failure partway through says how far it got.
const written: string[] = []

function cli(...args: string[]): string {
    const r = Bun.spawnSync([...CLI, ...args, '--vault', VAULT], {
        cwd: CLI_CWD,
        stdout: 'pipe',
        stderr: 'pipe',
        env: { ...process.env, BROWSER: 'none' },
    })
    if (r.exitCode !== 0) {
        const why = r.stderr.toString().trim() || r.stdout.toString().trim()
        const sofar = written.length ? `; already written before it: ${written.join(', ')}` : ''
        die(`bismuth ${args.slice(0, 2).join(' ')} failed: ${why}${sofar}`)
    }
    if (['set', 'add', 'delete'].includes(args[1]) && args[0] === 'row')
        written.push(`${args[1]} ${args[3] ?? args[2]}`)
    return r.stdout.toString()
}

function flagOf(name: string): string | undefined {
    const i = process.argv.indexOf(`--${name}`)
    return i > 0 ? process.argv[i + 1] : undefined
}

function read(): Ticket[] {
    if (!existsSync(join(VAULT, BASE))) die(`no Roadmap at ${join(VAULT, BASE)}; run tk init`)
    const out = JSON.parse(cli('base', 'read', BASE)) as {
        rows: { note: Ticket }[]
    }
    return out.rows.map(({ note }) =>
        (QUEUED as readonly string[]).includes(note.status) ? { ...note, status: 'queued', state: note.status as Queued } : note,
    )
}

/** The tickets another ticket's `after` waits for: those being built, and those set aside on the back burner,
 *  which are picked up again later and still come first. */
const ahead = (rows: Ticket[]) => new Set([...column(rows, 'in progress'), ...column(rows, 'queued').filter(t => t.state === 'back burner')].map(t => t.ticket))

/** Put every queued card in the column its facts say, after a write. A card dragged in the app keeps its
 *  column, except that `ready` and `waiting` follow `after`: waiting while that ticket is being built. */
function settle(): void {
    const rows = read()
    const running = ahead(rows)
    for (const t of column(rows, 'queued')) {
        const blocked = !!t.after && running.has(t.after)
        const patch: Record<string, unknown> = {}
        if (t.state === 'ready' && blocked) patch.status = 'waiting'
        if (t.state === 'waiting' && t.after && !blocked && !t.reason) patch.status = 'ready'
        if (t.state === 'ready' && t.reason) patch.reason = null
        if (Object.keys(patch).length) set(t.ticket, patch)
    }
}

/** What a queued ticket waits for, asks or was paused for, after its column's name. */
const stateText = (t: Ticket): string => {
    const why = t.reason ?? (t.state === 'waiting' && t.after ? `after ${t.after}` : '')
    return `${t.state}${why ? `: ${why}` : ''}`
}

function find(rows: Ticket[], id: string): Ticket {
    const t = rows.find(r => r.ticket === id)
    return t ?? die(`no ticket ${id}`)
}

function set(id: string, patch: Record<string, unknown>): void {
    cli('row', 'set', BASE, '--match', `ticket=${id}`, '--json', JSON.stringify(patch))
}

function ticketId(raw: string | undefined): string {
    if (!raw) die('ticket id required, e.g. T12')
    // a bare number takes this project's prefix; an id written whole is kept, so a ticket numbered
    // before the prefix changed is still reachable
    const m = raw!.match(/^([A-Za-z]{1,3})?(\d+)$/)
    return m ? `${(m[1] ?? PREFIX).toUpperCase()}${m[2]}` : die(`not a ticket id: ${raw}`)
}

const num = ticketNum
const byOrder = (a: Ticket, b: Ticket) => (a.order ?? 1e9) - (b.order ?? 1e9) || num(a.ticket) - num(b.ticket)
const column = (rows: Ticket[], s: string) => rows.filter(r => r.status === s).sort(byOrder)

/** One writer at a time (lock.ts); every write ends by settling the columns. */
const withLock = <T>(fn: () => T): T =>
    withFileLock(LOCK, die, () => {
        const out = fn()
        settle()
        return out
    })

/** Renumber a column 1..n in the given order, writing only rows whose order changed. */
function renumber(list: Ticket[]): void {
    list.forEach((t, i) => {
        if (t.order !== i + 1) set(t.ticket, { order: i + 1 })
    })
}

function nextIds(rows: Ticket[], count: number): string[] {
    const fromRows = Math.max(0, ...rows.map(r => num(r.ticket) || 0)) + 1
    let saved = 0
    try {
        saved = Number(readFileSync(NEXT_ID, 'utf8')) || 0
    } catch {}
    const first = Math.max(fromRows, saved)
    writeFileSync(NEXT_ID, String(first + count))
    return Array.from({ length: count }, (_, i) => `${PREFIX}${first + i}`)
}

// An item line is `- [ ]` open, `- [x]` done or `- [-]` dropped (the last carries a
// `(dropped <date>: <words>)` suffix).
const ITEM_RE = /^\s*- \[([ xX/-])\] (.*)$/
const bare = (i: string) => i.replace(/^\s*- \[[ xX/-]\] /, '').trim()
const checklist = (items: string[]) => items.map(i => `- [ ] ${bare(i)}`).join('\n')
const itemTexts = (md = '') =>
    md
        .split('\n')
        .map(l => l.match(ITEM_RE)?.[2]?.trim())
        .filter((x): x is string => !!x)
/** Only the items still to do: not done, not dropped. */
const openTexts = (md = '') =>
    md
        .split('\n')
        .map(l => l.match(ITEM_RE))
        .filter((m): m is RegExpMatchArray => !!m && !'xX-'.includes(m[1]))
        .map(m => m[2].trim())
/** `1. [ ] text`, numbered the way tk show numbers them (every item counts, whatever its mark). */
const numbered = (md = '') =>
    md
        .split('\n')
        .map(l => l.match(ITEM_RE))
        .filter((m): m is RegExpMatchArray => !!m)
        .map((m, i) => `${i + 1}. [${m[1]}] ${m[2]}`)

const today = () => {
    const d = new Date()
    const p = (n: number) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
/** A reason is one line; a value that is really the next flag counts as missing. */
const cleanReason = (r?: string) => {
    const t = (r ?? '').replace(/\s*\n\s*/g, ' ').trim()
    return /^--[a-z]/.test(t) ? '' : t
}
const numList = (raw?: string) => (raw ?? '').split(',').filter(Boolean)

function itemNumbers(id: string, flag: string, raw: string[], count: number): Set<number> {
    const bad = raw.filter(k => !/^\d+$/.test(k) || Number(k) < 1 || Number(k) > count)
    if (bad.length) die(`${flag} ${bad.join(',')}: ${id} has items 1-${count} (tk show ${id} numbers them)`)
    return new Set(raw.map(Number))
}

/** Rewrite a card's checklist. Items named in dropRaw become `- [-] <text> (dropped <date>: <reason>)`,
 *  items in keepRaw stay as they are, and with tick every other open item becomes `[x]` (an item that
 *  is already done or dropped is left alone). Returns the new markdown and the kept and dropped texts. */
function markItems(
    id: string,
    md: string,
    o: { keepRaw: string[]; dropRaw: string[]; reason: string; tick: boolean; dropFlag?: string },
): { items: string; kept: string[]; dropped: string[] } {
    const count = md.split('\n').filter(l => ITEM_RE.test(l)).length
    const keep = itemNumbers(id, '--keep-open', o.keepRaw, count)
    const drop = itemNumbers(id, o.dropFlag ?? '--dropped', o.dropRaw, count)
    const kept: string[] = []
    const dropped: string[] = []
    let i = 0
    const items = md
        .split('\n')
        .map(l => {
            const m = l.match(ITEM_RE)
            if (!m) return l
            i++
            if (drop.has(i)) {
                if (m[1] === '-') die(`${id} item ${i} is already dropped`)
                const text = `${m[2].trim()} (dropped ${today()}: ${o.reason})`
                dropped.push(text)
                return `${l.match(/^\s*/)![0]}- [-] ${text}`
            }
            if (keep.has(i)) {
                if (m[1] === '-') die(`${id} item ${i} is dropped; it cannot be kept open`)
                kept.push(m[2].trim())
                return l
            }
            return o.tick && (m[1] === ' ' || m[1] === '/') ? l.replace(/^(\s*- )\[.\]/, '$1[x]') : l
        })
        .join('\n')
    return { items, kept, dropped }
}

// the same test as isCloud in state.ts, which reads the project at import and cannot be loaded here
const isCloudClaim = (s?: string) => /^cloud \[cmsg_\w+\]$/.test(s ?? '')
const refOf = (s?: string) => s?.match(/\[([^\]]+)\]\s*$/)?.[1]
/** The same session: its `[<ref>]` when both carry one (a renamed session keeps its ref), else the exact string. */
// a ticket handed off mid-build names its handoff file in its ticket file: `Resume: <file>` (older
// ones: `Resume: /attach <file>`)
const resumeOf = (id: string): string | undefined => {
    const file = join(TICKETS, `${id}.md`)
    if (!existsSync(file)) return undefined
    return readFileSync(file, 'utf8').match(/^Resume: (?:\/attach )?(\S+)/m)?.[1]
}

/** Session ids `claude agents --json` lists as running. Fails when it cannot be read, so no live session is ever taken for a dead one. */
function liveSessions(): string[] {
    const home = process.env.HOME ?? ''
    for (const bin of [join(home, '.local/bin/claude'), 'claude']) {
        try {
            const r = Bun.spawnSync([bin, 'agents', '--json'], { stdout: 'pipe', stderr: 'pipe' })
            if (r.exitCode === 0)
                return (JSON.parse(r.stdout.toString()) as { sessionId?: string }[]).flatMap(a => a.sessionId ?? [])
        } catch {}
    }
    return die('`claude agents --json` failed: cannot see the live sessions')
}

/** A claim's `<name> [<session uuid>]`, as `claude agents --json` knows it: a ticket thread can send its
 *  variable unexpanded, a placeholder or a desktop or remote id, so a ref that is not a live session's uuid
 *  is looked up by the name, and failing that the claim is refused with the live sessions to pick from. */
function claimant(session: string): string {
    // a ticket built in a cloud thread (cloud.ts claim): no session on this machine to look up
    if (isCloudClaim(session)) return session
    const m = session.match(/^(.*?)\s*\[([^\]]*)\]\s*$/)
    const name = (m ? m[1] : session).trim()
    const ref = m?.[2].trim() ?? ''
    const home = process.env.HOME ?? ''
    let agents: { sessionId?: string; name?: string; cwd?: string }[] = []
    for (const bin of [join(home, '.local/bin/claude'), 'claude']) {
        try {
            const r = Bun.spawnSync([bin, 'agents', '--json'], { stdout: 'pipe', stderr: 'pipe' })
            if (r.exitCode === 0) { agents = JSON.parse(r.stdout.toString()); break }
        } catch {}
    }
    if (!agents.length) return session // cannot check: keep what was sent
    if (agents.some(a => a.sessionId === ref)) return session
    const named = agents.filter(a => a.name === name && a.sessionId)
    if (named.length === 1) {
        console.log(`session: "${ref}" is not a live session's id; recorded ${name} [${named[0].sessionId}] from its name`)
        return `${name} [${named[0].sessionId}]`
    }
    const here = agents.filter(a => a.cwd?.startsWith(REPO) && a.sessionId).map(a => `  ${a.name} [${a.sessionId}]`)
    return die(`--session "${session}": "${ref}" is not a live session's id and the name matches ${named.length || 'no'} session${named.length === 1 ? '' : 's'}. ` +
        `Pass the uuid \`claude agents --json\` lists (not a local_ or cse_ id). Sessions in this repo:\n${here.join('\n')}`)
}

/** branch → worktree path, from `git worktree list --porcelain` in the main checkout. */
function worktreeByBranch(): Map<string, string> {
    const out = Bun.spawnSync(['git', '-C', REPO, 'worktree', 'list', '--porcelain'], { stdout: 'pipe' }).stdout.toString()
    const map = new Map<string, string>()
    let path = ''
    for (const line of out.split('\n')) {
        if (line.startsWith('worktree ')) path = line.slice(9)
        else if (line.startsWith('branch refs/heads/')) map.set(line.slice(18), path)
    }
    return map
}

/** A session's transcript: `<id>.jsonl` in whichever ~/.claude/projects dir its cwd mapped to. */
function findTranscript(projects: string, id: string): string | undefined {
    if (!existsSync(projects)) return undefined
    for (const d of readdirSync(projects)) {
        const f = join(projects, d, `${id}.jsonl`)
        if (existsSync(f)) return f
    }
    return undefined
}

/** Why a ready-to-try post should not go out, or null: there is something only the user can judge, and a
 *  live story shows it. Null when the project has no design skill or the branch has no worktree. */
/** Whether the branch changes anything the user sees (a stylesheet or a new UI file), or null when it
 *  cannot tell (no design skill, no worktree). */
function visibleChange(t: Ticket): boolean | null {
    const design = PROJECT.design
    const wt = t.branch ? worktreeByBranch().get(t.branch) : undefined
    if (!design || !wt) return null
    const git = (...a: string[]) => Bun.spawnSync(['git', '-C', wt, ...a], { stdout: 'pipe', stderr: 'pipe' }).stdout.toString().trim()
    const globs = design.ui.map(g => new Bun.Glob(g))
    const base = git('merge-base', 'main', 'HEAD')
    // the working tree against the base, new files not yet added included: a ready-to-try post comes before the commit
    const untracked = git('ls-files', '--others', '--exclude-standard').split('\n').filter(Boolean)
    const diff = [...git('diff', '--name-status', base).split('\n').map(l => l.split('\t')), ...untracked.map(f => ['A', f])]
    // a stylesheet whose every changed declaration only changes how the browser renders (layers,
    // containment), not what it draws, shows the user nothing new
    const renderOnly = (file: string) => {
        const decls = git('diff', base, '--', file)
            .split('\n')
            .filter(l => /^[+-]\s/.test(l) || /^[+-][^+-]/.test(l))
            .flatMap(l => [...l.slice(1).matchAll(/([a-z-]+)\s*:/g)].map(m => m[1]))
        return decls.length > 0 && decls.every(p => /^(isolation|will-change|contain|content-visibility|backface-visibility)$/.test(p))
    }
    return diff.some(([s, ...f]) => {
        const file = f.at(-1) ?? ''
        return globs.some(g => g.match(file)) && !/\.(stories|test)\.tsx$/.test(file) && ((file.endsWith('.css') && !renderOnly(file)) || s === 'A')
    })
}

async function tryProblem(t: Ticket): Promise<string | null> {
    const look = visibleChange(t)
    if (look === null) return null
    if (!look && !cleanReason(flagOf('judge')))
        return `this branch changes nothing the user can judge by looking. Whether it works is yours to check: review it, prove it in the app yourself, and finish it without them. If they reported this fault themselves, or only they can judge it, add --judge "<what they judge>"`
    if (!look) return null // judged in the app, by what it does: a story shows nothing different
    if (!tryLinks().some(l => l.url.includes('path=/story/'))) return cleanReason(flagOf('no-story')) ? null : `the user tries stories, not whole apps. Add --link <story url> for each story you will post, or --no-story "<why no story can hold it>"`
    return null
}

/** Every `--link "<url> [<words>]"` given, as the run file keeps it. */
const tryLinks = () =>
    process.argv.flatMap((a, i) => {
        if (a !== '--link') return []
        const [url, ...words] = (process.argv[i + 1] ?? '').trim().split(/\s+/)
        return [{ url, words: words.join(' ') }]
    })

/** Why a link the dashboards would show does not open, or null. `isPartOk`: the story of a part passes too. */
async function linkProblem(links = tryLinks(), isPartOk = false): Promise<string | null> {
    for (const { url: link } of links) {
        if (!/^https?:\/\//.test(link) || !URL.canParse(link)) return `--link "${link}" is not a web address`
        if (!link.includes('path=/story/')) continue
        const url = new URL(link)
        const id = (url.searchParams.get('path') ?? '').replace('/story/', '')
        const index = await fetch(`${url.origin}/index.json`, { signal: AbortSignal.timeout(20_000) })
            .then(r => r.json() as Promise<{ entries: Record<string, unknown> }>)
            .catch(() => null)
        if (!index) return `${url.origin} does not answer`
        if (!index.entries[id]) return `${url.origin} has no story ${id}`
        const shown = storyShows(url.origin, id, index.entries, isPartOk)
        if (shown) return shown
    }
    return null
}
/** The links that open, of `links`: a dead one is never listed, and is named. A story of a part does open, and
 *  without it the user is asked to look at something the dashboard does not show. */
async function opening(links: ReturnType<typeof tryLinks>): Promise<ReturnType<typeof tryLinks>> {
    const kept = []
    for (const l of links) {
        const why = await linkProblem([l], true)
        if (why) console.log(`left off the dashboard: ${l.url} (${why})`)
        else kept.push(l)
    }
    return kept
}

const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const PLACEHOLDER = /\b(lorem ipsum|placeholder text|sample text|your text here)\b/i

/** Why a story, rendered headless as the user will open it, is not fit to hand over, or null: an error
 *  panel, an empty root, or placeholder words. A story whose component has a larger story around it is
 *  named, since the user judges the whole surface, not a part, unless `isPartOk`. No Chrome on this machine: null. */
function storyShows(origin: string, id: string, entries: Record<string, unknown>, isPartOk = false): string | null {
    if (!existsSync(CHROME)) return null
    const profile = join(REPO, '.claude', `story-check-${process.pid}`)
    const run = Bun.spawnSync(
        [CHROME, '--headless=new', '--no-first-run', '--disable-gpu', `--user-data-dir=${profile}`, '--virtual-time-budget=10000', '--dump-dom', `${origin}/iframe.html?id=${id}&viewMode=story`],
        { stdout: 'pipe', stderr: 'pipe', timeout: 60_000 },
    )
    rmSync(profile, { recursive: true, force: true })
    const dom = run.stdout.toString()
    if (!dom) return null
    const body = dom.match(/<body[^>]*class="([^"]*)"/)?.[1] ?? ''
    if (/sb-show-errordisplay|sb-show-nopreview/.test(body)) return `story ${id} shows Storybook's error panel; open it and fix the story`
    const at = dom.indexOf('id="storybook-root"')
    const text = (at < 0 ? '' : dom.slice(at))
        .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/g, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&[a-z]+;|&#\d+;/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    const words = text.replace(/^id="storybook-root"\s*/, '')
    if (!words && !/<(canvas|svg|img)\b/.test(dom.slice(Math.max(at, 0)))) return `story ${id} renders nothing; hand over a story that shows the real surface`
    const filler = words.match(PLACEHOLDER)?.[0]
    if (filler) return `story ${id} shows placeholder words ("${filler}"); give it the real content before handing it over`
    // a story of a part: other stories draw a component that imports this one
    type Entry = { componentPath?: string }
    const mine = (entries[id] as Entry).componentPath
    const name = mine?.split('/').pop()?.replace(/\.[jt]sx?$/, '')
    const root = mine && [REPO, ...readdirSync(REPO).map(d => join(REPO, d))].find(d => existsSync(join(d, mine)))
    if (name && root) {
        const imports = new Map<string, boolean>()
        const usesMine = (path: string) => {
            if (!imports.has(path)) {
                const file = join(root, path)
                imports.set(path, existsSync(file) && statSync(file).isFile() && new RegExp(`from ['"][^'"]*/${name}['"]`).test(readFileSync(file, 'utf8')))
            }
            return imports.get(path)!
        }
        const wider = Object.entries(entries)
            .filter(([k, e]) => k !== id && (e as Entry).componentPath && (e as Entry).componentPath !== mine && usesMine((e as Entry).componentPath!))
            .map(([k]) => k)
        if (wider.length && !isPartOk && !cleanReason(flagOf('part')))
            return `story ${id} draws ${name}, which ${wider.length === 1 ? 'a larger story draws' : 'larger stories draw'} inside it (${wider.slice(0, 3).join(', ')}${wider.length > 3 ? ', …' : ''}). Link the story of the whole surface the user meets, or add --part "<why this part alone is what they judge>"`
    }
    return null
}

/** Why a ticket's UI is not ready to be shown, or null: its session must have read the design files, and
 *  the design check must pass. Null too when the project has no design skill or the branch no UI change. */
function designProblem(t: Ticket, isQuestion: boolean): string | null {
    const design = PROJECT.design
    const wt = t.branch ? worktreeByBranch().get(t.branch) : undefined
    if (!design || !wt) return null
    const git = (...a: string[]) => Bun.spawnSync(['git', '-C', wt, ...a], { stdout: 'pipe', stderr: 'pipe' }).stdout.toString().trim()
    const globs = design.ui.map(g => new Bun.Glob(g))
    const base = git('merge-base', 'main', 'HEAD')
    const ui = uiFiles(git, base, design.ui)
    if (!ui.length) return null
    // behaviour only: no new UI file, no stylesheet that changes what is drawn, and no markup changed in a
    // component; nothing for the design system to judge
    if (visibleChange(t) === false && !ui.some(f => f.endsWith('.tsx') && changesMarkup(git, base, f))) return null
    const ref = refOf(t.session)
    const transcript = ref ? findTranscript(join(process.env.HOME ?? '', '.claude/projects'), ref) : undefined
    if (transcript) {
        const missed = unread(design.read, readFileSync(transcript, 'utf8'))
        if (missed.length && !(isQuestion && !process.argv.includes('--design')))
            return `this branch changes UI (${ui[0]}${ui.length > 1 ? ` and ${ui.length - 1} more` : ''}) and its session has not read ${missed.join(' or ')}. Read it whole, bring the UI in line with it, then run this again`
    }
    // a box, rule or fill drawn in a stylesheet instead of composed from the design system's components
    const drawn = drawnBoxes(git, base, ui)
    if (drawn.length && !cleanReason(flagOf('drawn')))
        return `it draws its own ${drawn.length === 1 ? 'box or fill' : `boxes or fills (${drawn.length})`} instead of using the design system's components:\n  ${drawn.slice(0, 8).join('\n  ')}\n` +
            'Compose the component that draws it (design/catalogue.md lists them, or node ~/.claude/skills/design-system/scripts/catalogue.mjs --root .). ' +
            'None draws it: add the missing one to the components folder with a story, then use it. Only then, or for a rule that is not a box (a focus ring the component lacks), add --drawn "<the rule and why no component draws it>"'
    if (isQuestion) return null
    // a new feature the user first meets finished is rebuilt when the idea was not theirs
    const added = [...git('diff', '--name-only', '--diff-filter=A', base).split('\n'), ...git('ls-files', '--others', '--exclude-standard').split('\n')]
    const parts = added.filter(f => f.endsWith('.tsx') && !/\.(stories|test)\.tsx$/.test(f) && globs.some(g => g.match(f)))
    const runFile = join(REPO, '.claude/bust', `${t.branch}.md`)
    const shown = existsSync(runFile) && /^design-shown: /m.test(readFileSync(runFile, 'utf8'))
    if (parts.length && !shown && !cleanReason(flagOf('no-design')))
        return `it adds ${parts.join(', ')} and the user was never shown how it would look and work. Post working mockup stories first (tk waits --design), or add --no-design "<their words that already settled it, or why there was no choice to make>"`
    // a rule read at the start is forgotten by the end, so the session checks its parts against it here
    if (!cleanReason(flagOf('uses')))
        return `this branch changes UI (${ui.length} files). Compare every popover, menu, button, field and label it adds or changes with the app's own components, replace any lookalike, then add --uses "<the app's components it is built from>", or --uses "no new parts" when it adds none`
    if (!design.check) return null
    const r = Bun.spawnSync(['/bin/zsh', '-lc', design.check], { cwd: wt, stdout: 'pipe', stderr: 'pipe' })
    return r.exitCode === 0 ? null : `the design check fails in ${wt} (${design.check}):\n${(r.stdout.toString() + r.stderr.toString()).trim().slice(-2000)}`
}

const sameSession = (a?: string, b?: string) => {
    const ra = refOf(a)
    const rb = refOf(b)
    return ra && rb ? ra === rb : a === b
}

/** Non-fatal `resort:` lines for tk check and tk list: the queued order against what the last
 *  `tk apply` wrote. Compared as a relative order, so a ticket that left the queue (start, drop) is
 *  not a difference but a release (back on top) or a drag in the app is. */
const ruledApart = (): string[] => {
    try {
        return JSON.parse(readFileSync(DIFFER, 'utf8')) as string[]
    } catch {
        return []
    }
}

/** Open items that say the same thing twice, or that say they replace one still open: a sort settles each pair. */
function repeatLines(rows: Ticket[]): string[] {
    const open: Item[] = rows
        .filter(t => t.status !== 'landed')
        .flatMap(t => numbered(t.items).flatMap((l, i) => (openTexts(`- ${l.replace(/^\d+\. /, '')}`)[0] ? [{ ticket: t.ticket, n: i + 1, text: l.replace(/^\d+\. \[.\] /, '') }] : [])))
    const apart = new Set(ruledApart())
    const short = (t: string) => (t.length > 90 ? `${t.slice(0, 90)}…` : t)
    const at = (i: Item) => `${i.ticket} item ${i.n}`
    const old = replaced(open).filter(r => !apart.has(pairKey(r.by.text, r.old.text)))
    const named = new Set(old.map(r => pairKey(r.by.text, r.old.text)))
    return [
        ...old.map(r => `repeat: ${at(r.by)} says it replaces ${at(r.old)}, which is still open: ${short(r.old.text)}`),
        ...alike(open, rows.flatMap(t => itemTexts(t.items)))
            .filter(p => !apart.has(pairKey(p.a.text, p.b.text)) && !named.has(pairKey(p.a.text, p.b.text)))
            .map(p => `repeat: ${at(p.a)} and ${at(p.b)} say nearly the same: ${short(p.a.text)} | ${short(p.b.text)}`),
    ]
}

function resortLines(rows: Ticket[]): string[] {
    const queued = column(rows, 'queued').map(t => t.ticket)
    if (!queued.length) return []
    let last: { at?: string; order?: unknown } | null = null
    try {
        last = JSON.parse(readFileSync(SORTED, 'utf8'))
    } catch {}
    const order = Array.isArray(last?.order) ? (last!.order as string[]) : null
    if (!order) return ['resort: queued order differs from the last sort']
    const out: string[] = []
    const expected = order.filter(id => queued.includes(id))
    if (expected.length !== queued.length || expected.some((id, i) => id !== queued[i]))
        out.push('resort: queued order differs from the last sort')
    if (!(Date.now() - Date.parse(last?.at ?? '') < 24 * 3_600_000)) out.push('resort: last sort older than 24 h')
    return out
}

function problems(rows: Ticket[]): string[] {
    const out: string[] = []
    const seen = new Map<string, number>()
    for (const r of rows) seen.set(r.ticket, (seen.get(r.ticket) ?? 0) + 1)
    for (const [id, n] of seen) if (n > 1) out.push(`${id}: ${n} cards share this ticket id`)
    for (const r of rows) {
        if (!(STATUSES as readonly string[]).includes(r.status)) out.push(`${r.ticket}: unknown status "${r.status}"`)
        if (r.status === 'in progress' && !r.session) out.push(`${r.ticket}: in progress with no session`)
        if (r.status === 'landed' && !r.landed) out.push(`${r.ticket}: landed with no sha`)
        if (r.status === 'queued' && r.session) out.push(`${r.ticket}: queued but still names session ${r.session}`)
    }
    const onBranch = new Map<string, string[]>()
    for (const r of column(rows, 'in progress'))
        if (r.branch) onBranch.set(r.branch, [...(onBranch.get(r.branch) ?? []), r.ticket])
    for (const [b, ids] of onBranch) if (ids.length > 1) out.push(`${ids.join(', ')}: in progress on one branch ${b}`)
    return out
}

const cmd = process.argv[2]

async function main(): Promise<void> {
    if (cmd === 'init') {
        if (existsSync(join(VAULT, BASE))) {
            console.log(`exists: ${join(VAULT, BASE)}`)
            process.exit(0)
        }
        withLock(() => {
            cli('base', 'create', BASE, '--view', 'kanban', '--group-by', 'status')
            cli('prop', 'delete', BASE, 'source')
            cli('prop', 'set', BASE, 'columns', JSON.stringify(COLUMNS))
            cli(
                'prop',
                'set',
                BASE,
                'order',
                JSON.stringify(['title', 'about', 'ticket', 'mode', 'reason', 'why', 'items', 'branch', 'session', 'after', 'landed']),
            )
            cli(
                'prop',
                'set',
                BASE,
                'properties',
                JSON.stringify([
                    { name: 'status', type: 'select', options: COLUMNS },
                    { name: 'ticket', type: 'text' },
                    { name: 'about', type: 'text' },
                    { name: 'mode', type: 'select', options: MODES },
                    { name: 'reason', type: 'text' },
                    { name: 'why', type: 'markdown' },
                    { name: 'items', type: 'markdown' },
                    { name: 'branch', type: 'text' },
                    { name: 'session', type: 'text' },
                    { name: 'after', type: 'text' },
                    { name: 'landed', type: 'text' },
                    { name: 'order', type: 'number', hidden: true },
                ]),
            )
        })
        console.log(`created: ${join(VAULT, BASE)}`)
    } else if (cmd === 'list') {
        const rows = read()
        if (process.argv.includes('--json')) {
            console.log(
                JSON.stringify(
                    STATUSES.map(s => ({ status: s, tickets: column(rows, s) })),
                    null,
                    2,
                ),
            )
        } else {
            const queued = column(rows, 'queued')
            for (const s of COLUMNS) {
                const isQueued = (QUEUED as readonly string[]).includes(s)
                const col = isQueued ? queued.filter(t => t.state === s) : column(rows, s)
                console.log(`${s} (${col.length})`)
                for (const t of col) {
                    const extra =
                        s === 'in progress'
                            ? ` // ${t.branch ?? '?'} // ${t.session ?? '?'}`
                            : s === 'landed'
                              ? ` // ${t.landed ?? '?'}`
                              : ` // ${modeOf(t)}${t.after ? ` // after ${t.after}` : ''}${t.reason ? ` // ${t.reason}` : ''}${t.local ? ` // on this machine: ${t.local}` : ''}${t.model ? ` // model: ${t.model}` : ''}`
                    console.log(
                        `  ${isQueued ? `${t.order}. ` : ''}${t.ticket} ${t.title} (${itemTexts(t.items).length} items)${extra}`,
                    )
                    if (process.argv.includes('--items')) for (const l of numbered(t.items)) console.log(`      ${l}`)
                }
            }
        }
        // in --json mode the check lines go to stderr, so stdout stays one JSON document
        const note = process.argv.includes('--json') ? console.error : console.log
        for (const p of problems(rows)) note(`check: ${p}`)
        for (const l of resortLines(rows)) note(l)
    } else if (cmd === 'check') {
        const rows = read()
        const p = problems(rows)
        const note = process.argv.includes('--json') ? console.error : console.log
        for (const l of p) note(`check: ${l}`)
        for (const l of [...resortLines(rows), ...repeatLines(rows)]) note(l) // non-fatal: the exit code stays on impossible states
        process.exit(p.length ? 1 : 0)
    } else if (cmd === 'show') {
        const t = find(read(), ticketId(process.argv[3]))
        if (process.argv.includes('--json')) return void console.log(JSON.stringify(t, null, 2))
        console.log(`${t.ticket} ${t.title} // ${t.state ? `queued, ${stateText(t)}` : t.status} // ${modeOf(t)}`)
        if (t.about) console.log(`about: ${t.about}`)
        for (const k of ['branch', 'session', 'after', 'landed', 'local', 'model', 'why'] as const) if (t[k]) console.log(`${k}: ${t[k]}`)
        console.log('items (the numbers --keep-open, --dropped and drop --items take):')
        for (const l of numbered(t.items)) console.log(`  ${l}`)
    } else if (cmd === 'next') {
        const n = Number(process.argv[3] ?? '1')
        if (!Number.isInteger(n) || n < 1) die('next <N>: N must be a whole number of tickets')
        const rows = read()
        const running = ahead(rows)
        const picks: Ticket[] = []
        let waited = 0
        for (const t of column(rows, 'queued').filter(t => !t.session)) {
            if (picks.length >= n) break
            // `after` is checked here too: a card dragged to ready in the app is not settled yet
            if (t.state !== 'ready' || (t.after && running.has(t.after))) {
                console.log(`${t.state === 'ready' ? `waiting: after ${t.after}` : stateText(t)} (${t.ticket})`)
                waited++
                continue
            }
            picks.push(t)
        }
        if (!picks.length) die(waited ? 'no queued ticket can start now' : 'no queued tickets')
        for (const t of picks) console.log(`/ticket ${t.ticket}`)
    } else if (cmd === 'story') {
        // the check tk waits and tk ask run on each story --link, alone, before handing a link over
        process.argv.splice(3, 0, '--link')
        const bad = await linkProblem()
        if (bad) die(bad)
        console.log('ok')
    } else if (cmd === 'model') {
        const id = ticketId(process.argv[3])
        const model = process.argv.includes('--off') ? null : process.argv[4]
        if (model !== null && !(TICKET_MODELS as readonly string[]).includes(model ?? '')) die(`model needs one of ${TICKET_MODELS.join(', ')}, or --off`)
        withLock(() => {
            const t = find(read(), id)
            if (t.status !== 'queued') die(`${id} is ${t.status}: its model is settled when it starts`)
            set(id, { model: model ?? null })
        })
        console.log(model ? `${id} is built on ${model}` : `${id} is built on the project's usual model`)
    } else if (cmd === 'local') {
        const id = ticketId(process.argv[3])
        const off = process.argv.includes('--off')
        const why = cleanReason(flagOf('why'))
        if (!off && !why) die('local needs --why "<why it has to be built on this machine>", or --off')
        withLock(() => {
            const t = find(read(), id)
            if (t.status !== 'queued') die(`${id} is ${t.status}: where it is built is settled when it starts`)
            set(id, { local: off ? null : why })
        })
        console.log(off ? `${id} is built where the project's tickets are` : `${id} is built on this machine: ${why}`)
    } else if (cmd === 'hold' || cmd === 'ask' || cmd === 'block' || cmd === 'unhold') {
        const id = ticketId(process.argv[3])
        const [state, flag, what] = {
            hold: ['back burner', 'reason', 'why the user paused it'],
            ask: ['question', 'question', 'the question'],
            block: ['waiting', 'on', 'what it needs first'],
            unhold: ['ready', '', ''],
        }[cmd]
        const reason = flag ? cleanReason(flagOf(flag)) : ''
        if (flag && !reason) die(`${cmd} needs --${flag} "<${what}>"`)
        withLock(() => {
            const rows = read()
            const t = find(rows, id)
            if (cmd === 'hold' && t.status === 'in progress') {
                // a started ticket set aside: its claim ends as tk release ends one, its branch, worktree and
                // ticket file stay for the resume, and the tickets waiting for it keep waiting
                mkdirSync(COORD, { recursive: true })
                appendFileSync(join(COORD, 'released.jsonl'), JSON.stringify({ ticket: id, session: t.session ?? null, started: t.started ?? null, released: new Date().toISOString() }) + '\n')
                set(id, { status: state, reason, branch: null, session: null, order: 0 })
                renumber([{ ...t, order: 0 }, ...column(rows, 'queued')])
                renumber(column(rows, 'in progress').filter(r => r.ticket !== id))
                return
            }
            if (t.status !== 'queued') die(`${id} is ${t.status}; only a queued ticket changes column`)
            set(id, { status: state, reason: reason || null })
        })
        // a question's links show under it on the dashboards; a new ask replaces them, leaving the column drops them
        const links = tryLinks()
        if (cmd === 'ask' && links.length) {
            const bad = await linkProblem()
            if (bad) die(`${id}: ${bad}`)
            mkdirSync(join(REPO, '.claude/bust/asks'), { recursive: true })
            writeFileSync(askLinksPath(id), links.map(l => `try-link: ${l.url} ${l.words}`.trim()).join('\n') + '\n')
        } else if (existsSync(askLinksPath(id))) rmSync(askLinksPath(id))
        console.log(`${id} → ${stateText(find(read(), id))}`)
    } else if (cmd === 'waits' || cmd === 'working' || cmd === 'eta' || cmd === 'pause') {
        const id = ticketId(process.argv[3])
        const t = find(read(), id)
        if (t.status !== 'in progress' || !t.branch) die(`${id} is ${t.status}; only a ticket in progress on a branch waits (a queued one: tk ask)`)
        const what = cleanReason(flagOf(cmd === 'waits' ? 'for' : cmd === 'pause' ? 'until' : 'left'))
        let links = tryLinks()
        if (cmd === 'waits' && what) {
            const asks = process.argv.includes('--question') || process.argv.includes('--design')
            const noLink = process.argv.includes('--design') && !tryLinks().length
            // every problem at once: one refusal per call cost a round trip each
            const bad = [
                designProblem(t, asks),
                asks ? null : await tryProblem(t),
                noLink ? 'the user opens a design from the dashboard. Add --link "<story url> <a few words>" for each story' : await linkProblem(),
            ].filter((b): b is string => !!b)
            // words the user is to edit go in a doc they can type into, not only a story to look at
            if (/\b(edit|rewrite|reword|write|change)\b.*\b(words?|text|copy|wording|slides?|message)\b/i.test(what) && !tryLinks().some(l => /claude\.ai\/(artifact|docs?)\b|docs\.google\.com/.test(l.url)) && !cleanReason(flagOf('no-doc')))
                bad.push('they are asked to edit words. Make a Claude Doc holding that text, as the surface groups it, and add it as --link "<doc url> the words to edit", or --no-doc "<why they edit it elsewhere>"')
            // the look the user is asked to give is checked first, on the very frame handed over. A link that is no
            // story (a document, pictures), or a --judge change that draws nothing different, has no screen of ours in it
            const isUnseen = !!cleanReason(flagOf('judge')) && visibleChange(t) === false
            const drawn = tryLinks().some(l => l.url.includes('path=/story/')) && !process.argv.includes('--question') && !isUnseen
            const look = lookProblem(cleanReason(flagOf('looked')) || undefined, drawn, process.argv.includes('--design'))
            if (look) bad.push(look)
            // a cloud thread has asked the user already, after cloud.ts waits ran these checks there: a ticket they were
            // asked about is listed at once, and what is left to put right here is only said
            if (bad.length && isCloudClaim(t.session)) {
                console.log(`note: ${id} is listed now. Still to put right, then run tk waits again: ${bad.join('\n  and: ')}`)
                links = await opening(links)
            } else if (bad.length) die(`${id} is not ready to show: ${bad.join('\n  and: ')}`)
        }
        const minutes = Number(flagOf('minutes'))
        if (cmd === 'waits' && !what) die('waits needs --for "<what the user has to do>"')
        if (cmd === 'pause' && !what) die('pause needs --until "<what has to happen first>"')
        if (cmd !== 'waits' && cmd !== 'pause' && !(what && minutes > 0)) die(cmd + ' needs --minutes <N> --left "<what is left>"')
        // the ticket's run file, which the dashboards read
        const dir = join(REPO, '.claude/bust')
        const path = join(dir, `${t.branch}.md`)
        mkdirSync(dir, { recursive: true })
        const now = Math.floor(Date.now() / 1000)
        const done = now + Math.round(minutes * 60)
        const was = existsSync(path) ? readFileSync(path, 'utf8') : ''
        // the time they took to answer is not work: state.ts leaves it out of every ticket's time
        const since = was.match(/^waits-for-user: (\d+) /m)?.[1]
        const pausedAt = was.match(/^paused: (\d+) /m)?.[1]
        const waited = [
            ...(since && cmd === 'working' ? [`waited: ${since} ${now}`] : []),
            ...(pausedAt && cmd === 'working' ? [`waited: ${pausedAt} ${now}`] : []),
        ]
        const add =
            cmd === 'pause'
                ? [`paused: ${pausedAt ?? now} ${what}`]
                : cmd === 'waits'
                ? [`waits-for-user: ${since ?? now} ${what}`, `waits-set: ${now}`, ...(flagOf('looked') ? [`looked: ${now} ${cleanReason(flagOf('looked'))}`] : []), ...links.map(l => `try-link: ${l.url} ${l.words}`.trim()), ...(process.argv.includes('--design') ? [`design-shown: ${now} ${what}`] : [])]
                : [...(cmd === 'working' ? [`working-again: ${now}`, ...waited] : []), `eta: ${done} ${new Date(done * 1000).toISOString()} ${what}`, `eta-set: ${now} ${done}`]
        // the same ask written again without its links, to put something else right, keeps the links it has
        const isAgain = cmd === 'waits' && !tryLinks().length && was.match(/^waits-for-user: \d+ (.*)$/m)?.[1] === what
        const drop = isAgain ? /^(waits-for-user|waits-set|looked): / : cmd === 'pause' ? /^paused: / : cmd === 'waits' ? /^(waits-for-user|waits-set|try-link|looked): / : cmd === 'eta' ? /^(eta|eta-set): / : /^(paused|waits-for-user|waits-set|try-link|working-again|eta|eta-set): /
        const old = was.split('\n').filter(l => !drop.test(l))
        while (old.length && !old.at(-1)) old.pop()
        writeFileSync(path, [...add, ...old].join('\n') + '\n')
        console.log(cmd === 'pause' ? `${id} paused until ${what}` : cmd === 'waits' ? `${id} waits for the user: ${what}` : `${id} ${cmd === 'eta' ? 'has' : 'working again,'} about ${minutes}m left`)
    } else if (cmd === 'built') {
        // the build is done and the branch is ready to try or to queue: the dashboards stop counting its time
        const id = ticketId(process.argv[3])
        const t = find(read(), id)
        if (!t.branch) die(`${id} has no branch`)
        const dir = join(REPO, '.claude/bust')
        const path = join(dir, `${t.branch}.md`)
        mkdirSync(dir, { recursive: true })
        const was = existsSync(path) ? readFileSync(path, 'utf8') : ''
        const old = was.split('\n').filter(l => !/^execute-finished: /.test(l))
        while (old.length && !old.at(-1)) old.pop()
        writeFileSync(path, [`execute-finished: ${Math.floor(Date.now() / 1000)}`, ...old].join('\n') + '\n')
        console.log(`${id} built`)
    } else if (cmd === 'stage') {
        const id = ticketId(process.argv[3])
        const stage = (process.argv[4] ?? '').toLowerCase()
        if (!STAGES.includes(stage)) die(`stage is one of ${STAGES.join(', ')}`)
        const doing = cleanReason(flagOf('doing')) ?? die('stage needs --doing "<what the ticket is doing now, one line>"')
        const plan = flagOf('plan')
        if (plan && !existsSync(plan)) die(`${plan} does not exist`)
        const t = find(read(), id)
        const now = Math.floor(Date.now() / 1000)
        mkdirSync(TICKETS, { recursive: true })
        const file = join(TICKETS, `${id}.md`)
        const was = existsSync(file) ? readFileSync(file, 'utf8').split('\n') : [`# ${id}`]
        const kept = was.filter(l => !/^Doing: /.test(l) && !(plan && /^Plan: /.test(l)))
        kept.splice(1, 0, `Doing: ${stage}: ${doing} (${new Date(now * 1000).toISOString()})`, ...(plan ? [`Plan: ${plan}`] : []))
        writeFileSync(file, kept.join('\n').replace(/\n*$/, '\n'))
        if (t.branch) {
            const dir = join(REPO, '.claude/bust')
            mkdirSync(dir, { recursive: true })
            appendFileSync(join(dir, `${t.branch}.md`), `stage: ${now} ${stage}\n`)
        }
        console.log(`${id} ${stage}: ${doing}`)
    } else if (cmd === 'thread') {
        // a Claude project runs each ticket in a thread: its id on the ticket file, for the tree and the page
        const id = ticketId(process.argv[3])
        const thread = (process.argv[4] ?? '').trim() || die('thread needs the thread id')
        find(read(), id)
        mkdirSync(TICKETS, { recursive: true })
        const file = join(TICKETS, `${id}.md`)
        const was = existsSync(file) ? readFileSync(file, 'utf8').split('\n') : [`# ${id}`]
        const kept = was.filter(l => !/^Thread: /.test(l))
        kept.splice(1, 0, `Thread: ${thread}`)
        writeFileSync(file, kept.join('\n').replace(/\n*$/, '\n'))
        console.log(`${id} runs in thread ${thread}`)
    } else if (cmd === 'handoff') {
        // where the next session of this ticket continues from: one `Resume:` line in the ticket file
        const id = ticketId(process.argv[3])
        const to = flagOf('file') ?? die('handoff needs --file <absolute path of the handoff file>')
        if (!existsSync(to)) die(`${to} does not exist`)
        mkdirSync(TICKETS, { recursive: true })
        const file = join(TICKETS, `${id}.md`)
        const was = existsSync(file) ? readFileSync(file, 'utf8').split('\n') : [`# ${id}`]
        const kept = was.filter(l => !/^Resume: /.test(l))
        kept.splice(1, 0, `Resume: ${to}`)
        writeFileSync(file, kept.join('\n').replace(/\n*$/, '\n'))
        console.log(`${id} resumes from ${to}`)
    } else if (cmd === 'unpause') {
        const id = ticketId(process.argv[3])
        const t = find(read(), id)
        if (!t.branch) die(`${id} has no branch`)
        const path = join(REPO, '.claude/bust', `${t.branch}.md`)
        const was = existsSync(path) ? readFileSync(path, 'utf8') : ''
        const pausedAt = was.match(/^paused: (\d+) /m)?.[1]
        if (!pausedAt) die(`${id} is not paused`)
        const now = Math.floor(Date.now() / 1000)
        // the pause is not work either: state.ts leaves the waited span out of the ticket's time
        const kept = was.split('\n').filter(l => !/^paused: /.test(l))
        while (kept.length && !kept.at(-1)) kept.pop()
        writeFileSync(path, [`waited: ${pausedAt} ${now}`, ...kept].join('\n') + '\n')
        const waits = was.match(/^waits-for-user: \d+ (.*)$/m)?.[1]
        console.log(`${id} unpaused${waits ? `; still waits for the user: ${waits}` : ''}`)
    } else if (cmd === 'resumable') {
        // Which paused tickets may go on now, from the paused line alone, never from memory: a pause
        // ends when every ticket its --until names has landed. One that names none ends only on the
        // user's word. The latest `tk pause` replaced any earlier condition.
        const rows = read()
        const status = new Map(rows.map(r => [r.ticket, r.status]))
        let any = false
        for (const t of column(rows, 'in progress')) {
            if (!t.branch) continue
            const path = join(REPO, '.claude/bust', `${t.branch}.md`)
            const until = existsSync(path) ? readFileSync(path, 'utf8').match(/^paused: \d+ (.*)$/m)?.[1].trim() : undefined
            if (!until) continue
            any = true
            const reset = until.match(/^usage resets (\S+)/)?.[1]
            if (reset && !Number.isNaN(Date.parse(reset))) {
                console.log(Date.now() >= Date.parse(reset) ? `resume ${t.ticket}: usage reset at ${reset}` : `hold ${t.ticket}: until ${until}`)
                continue
            }
            const named = ticketIdsIn(until, PREFIX)
            const open = named.filter(n => status.get(n) !== 'landed')
            if (!named.length) console.log(`hold ${t.ticket}: until ${until} (names no ticket, so only the user ends it)`)
            else if (open.length) console.log(`hold ${t.ticket}: until ${until} (${open.map(n => `${n} ${status.get(n) ?? 'unknown'}`).join(', ')})`)
            else console.log(`resume ${t.ticket}: ${named.join(' and ')} landed`)
        }
        if (!any) console.log('no paused tickets')
    } else if (cmd === 'goal') {
        // written after the claim, from the live card, so a re-sort between TICKET and the claim
        // cannot leave the session building a stale list
        const t = find(read(), ticketId(process.argv[3]))
        const branch = flagOf('branch') ?? die('--branch required')
        if (t.status !== 'in progress' || t.branch !== branch)
            die(`${t.ticket} is ${t.status}${t.branch ? ` on ${t.branch}` : ''}, not in progress on ${branch}; claim it first`)
        mkdirSync(TICKETS, { recursive: true })
        const ideas = notesFor(project(), (t.items ?? '').split('\n').filter(l => ITEM_RE.test(l) && openTexts(l).length).join('\n'))
        const file = join(TICKETS, `${t.ticket}.md`)
        // a rewrite keeps what a session recorded on the file: where it resumes, its stage, its plan
        const keep = existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(l => /^(Resume|Doing|Plan|Thread): /.test(l)) : []
        writeFileSync(
            file,
            [
                `# ${t.ticket}: ${t.title}`,
                ...keep,
                '',
                `Worktree and branch: \`${branch}\` (claimed for this ticket).`,
                '',
                'Build every item below on one branch. Each names where it came from.',
                '',
                (t.items ?? '').split('\n').filter(l => ITEM_RE.test(l) && openTexts(l).length).join('\n'),
                '',
                ...(t.why ? [`Why it ranks here: ${t.why}`, ''] : []),
                ...ideas.problems.map(w => `Ask the roadmap session before building: ${w}.\n`),
                ...ideas.notes.flatMap(i => [`# The idea this ticket is part of: ${i.name}`, '', i.text, '']),
            ].join('\n'),
        )
        const words = modeOf(t) === 'default' ? '' : `${modeOf(t)} `
        console.log(`${words}${file}`)
    } else if (cmd === 'start') {
        const id = ticketId(process.argv[3])
        const branch = flagOf('branch') ?? die('--branch required')
        const session = claimant(flagOf('session') ?? die('--session required'))
        let moved = false
        withLock(() => {
            const rows = read()
            const t = find(rows, id)
            if (t.status === 'in progress' && sameSession(t.session, session)) {
                // the same session claiming again: its worktree took another name, so move the branch
                // (and keep the session string current, since a renamed session keeps its [<ref>])
                set(id, { branch, session })
                moved = true
                return
            }
            if (t.status === 'in progress' && process.argv.includes('--takeover')) {
                // a cloud thread that died is replaced by another: its branch is on the remote
                if (!resumeOf(id) && !(isCloudClaim(t.session) && isCloudClaim(session))) die(`${id} has no Resume: line in .claude/tickets/${id}.md; --takeover is only for a handed-off ticket`)
                set(id, { branch, session })
                moved = true
                return
            }
            if (t.status === 'in progress')
                die(
                    `${id} is already in progress on ${t.branch ?? '?'} by session "${t.session ?? '?'}"; ` +
                        'pick another ticket (the same session claims again only with the same [<ref>])',
                )
            if (t.status !== 'queued') die(`${id} is ${t.status}, not queued`)
            const running = column(rows, 'in progress')
            set(id, {
                status: 'in progress',
                branch,
                session,
                started: new Date().toISOString(),
                order: running.length + 1,
            })
            renumber(column(rows, 'queued').filter(r => r.ticket !== id))
        })
        console.log(moved ? `${id} now on ${branch}` : `started ${id} on ${branch}`)
    } else if (cmd === 'resumes') {
        for (const t of read()) {
            if (t.status === 'landed') continue
            const at = resumeOf(t.ticket)
            if (at) console.log(`${t.ticket} ${t.status}${t.state && t.state !== 'ready' ? ' held' : ''} ${at}${existsSync(at) ? '' : ' (missing)'}`)
        }
    } else if (cmd === 'lost') {
        // in-progress tickets whose session is gone without a current handoff (a crash, a closed
        // tab): no Resume line, or one whose attach file is older than the session's transcript
        const live = new Set(liveSessions())
        const worktrees = worktreeByBranch()
        const home = process.env.HOME ?? ''
        const projects = join(home, '.claude/projects')
        const hand = process.argv.includes('--hand')
        const only = hand && /^([A-Za-z]{1,3})?\d+$/.test(process.argv.at(-1) ?? '') ? ticketId(process.argv.at(-1)) : undefined
        let n = 0
        let handed = 0
        for (const t of column(read(), 'in progress')) {
            const ref = refOf(t.session)
            // this machine cannot see a cloud thread: audit.ts says when one has been quiet too long
            if (isCloudClaim(t.session) || (ref && live.has(ref))) continue
            if (only && t.ticket !== only) continue
            const transcript = ref ? findTranscript(projects, ref) : undefined
            const at = resumeOf(t.ticket)
            const atTime = at && existsSync(at) ? statSync(at).mtimeMs : 0
            const lastWrite = transcript ? statSync(transcript).mtimeMs : 0
            if (atTime && atTime >= lastWrite) continue
            n++
            const wt = t.branch ? worktrees.get(t.branch) : undefined
            const git = (...a: string[]) =>
                wt ? Bun.spawnSync(['git', '-C', wt, ...a], { stdout: 'pipe', stderr: 'pipe' }).stdout.toString().trim() : ''
            const ledger = t.branch ? join(REPO, '.claude/bust', `${t.branch}.md`) : ''
            if (hand) {
                const run = ledger && existsSync(ledger) ? readFileSync(ledger, 'utf8') : ''
                const idle = run.match(/^waits-for-user: \d+ (.*)$/m)?.[1] ?? run.match(/^paused: \d+ (.*)$/m)?.[1]
                if (idle && !only) {
                    console.log(`idle ${t.ticket} ${t.title}: it waits (${idle}) and its session is not running. A message to it brings it back${ref ? ` (claude --resume ${ref})` : ''}; \`tk lost --hand ${t.ticket}\` gives it a new session instead`)
                    continue
                }
                const ticketFile = join(TICKETS, `${t.ticket}.md`)
                const card = existsSync(ticketFile) ? readFileSync(ticketFile, 'utf8') : ''
                const named = card.match(/^Plan: (\S+)/m)?.[1]
                const planDir = wt ? join(wt, '.claude/plans') : ''
                const newest = planDir && existsSync(planDir)
                    ? readdirSync(planDir).filter(f => f.endsWith('.md')).map(f => join(planDir, f)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0]
                    : undefined
                const plan = named && existsSync(named) ? named : newest
                const steps = plan ? readFileSync(plan, 'utf8').match(/^\s*(?:[-*]|\d+\.) \[[ xX]\]/gm) ?? [] : []
                const ticked = steps.filter(l => /\[[xX]\]/.test(l)).length
                const doing = card.match(/^Doing: (.*)$/m)?.[1]
                const dirty = git('status', '--porcelain')
                const to = join(TICKETS, `${t.ticket}-resume.md`)
                mkdirSync(TICKETS, { recursive: true })
                writeFileSync(to, [
                    `# ${t.ticket} resumes here`,
                    '',
                    `Written by \`tk lost --hand\` at ${new Date().toISOString()}: the session that held this ticket (${t.session ?? 'unknown'}) is not running.`,
                    '',
                    `worktree: ${wt ?? '(gone; make it again from the branch)'} (branch ${t.branch ?? '(none)'})`,
                    `head: ${git('log', '-1', '--format=%h %s') || '(unknown)'}`,
                    `ahead of main: ${git('rev-list', '--count', 'main..HEAD') || '0'}`,
                    `uncommitted: ${dirty ? dirty.split('\n').map(l => l.trim()).join(', ') : 'none'}`,
                    `stopped at: ${doing ?? 'no stage was recorded'}`,
                    `plan: ${plan ? `${plan} (${ticked} of ${steps.length} steps ticked)` : 'none: start at Plan'}`,
                    `transcript: ${transcript ?? '(not found)'} (read its last messages only when the plan and the diff do not say where it stopped)`,
                    '',
                ].join('\n'))
                const lines = card ? card.split('\n') : [`# ${t.ticket}`]
                const kept = lines.filter(l => !/^Resume: /.test(l))
                kept.splice(1, 0, `Resume: ${to}`)
                writeFileSync(ticketFile, kept.join('\n').replace(/\n*$/, '\n'))
                console.log(`lost ${t.ticket} ${t.title}`)
                console.log(`  stopped at: ${doing ?? 'no stage recorded'}${plan ? `; plan ${ticked}/${steps.length} steps` : '; no plan'}; ${dirty ? dirty.split('\n').length + ' uncommitted files' : 'nothing uncommitted'}`)
                console.log(`  /ticket ${t.ticket}`)
                handed++
                continue
            }
            const planDir = wt ? join(wt, '.claude/plans') : ''
            const plans = planDir && existsSync(planDir)
                ? readdirSync(planDir)
                      .filter(f => f.endsWith('.md'))
                      .map(f => join(planDir, f))
                : []
            console.log(`lost ${t.ticket} ${t.title}`)
            console.log(`  session: ${t.session ?? '(none)'}`)
            console.log(`  transcript: ${transcript ? `${transcript} (last write ${new Date(lastWrite).toISOString()})` : '(not found)'}`)
            console.log(`  branch: ${t.branch ?? '(none)'}  worktree: ${wt ?? '(gone)'}`)
            if (wt) {
                console.log(`  head: ${git('log', '-1', '--format=%h %s')}  ahead of main: ${git('rev-list', '--count', 'main..HEAD')}`)
                const dirty = git('status', '--porcelain')
                console.log(`  uncommitted: ${dirty ? dirty.split('\n').length + ' files' : 'none'}`)
            }
            if (ledger && existsSync(ledger)) console.log(`  run file: ${ledger}`)
            for (const p of plans) console.log(`  plan: ${p}`)
            console.log(`  resume file: ${at ? `${at} (older than the transcript)` : 'none'}`)
        }
        if (!n) console.log('no lost tickets')
        else if (handed) console.log('Give each `/ticket T<n>` line above to a new session: it continues that ticket from its resume file.')
    } else if (cmd === 'land') {
        const given = process.argv[3]?.startsWith('--') ? undefined : process.argv[3]
        const branch = flagOf('branch') ?? die('--branch required: the branch that landed')
        const sha = flagOf('sha') ?? die('--sha required')
        const queue = join(COORD, 'merge-queue.json')
        const held = existsSync(queue)
            ? (JSON.parse(readFileSync(queue, 'utf8')) as { entries?: { branch: string; state: string }[] }).entries?.find(e => e.branch === branch)
            : undefined
        if (held && held.state !== 'landed') die(`${branch} is ${held.state} in the merge queue, so it has not landed: read how its landing ended first (mq done comes before tk land)`)
        const keepRaw = numList(flagOf('keep-open'))
        const dropRaw = numList(flagOf('dropped'))
        const reason = cleanReason(flagOf('reason'))
        if (process.argv.includes('--dropped') && !dropRaw.length) die('--dropped needs item numbers, e.g. --dropped 5,6')
        if (dropRaw.length && !reason) die('--dropped needs --reason "<the user\'s words>"')
        const both = keepRaw.filter(k => dropRaw.some(d => Number(d) === Number(k)))
        if (both.length) die(`item ${both.join(',')} is in both --keep-open and --dropped`)
        let open: string[] = []
        let dropped: string[] = []
        let recordedOn = ''
        let id = ''
        withLock(() => {
            const rows = read()
            const t = given
                ? find(rows, ticketId(given))
                : rows.find(r => r.status === 'in progress' && r.branch === branch)
            if (!t) return
            id = t.ticket
            if (t.status !== 'in progress') die(`${id} is ${t.status}, not in progress`)
            // an explicit ticket lands whatever branch it was recorded on (the worktree took another name)
            if (t.branch !== branch) recordedOn = t.branch ?? '?'
            const marked = markItems(id, t.items ?? '', { keepRaw, dropRaw, reason, tick: true })
            open = marked.kept
            dropped = marked.dropped
            const items = marked.items
            set(id, {
                status: 'landed',
                landed: sha,
                landedAt: new Date().toISOString(),
                items,
                order: column(rows, 'landed').length + 1,
            })
            renumber(column(rows, 'in progress').filter(r => r.ticket !== id))
        })
        if (!id) return void console.log(`no ticket on ${branch}`)
        console.log(`landed ${id} as ${sha}`)
        if (recordedOn) console.log(`note: ${id} was recorded on ${recordedOn}`)
        if (open.length) console.log(`not done, for TICKET add:\n${open.map(o => `- ${o}`).join('\n')}`)
        if (dropped.length) console.log(`dropped:\n${dropped.map(o => `- ${o}`).join('\n')}`)
    } else if (cmd === 'release') {
        const id = ticketId(process.argv[3])
        withLock(() => {
            const rows = read()
            const t = find(rows, id)
            if (t.status !== 'in progress') die(`${id} is ${t.status}, not in progress`)
            // numbers.ts adds this claim's time and tokens to the claim that lands the ticket
            mkdirSync(COORD, { recursive: true })
            appendFileSync(join(COORD, 'released.jsonl'), JSON.stringify({ ticket: id, session: t.session ?? null, started: t.started ?? null, released: new Date().toISOString() }) + '\n')
            set(id, { status: 'ready', branch: null, session: null, order: 0 })
            renumber([{ ...t, order: 0 }, ...column(rows, 'queued')])
            renumber(column(rows, 'in progress').filter(r => r.ticket !== id))
        })
        console.log(`released ${id} to the top of the queue`)
    } else if (cmd === 'drop') {
        const id = ticketId(process.argv[3])
        if (process.argv.includes('--items')) {
            // drop items, not the card: any column, the card stays
            const itemsRaw = numList(flagOf('items'))
            const why = cleanReason(flagOf('reason'))
            if (!itemsRaw.length) die('--items needs item numbers, e.g. --items 3,4 (tk show ' + id + ' numbers them)')
            if (!why) die('--items needs --reason "<the user\'s words>"')
            let dropped: string[] = []
            withLock(() => {
                const t = find(read(), id)
                const marked = markItems(id, t.items ?? '', {
                    keepRaw: [],
                    dropRaw: itemsRaw,
                    reason: why,
                    tick: false,
                    dropFlag: '--items',
                })
                set(id, { items: marked.items })
                dropped = marked.dropped
            })
            console.log(`dropped ${id} items ${itemsRaw.join(',')}: ${why}`)
            for (const d of dropped) console.log(`- ${d}`)
            return
        }
        const reason = flagOf('reason')
        withLock(() => {
            const out = JSON.parse(cli('base', 'read', BASE)) as {
                rows: { note: Ticket; index: number }[]
            }
            const hit = out.rows.filter(r => r.note.ticket === id)
            if (hit.length !== 1) die(`${hit.length} cards for ${id}`)
            if (hit[0].note.status === 'in progress')
                die(`${id} is in progress on ${hit[0].note.branch ?? '?'}; tk release ${id} first, then drop it`)
            cli('row', 'delete', BASE, String(hit[0].index))
            renumber(column(read(), hit[0].note.status))
        })
        console.log(`dropped ${id}${reason ? `: ${reason}` : ''}`)
    } else if (cmd === 'apply') {
        // The sorter's answer: {"queued":[{"ticket":"T3"|null,"title","items":[...],"why","after"?}, ...],
        // "already":[{"item","ticket"}]?}, the whole queued column, highest priority first. Checked in
        // full against a fresh read under the lock before anything is written, and refused whole when
        // any check fails: every named ticket is still queued and named once, every item of every
        // queued ticket appears in the answer, every new item (--new) appears exactly once across the
        // queued items and `already`, no item appears twice, every `already` ticket is queued (and
        // kept) or in progress, every `after` ticket is in progress. A queued ticket the answer leaves
        // out was merged into another and is deleted.
        const file = process.argv[3]?.startsWith('--') ? undefined : process.argv[3]
        if (!file) die('apply <answer.json> [--new <items file>]')
        let answer: { queued?: unknown; already?: unknown; conflicts?: unknown; same?: unknown }
        try {
            answer = JSON.parse(readFileSync(file!, 'utf8'))
        } catch (e) {
            return die(`cannot read ${file}: ${(e as Error).message}`)
        }
        type Entry = {
            ticket: string | null
            title: string
            items: string[]
            why?: string
            about?: string
            mode?: string
            after?: string
            local?: string
            model?: string | null
        }
        type Already = { item: string; ticket: string }
        let entries = answer.queued as Entry[]
        if (!Array.isArray(entries) || !entries.length) die('answer has no "queued" list')
        for (const e of entries) {
            const ok =
                e &&
                (e.ticket === null || typeof e.ticket === 'string') &&
                typeof e.title === 'string' &&
                e.title.trim() &&
                Array.isArray(e.items) &&
                e.items.length &&
                e.items.every(i => typeof i === 'string' && bare(i)) &&
                (e.mode === undefined || (MODES as readonly string[]).includes(e.mode)) &&
                (e.about === undefined || typeof e.about === 'string') &&
                (e.model === undefined || e.model === null || (TICKET_MODELS as readonly string[]).includes(e.model)) &&
                (e.local === undefined || e.local === null || typeof e.local === 'string') &&
                (e.after === undefined || e.after === null || (typeof e.after === 'string' && isTicketId(e.after)))
            if (!ok) die(`malformed entry: ${JSON.stringify(e)}`)
        }
        const already = (answer.already ?? []) as Already[]
        if (
            !Array.isArray(already) ||
            !already.every(a => a && typeof a.item === 'string' && bare(a.item) && isTicketId(a.ticket ?? ''))
        )
            die('malformed "already" list: each entry is {"item":"<text>","ticket":"T<n>"}')
        const conflicts = (answer.conflicts ?? []) as { ticket: string; ruling: string }[]
        if (
            !Array.isArray(conflicts) ||
            !conflicts.every(c => c && isTicketId(c.ticket ?? '') && typeof c.ruling === 'string' && c.ruling.trim())
        )
            die('malformed "conflicts" list: each entry is {"ticket":"T<n>","ruling":"<memory>: <why>"}')
        // pairs of items that say the same: the sorter names them, this session settles each one with `merge`
        type Same = { keep: string; drop: string; merge?: string | false }
        const same = ((answer.same ?? []) as Same[]).map(p => p && { ...p, keep: bare(String(p.keep ?? '')), drop: bare(String(p.drop ?? '')) })
        if (!Array.isArray(answer.same ?? []) || !same.every(p => p && p.keep && p.drop && p.keep !== p.drop))
            die('malformed "same" list: each entry is {"keep":"<item text>","drop":"<item text>"}, two different items')
        const badMerge = same.filter(p => p.merge !== undefined && p.merge !== false && !(typeof p.merge === 'string' && bare(p.merge)))
        if (badMerge.length) die('"merge" is the one line that says both items, or false when they are not the same')
        const apart = new Set(ruledApart())
        const unsettled = same.filter(p => p.merge === undefined && !apart.has(pairKey(p.keep, p.drop)))
        if (unsettled.length)
            die(
                `${unsettled.length} pair(s) of items say the same. Read each, then add to it in the answer "merge":"<the one line that says both>", ` +
                    `or "merge":false when they are not the same, and apply again:\n${unsettled.map(p => `  keep: ${p.keep}\n  drop: ${p.drop}`).join('\n')}`,
            )
        const merges = same.filter((p): p is Same & { merge: string } => typeof p.merge === 'string').map(p => ({ ...p, merge: bare(p.merge) }))
        const inPairs = merges.flatMap(p => [p.keep, p.drop])
        const twicePaired = inPairs.filter((x, i) => inPairs.indexOf(x) !== i)
        if (twicePaired.length)
            die(`merge one pair at a time; these items are in more than one: ${[...new Set(twicePaired)].join(' | ')}`)
        // the new items: one per line; empty or omitted means a re-sort with no new items
        let fresh: string[] = []
        if (process.argv.includes('--new')) {
            const nf = flagOf('new')
            if (!nf || nf.startsWith('--')) die('--new needs a file with one new item per line')
            try {
                fresh = readFileSync(nf!, 'utf8').split('\n').map(bare).filter(Boolean)
            } catch (e) {
                return die(`cannot read ${nf}: ${(e as Error).message}`)
            }
            const dup = fresh.filter((x, i) => fresh.indexOf(x) !== i)
            if (dup.length) die(`the new items list repeats: ${[...new Set(dup)].join(' | ')}`)
        }
        // how often each item text appears in the answer, queued items and `already` together
        const seen = new Map<string, number>()
        for (const i of [...entries.flatMap(e => e.items), ...already.map(a => a.item)])
            seen.set(bare(i), (seen.get(bare(i)) ?? 0) + 1)
        const notPlaced = fresh.filter(i => seen.get(i) !== 1).map(i => `${JSON.stringify(i)} x${seen.get(i) ?? 0}`)
        if (notPlaced.length)
            die(
                `${notPlaced.length} new item(s) not in the answer exactly once (queued items plus "already"; ` +
                    `never reword, merge or drop one): ${notPlaced.join(' | ')}`,
            )
        const twiceItems = [...seen].filter(([, n]) => n > 1).map(([i]) => i)
        if (twiceItems.length) die(`the answer holds ${twiceItems.length} item(s) more than once: ${twiceItems.join(' | ')}`)
        const notes: string[] = []
        const handedBack = entries.flatMap(e => e.items.map(bare))
        withLock(() => {
            const rows = read()
            const queued = new Map(column(rows, 'queued').map(t => [t.ticket, t]))
            const runningOpen = new Set(column(rows, 'in progress').flatMap(t => openTexts(t.items)))
            // merged pairs: the kept item takes the line that says both, the other stays on its ticket as dropped
            const droppedFrom = new Map<Entry, string[]>()
            for (const p of merges) {
                const from = entries.find(e => e.items.some(i => bare(i) === p.drop))
                if (!from) die(`"same" drops an item that is in no queued ticket of the answer: ${p.drop}`)
                const to = entries.find(e => e.items.some(i => bare(i) === p.keep))
                if (!to && !runningOpen.has(p.keep)) die(`"same" keeps an item that is in no queued or in-progress ticket: ${p.keep}`)
                if (!to && p.merge !== p.keep)
                    die(`a ticket in progress holds the kept item, which stays as it is; "merge" must be its exact text: ${p.keep}`)
                if (p.merge !== p.keep && handedBack.filter(i => i !== p.drop).includes(p.merge)) die(`"merge" is another item of the answer: ${p.merge}`)
                entries = entries.map(e => {
                    if (e !== from && e !== to) return e
                    const items = e.items.filter(i => bare(i) !== p.drop).map(i => (bare(i) === p.keep ? p.merge : i))
                    const next = { ...e, items }
                    const gone = [...(droppedFrom.get(e) ?? []), ...(e === from ? [`- [-] ${p.drop} (dropped ${today()}: merged into an item that says the same)`] : [])]
                    droppedFrom.set(next, gone)
                    return next
                })
                notes.push(`merged: ${p.drop}\n  into: ${p.merge}`)
            }
            // a ticket whose every item went into others is merged away like one the answer leaves out
            entries = entries.filter(e => e.items.length)
            const named = entries.map(e => e.ticket).filter((x): x is string => !!x)
            const twice = named.filter((id, i) => named.indexOf(id) !== i)
            if (twice.length) die(`the answer names ${[...new Set(twice)].join(', ')} more than once`)
            const gone = named.filter(id => !queued.has(id))
            if (gone.length)
                die(
                    `${gone.join(', ')} ${gone.length > 1 ? 'are' : 'is'} not queued now (claimed, landed, dropped or never existed); ` +
                        'run the sorter again on a fresh tk list --json',
                )
            const running = new Set(column(rows, 'in progress').map(t => t.ticket))
            const badAlready = already.filter(a => !queued.has(a.ticket) && !running.has(a.ticket))
            if (badAlready.length)
                die(
                    `already names ${badAlready.map(a => a.ticket).join(', ')}, not queued or in progress now; ` +
                        'run the sorter again on a fresh tk list --json --items',
                )
            const mergedAway = already.filter(a => queued.has(a.ticket) && !named.includes(a.ticket))
            if (mergedAway.length)
                die(`already names ${mergedAway.map(a => a.ticket).join(', ')}, which this answer merges away`)
            const badAfter = entries.filter(e => e.after && !running.has(e.after))
            if (badAfter.length)
                die(
                    `after names ${[...new Set(badAfter.map(e => e.after))].join(', ')}, not in progress now ` +
                        '(only an in-progress ticket can be waited for)',
                )
            const answered = new Set(handedBack)
            const lost = [...queued.values()].flatMap(t =>
                openTexts(t.items)
                    .filter(i => !answered.has(i))
                    .map(i => `${t.ticket}: ${i}`),
            )
            if (lost.length) die(`the answer loses ${lost.length} item(s): ${lost.join(' | ')}`)
            // a done or dropped item handed back as an open one would reopen it as a duplicate
            const unsuffix = (i: string) => i.replace(/\s*\(dropped \d{4}-\d{2}-\d{2}[^)]*\)\s*$/, '').trim()
            const closedTexts = new Map<string, string>()
            for (const t of queued.values())
                for (const l of (t.items ?? '').split('\n'))
                    if (ITEM_RE.test(l) && !openTexts(l).length) closedTexts.set(unsuffix(bare(l)), t.ticket)
            const freshSet = new Set(fresh)
            const reopened = entries
                .flatMap(e => e.items)
                .filter(i => /^\s*- \[[xX-]\] /.test(i) || (!freshSet.has(bare(i)) && closedTexts.has(unsuffix(bare(i)))))
            if (reopened.length)
                die(
                    `the answer hands back ${reopened.length} done or dropped item(s) as open; leave them out, ` +
                        `they stay with their ticket: ${reopened.map(i => `${closedTexts.get(unsuffix(bare(i))) ?? '?'}: ${bare(i)}`).join(' | ')}`,
                )
            const ids = nextIds(rows, entries.filter(e => !e.ticket).length)
            const order = entries.map(e => e.ticket ?? ids.shift()!)
            entries.forEach((e, i) => {
                const old = e.ticket ? queued.get(e.ticket) : undefined
                // done and dropped lines of a kept ticket stay with it
                const closed = (old?.items ?? '').split('\n').filter(l => ITEM_RE.test(l) && !openTexts(l).length)
                const fields = {
                    title: e.title.trim(),
                    items: [checklist(e.items), ...closed, ...(droppedFrom.get(e) ?? [])].join('\n'),
                    why: e.why ?? '',
                    mode: e.mode ?? 'default',
                    about: (e.about ?? '').trim(),
                    order: i + 1,
                    // only ever set here: an answer that leaves it out never sends private data to the cloud
                    ...(cleanReason(e.local) ? { local: cleanReason(e.local) } : {}),
                    ...(e.model ? { model: e.model } : {}),
                }
                // `after` is replaced by the answer: set, cleared when the card had one, or left absent
                if (old) return set(old.ticket, e.after ? { ...fields, after: e.after } : old.after ? { ...fields, after: null } : fields)
                cli(
                    'row',
                    'add',
                    BASE,
                    '--json',
                    JSON.stringify({ ticket: order[i], status: 'ready', ...fields, ...(e.after ? { after: e.after } : {}) }),
                )
                notes.push(`added ${order[i]}: ${e.title}`)
            })
            const keep = new Set(named)
            const out = JSON.parse(cli('base', 'read', BASE)) as {
                rows: { note: Ticket; index: number }[]
            }
            const merged = out.rows.filter(r => queued.has(r.note.ticket) && !keep.has(r.note.ticket))
            for (const r of merged.sort((a, b) => b.index - a.index)) {
                cli('row', 'delete', BASE, String(r.index))
                notes.push(`merged away ${r.note.ticket}`)
            }
            // a ticket whose premise a user ruling contradicts waits for the user (new tickets have ids now)
            for (const c of conflicts) {
                const id = queued.has(c.ticket) ? c.ticket : undefined
                if (!id) {
                    notes.push(`conflict names ${c.ticket}, not a kept queued ticket: ${c.ruling}`)
                    continue
                }
                set(id, { status: 'question', reason: cleanReason(c.ruling) })
                notes.push(`${id} → question: ${c.ruling}`)
            }
            // what tk check compares the queued order against
            writeFileSync(SORTED, JSON.stringify({ at: new Date().toISOString(), order }) + '\n')
            const ruled = same.filter(p => p.merge === false).map(p => pairKey(p.keep, p.drop))
            if (ruled.length) writeFileSync(DIFFER, JSON.stringify([...new Set([...ruledApart(), ...ruled])]) + '\n')
        })
        for (const n of notes) console.log(n)
        for (const a of already) console.log(`already ${a.ticket}: ${bare(a.item)}`)
        for (const l of repeatLines(read())) console.log(l)
        console.log(`queued column now has ${entries.length} tickets`)
    } else {
        // the usage is the header comment
        const lines = readFileSync(import.meta.path, 'utf8').split('\n')
        const end = lines.findIndex((l, i) => i > 0 && !l.startsWith('//'))
        console.log(
            lines
                .slice(1, end)
                .map(l => l.replace(/^\/\/ ?/, ''))
                .join('\n'),
        )
        if (cmd && cmd !== 'help') process.exit(1)
    }
}

try {
    await main()
} catch (e) {
    if (!(e instanceof Die)) throw e
    console.error(`tk: ${e.message}`)
    process.exitCode = 1
}
