// state: what the dashboard, the coordinated roadmap's capacity script and its panel all read about a
// project: tickets, the merge queue, live sessions, and how long a ticket takes. Read-only.
// The project is `--project <slug>` on the command line, else project.ts's own resolution.
import { spawnSync } from 'node:child_process'
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, statSync, statfsSync, writeFileSync } from 'node:fs'
import { cpus, homedir, loadavg, totalmem } from 'node:os'
import { join } from 'node:path'
import { type Span, awayIn, awaySpans, merge, workedIn } from './away.ts'
import { project, type Queued } from './project.ts'

const flag = process.argv.indexOf('--project')
if (flag > 0) process.env.TK_PROJECT = process.argv[flag + 1]
export const PROJECT = (() => {
    try {
        return project()
    } catch (e) {
        console.error(`${(process.argv[1] ?? 'state').split('/').pop()!.replace(/\.ts$/, '')}: ${(e as Error).message}`)
        process.exit(1)
    }
})()
// Children (tk, mq) inherit it, so they read the same project whatever their cwd resolves to.
process.env.TK_PROJECT = PROJECT.slug
export const REPO = PROJECT.repo
export const PREFIX = PROJECT.prefix
const DIR = import.meta.dir
const CLAUDE = join(homedir(), '.local/bin/claude')

export type Ticket = {
    ticket: string
    title: string
    status: string
    order?: number
    mode?: string
    state?: Queued
    reason?: string
    after?: string
    branch?: string
    session?: string
    started?: string
    landed?: string
    landedAt?: string
    about?: string
    // why it has to be built on this machine, in a project whose tickets are built in the cloud (tk local)
    local?: string
    // the model its session runs on, when not the project's usual one (tk model)
    model?: string
}
// held: a STOP keeps it from merging, so endsAt is no promise
export type Slot = { branch: string; from: string; ticket: string | null; priority: boolean; startedAt: number | null; endsAt: number; held?: boolean }
export type Mq = {
    now: number
    paused: number | null
    fixingMain: number | null
    merging: Slot | null
    queued: Slot[]
    failed: { branch: string; from: string; reason: string | null }[]
    landed: { branch: string; sha: string | null }[]
    push: { startedAt: number; endsAt: number } | null
    queueDoneAt: number | null
    pushDoneAt: number | null
    pushMs: number
    mergeMs: number
    aheadOfOrigin: number
    lock: { ms: number; why: string }
}
export type Agent = { sessionId: string; name: string; status: string; waitingFor?: string; startedAt: number; cwd: string; pid?: number }

export function json<T>(cmd: string, args: string[]): T | null {
    // mq finds the queue from its working directory's git repo, so a dashboard started outside the
    // repo (in ~, in another project) would read nothing: run every source from REPO.
    const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 20000, cwd: REPO })
    if (r.status !== 0) return null
    try {
        return JSON.parse(r.stdout) as T
    } catch {
        return null
    }
}

export const readTickets = () =>
    json<{ status: string; tickets: Ticket[] }[]>('bun', [join(DIR, 'tk.ts'), 'list', '--json'])
export const readMq = () => json<Mq>('bun', [join(DIR, 'mq.ts'), 'status', '--json'])
export const readAgents = () => json<Agent[]>(CLAUDE, ['agents', '--json']) ?? []

export type Typical = Record<string, { ms: number; n: number; all: number[] }>
export const bucket = (mode?: string) => ((mode ?? 'default').startsWith('deep') ? 'deep' : 'default')
export const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]

// how long a ticket usually takes to build, per mode bucket, from landed tickets: the time worked from
// its claim to its run's Finish step. What follows (the user's look, the queue) says nothing about the
// work, and neither does time it waited for the user or the computer was asleep or offline (away.ts).
export function typicalTimes(landed: Ticket[]): Typical {
    const by: Record<string, number[]> = {}
    // oldest landing first, so the newest are the last ones of `all`
    for (const t of [...landed].sort((a, b) => (Date.parse(a.landedAt ?? '') || 0) - (Date.parse(b.landedAt ?? '') || 0)))
        if (t.started && t.branch) {
            const from = Date.parse(t.started)
            const built = builtAt(t)
            if (built > from) (by[bucket(t.mode)] ??= []).push(workedIn(from, built, idleSpans(t.branch, Date.now(), t.session)))
        }
    const out: Typical = {}
    for (const [m, xs] of Object.entries(by)) if (xs.length >= 3) out[m] = { ms: median(xs), n: xs.length, all: xs }
    return out
}

// expected total length of a ticket already `spent` ms in: the median of the landed tickets that ran
// at least that long (the lower one of an even count), so a ticket past the usual time still gets an
// estimate from the tickets that ran long too. null when it has outrun every landed ticket.
export function expectedMs(typ: Typical[string] | undefined, spent: number): number | null {
    if (!typ) return null
    const longer = typ.all.filter(x => x > spent).sort((a, b) => a - b)
    return longer.length ? longer[Math.floor((longer.length - 1) / 2)] : null
}

/** Tickets landed per hour the computer was on, over the last day, to one decimal. null with under an hour on. */
export function landedPerHour(landed: Ticket[], now: number, spans = awaySpans()): number | null {
    const from = now - 24 * 3_600_000
    const hours = workedIn(from, now, spans) / 3_600_000
    const n = landed.filter(t => t.landedAt && Date.parse(t.landedAt) > from).length
    return hours < 1 ? null : Math.round((10 * n) / hours) / 10
}

// a ticket's turns: each stretch it worked before coming back to the user, from its start or the end of a
// wait (tk working) to the next wait (tk waits or a pause) or its landing; only time the Mac was on counts
function turnsOf(t: Ticket, now: number, spans: Span[]): { ticket: string; end: number; ms: number }[] {
    if (!t.started || !t.branch) return []
    const text = runFile(t.branch)
    const waits = waitsIn(text, now).sort((a, b) => a[0] - b[0])
    const out: { ticket: string; end: number; ms: number }[] = []
    let from = Date.parse(t.started)
    for (const [a, b] of waits) {
        if (a > from) out.push({ ticket: t.ticket, end: a, ms: workedIn(from, a, spans) })
        from = Math.max(from, b)
    }
    const landed = t.landedAt ? Date.parse(t.landedAt) : NaN
    if (landed > from) out.push({ ticket: t.ticket, end: landed, ms: workedIn(from, landed, spans) })
    return out
}

// the turn that ended last, and the mean minutes of the turns that ended in the last day
export function turnTimes(tickets: Ticket[], now: number, spans = awaySpans()): { last: { ticket: string; minutes: number }; average: number } | null {
    const turns = tickets.flatMap(t => turnsOf(t, now, spans)).filter(x => x.end > now - 24 * 3_600_000 && x.end <= now)
    if (!turns.length) return null
    const last = turns.reduce((a, b) => (b.end > a.end ? b : a))
    return { last: { ticket: last.ticket, minutes: Math.round(last.ms / 60_000) }, average: Math.round(turns.reduce((a, b) => a + b.ms, 0) / turns.length / 60_000) }
}

const runFile = (branch: string) => {
    try {
        return readFileSync(join(REPO, '.claude/bust', `${branch}.md`), 'utf8')
    } catch {
        return ''
    }
}

// a ticket whose build is done wrote `execute-finished:` into its run file (tk built); a later
// `working-again:` (tk working) means the user sent it back
export function runFinished(branch: string): boolean {
    return finishedAt(branch) > Number(runFile(branch).match(/^working-again: (\d+)/m)?.[1] ?? 0) * 1000
}

/** When the branch's run reached its Finish step, 0 when it has not. */
export const finishedAt = (branch: string) => Number(runFile(branch).match(/^execute-finished: (\d+)/m)?.[1] ?? 0) * 1000

let tips: Map<string, number> | null = null
/** When each cloud ticket's reported tip was committed (.claude/coord/cloud, written by cloud.ts take). */
function tipTimes(): Map<string, number> {
    if (tips) return tips
    tips = new Map()
    const dir = join(REPO, '.claude/coord/cloud')
    const tipOf = new Map<string, string>()
    for (const f of existsSync(dir) ? readdirSync(dir).filter(x => /^[A-Z]+\d+\.json$/.test(x)) : [])
        try {
            const { tip } = JSON.parse(readFileSync(join(dir, f), 'utf8')) as { tip?: string }
            if (tip) tipOf.set(f.slice(0, -5), tip)
        } catch {
            // a half-written file has no time to give
        }
    if (!tipOf.size) return tips
    const r = spawnSync('git', ['-C', REPO, 'log', '--no-walk', '--ignore-missing', '--format=%H %ct', ...tipOf.values()], { encoding: 'utf8', timeout: 20000 })
    const at = new Map((r.stdout ?? '').split('\n').filter(Boolean).map(l => l.split(' ') as [string, string]))
    for (const [t, tip] of tipOf) if (at.has(tip)) tips.set(t, Number(at.get(tip)) * 1000)
    return tips
}

/** When a landed ticket was built. A cloud ticket's report reaches this machine only once it is awake, so its last
 *  commit counts where that is earlier. */
export function builtAt(t: Ticket): number {
    const reported = t.branch ? finishedAt(t.branch) : 0
    const commit = isCloud(t.session) ? (tipTimes().get(t.ticket) ?? 0) : 0
    return commit > Date.parse(t.started ?? '') ? Math.min(reported, commit) : reported
}

/** The times a run file says its ticket waited for the user: each `waited:` line (tk working), and a wait
 *  still open. */
export const waitsIn = (text: string, now: number): Span[] => [
    ...[...text.matchAll(/^waited: (\d+) (\d+)$/gm)].map(m => [Number(m[1]) * 1000, Number(m[2]) * 1000] as Span),
    ...[...text.matchAll(/^(?:waits-for-user|paused): (\d+) /gm)].map(m => [Number(m[1]) * 1000, now] as Span),
]

/** A session's transcript and its subagents' transcripts, [] when none is found. */
export function transcriptsOf(id: string): string[] {
    const root = join(homedir(), '.claude/projects')
    const slug = REPO.replace(/[/.]/g, '-')
    if (!existsSync(root)) return []
    for (const d of readdirSync(root).filter(x => x.startsWith(slug))) {
        const f = join(root, d, `${id}.jsonl`)
        if (!existsSync(f)) continue
        const sub = join(root, d, id, 'subagents')
        return [f, ...(existsSync(sub) ? readdirSync(sub).filter(x => x.endsWith('.jsonl')).map(x => join(sub, x)) : [])]
    }
    return []
}

/** When a transcript's session was working: from each message that starts a turn (a user message that is
 *  not a tool result) to the last entry before the next one. A tool call that runs long (a test run)
 *  counts as work; the time between a turn's end and the next message does not. */
export function turnsIn(lines: string[]): Span[] {
    const out: Span[] = []
    for (const l of lines) {
        const at = Date.parse(l.match(/"timestamp":"([^"]+)"/)?.[1] ?? '') || 0
        if (!at) continue
        const head = l.slice(0, 400)
        // a message put in the session's queue starts a turn too: it is logged just before the user entry it
        // becomes, and would otherwise stretch the turn before it across the idle time
        const starts = (/"type":"user"/.test(head) && !l.includes('"tool_result"')) || /"type":"queue-operation"/.test(head)
        if (starts || !out.length) out.push([at, at])
        else out[out.length - 1][1] = Math.max(out[out.length - 1][1], at)
    }
    return out
}

const TURNS_CACHE = join(homedir(), '.cache/roadmap-turns-2')
/** turnsIn over a session's transcripts, cached by file size: a landed ticket's transcript is read once. */
export function turnSpans(id: string): Span[] {
    return merge(
        transcriptsOf(id).flatMap(f => {
            const size = statSync(f).size
            const cache = join(TURNS_CACHE, f.replace(/[/.]/g, '_') + '.json')
            try {
                const c = JSON.parse(readFileSync(cache, 'utf8')) as { size: number; spans: Span[] }
                if (c.size === size) return c.spans
            } catch {}
            const spans = turnsIn(readFileSync(f, 'utf8').split('\n'))
            try {
                mkdirSync(TURNS_CACHE, { recursive: true })
                writeFileSync(cache, JSON.stringify({ size, spans }))
            } catch {}
            return spans
        }),
    )
}

/** Wait spans with the session's own working time cut out: a resumed session that never ran tk working
 *  left its wait open over the work it did. */
export function lessWork(waits: Span[], work: Span[]): Span[] {
    const out: Span[] = []
    for (const [a, b] of merge(waits)) {
        let from = a
        for (const [s, e] of work) {
            if (e <= from || s >= b) continue
            if (s > from) out.push([from, s])
            from = Math.max(from, e)
        }
        if (from < b) out.push([from, b])
    }
    return out
}

/** The computer's away time that kept a landed ticket from going on: all of it for one built here, and for a cloud
 *  ticket only what came after it was built, when it waited for this machine to land it. */
export function awayOf(t: Ticket): Span[] {
    if (!isCloud(t.session)) return awaySpans()
    return spansAfter(awaySpans(), builtAt(t))
}

export const spansAfter = (spans: Span[], from: number): Span[] =>
    spans.flatMap(([s, e]) => (e > from ? [[Math.max(s, from), e] as Span] : []))

/** When no work on this branch could happen: the computer away, or the ticket waiting for the user while
 *  its session did nothing. A cloud ticket is built whether the computer is on or not. */
export const idleSpans = (branch: string | undefined, now = Date.now(), session?: string) => {
    const waits = branch ? waitsIn(runFile(branch), now) : []
    const id = sid(session)
    return merge([...(isCloud(session) ? [] : awaySpans()), ...(waits.length && id ? lessWork(waits, turnSpans(id)) : waits)])
}

/** What an in-progress ticket needs from the user now (tk waits), or null. */
export const waitsFor = (branch: string) => runFile(branch).match(/^waits-for-user: \d+ (.*)$/m)?.[1].trim() ?? null

/** When a transcript's session last read a message the user wrote in the project chat (a relay that cites
 *  them), 0 when it has none. A message that came mid-step is logged with the time it arrived but only once
 *  it is read, so the line before it counts too. */
export function userSpokeIn(lines: string[]): number {
    let last = 0
    let before = 0
    for (const l of lines) {
        const at = Date.parse(l.match(/"timestamp":"([^"]+)"/)?.[1] ?? '') || 0
        const cites = /<cited id=\\+"[^>]*author=\\+"user\\+"/.test(l)
        if (cites && /^\{[^\n]*"type":"(user|queued_command)"/.test(l) && !l.includes('"type":"tool_result"')) last = Math.max(last, at, before)
        if (at) before = Math.max(before, at)
    }
    return last
}

const TAIL = 8 * 1024 * 1024
function userSpoke(session: string): number {
    const root = join(homedir(), '.claude/projects')
    const slug = REPO.replace(/[/.]/g, '-')
    for (const d of readdirSync(root).filter(x => x.startsWith(slug))) {
        let fd: number
        try {
            fd = openSync(join(root, d, `${session}.jsonl`), 'r')
        } catch {
            continue
        }
        const size = fstatSync(fd).size
        const buf = Buffer.alloc(Math.min(size, TAIL))
        readSync(fd, buf, 0, buf.length, size - buf.length)
        closeSync(fd)
        return userSpokeIn(buf.toString('utf8').split('\n'))
    }
    return 0
}

/** The user answered a waiting ticket and its session has not said so (tk working): it read a message of
 *  theirs after its last tk waits. Asking again (tk waits) puts it back. */
export function answered(t: Ticket): boolean {
    const id = sid(t.session)
    if (!id || !t.branch) return false
    const asked = runFile(t.branch).match(/^waits-set: (\d+)$/m)?.[1]
    return !!asked && userSpoke(id) > Number(asked) * 1000
}

/** The user's answer is being worked on: the ticket's session read it and is still open. A session that closed
 *  with its question still marked waits for the user, whatever it read before. */
export const onAnswer = (t: Ticket, agents: Pick<Agent, 'sessionId'>[], said: (t: Ticket) => boolean = answered): boolean => {
    const id = sid(t.session)
    return !!id && agents.some(a => a.sessionId === id) && said(t)
}

/** What a paused ticket is paused until (tk pause), or null. */
/** When the branch's pause began, in ms, or null. */
export const pausedAt = (branch: string) => {
    const s = runFile(branch).match(/^paused: (\d+) /m)?.[1]
    return s ? Number(s) * 1000 : null
}
export const pausedUntil = (branch: string) => runFile(branch).match(/^paused: \d+ (.*)$/m)?.[1].trim() ?? null

export type TryLink = { url: string; label: string }

/** The links a waiting ticket asks the user to open: each `try-link: <url> [<words>]` line (tk waits --link).
 *  Without words the label is the story's own name, or the address. */
export const linksIn = (text: string): TryLink[] =>
    [...text.matchAll(/^try-link: (https?:\/\/\S+)(?: (.+))?$/gm)].map(m => ({
        url: m[1],
        label: m[2]?.trim() || m[1].match(/path=\/story\/[^&]*--([^&]+)/)?.[1].replaceAll('-', ' ') || new URL(m[1]).host,
    }))
export const linksFor = (branch: string) => linksIn(runFile(branch))
/** Where `tk ask --link` keeps the links of a queued ticket's question: it has no branch or run file yet. */
export const askLinksPath = (ticket: string) => join(REPO, '.claude/bust/asks', `${ticket}.md`)
export const askLinks = (ticket: string) => {
    const p = askLinksPath(ticket)
    return existsSync(p) ? linksIn(readFileSync(p, 'utf8')) : []
}

// the session's own estimate of when the ticket is built: `eta: <epoch> <iso> <what is left>`, moved
// later by the time the computer was away since it was written (`eta-set:`, else the file's last change)
export function ownEta(branch: string): { at: number; what: string } | null {
    const text = runFile(branch)
    const m = text.match(/^eta: (\d+)\s+\S+\s*(.*)$/m)
    if (!m) return null
    // an `eta:` written by hand after `tk eta` leaves an `eta-set:` that names another estimate
    const set = text.match(new RegExp(`^eta-set: (\\d+) ${m[1]}$`, 'm'))?.[1]
    const written = set ? Number(set) * 1000 : statSync(join(REPO, '.claude/bust', `${branch}.md`)).mtimeMs
    return { at: Number(m[1]) * 1000 + awayIn(written, Date.now()), what: m[2].trim() }
}

export const sid = (session?: string) => session?.match(/\[([0-9a-f-]{8,})\]\s*$/)?.[1]
/** A ticket built in a cloud thread: its claim is `cloud [<thread id>]`, and no session on this machine holds it. */
export const isCloud = (session?: string) => /^cloud \[cmsg_\w+\]$/.test(session ?? '')
export function roadmapSessionId(): string | null {
    const r = spawnSync('cat', [join(REPO, '.claude/coord/roadmap-session.json')], { encoding: 'utf8' })
    try {
        return JSON.parse(r.stdout).sessionId ?? null
    } catch {
        return null
    }
}

/** The queued tickets by column. */
export function splitQueued(queued: Ticket[]) {
    const at = (s: Queued) => queued.filter(t => t.state === s)
    return { ready: at('ready'), waiting: at('waiting'), asks: at('question'), backBurner: at('back burner') }
}

/** What a waiting ticket waits for, short: the ticket being built, else the first clause of its reason. */
export const waitsOn = (t: Ticket) => (t.reason ? short(t.reason) : t.after ? `after ${t.after}` : '')
export const short = (reason = '') => reason.split(/ ?[;(]/)[0]

export const queueSlots = (mq: Mq | null) =>
    new Map((mq ? [...(mq.merging ? [mq.merging] : []), ...mq.queued] : []).map(s => [s.branch, s]))

/** When a ticket started, as if the computer had never been away and the user never kept it waiting: now
 *  minus the time worked. */
export const startOf = (t: Ticket, now: number) => (t.started ? now - workedIn(Date.parse(t.started), now, idleSpans(t.branch, now, t.session)) : null)

/** Where one claimed ticket stands. `at` is when it is expected to be built, or to land for `queue`. */
export type Progress =
    | { kind: 'queue'; at: number }
    | { kind: 'built'; needs: string | null } // waits for the user: what it said it needs, else to be tried
    | { kind: 'paused'; until: string } // its session stopped on purpose and goes on by itself
    | { kind: 'again' } // the user answered or asked for changes, no new estimate yet
    | { kind: 'followups' } // built, its session is still working
    | { kind: 'own'; startedAt: number | null; at: number; what: string } // its session's own estimate, at most the usual
    | { kind: 'usual'; startedAt: number; at: number | null; known: boolean } // from landed tickets; null: outran them all
    | { kind: 'unknown' } // no start time recorded

/** A session's own estimate, or the landed tickets' where that is earlier: sessions guess long. Measured
 *  2026-12-14 on 11 estimates from 6 landed tickets: off by 22m on average alone, by 15m with this. */
export const earlier = (own: number, usual: number | null) => (usual === null ? own : Math.min(own, usual))

export function progressOf(t: Ticket, slots: Map<string, Slot>, agents: Agent[], typical: Typical, now: number): Progress {
    const slot = t.branch ? slots.get(t.branch) : undefined
    if (slot) return slot.held ? { kind: 'paused', until: 'RESUME' } : { kind: 'queue', at: slot.endsAt }
    // the ticket's own word first: its session can be busy (slow tests, a timer) while it waits
    const until = t.branch ? pausedUntil(t.branch) : null
    const needs = t.branch ? waitsFor(t.branch) : null
    const back = !!needs && onAnswer(t, agents)
    // a question to the user stays open while the ticket is paused
    if (until && (!needs || back)) return { kind: 'paused', until }
    if (back) return { kind: 'again' }
    if (needs) return { kind: 'built', needs }
    const id = sid(t.session)
    const a = id ? agents.find(x => x.sessionId === id) : undefined
    if (t.branch && runFinished(t.branch)) return a?.status === 'busy' ? { kind: 'followups' } : { kind: 'built', needs: null }
    // a session stopped on a permission prompt cannot say so itself, and works on nothing until it is answered
    if (a?.status === 'waiting' && a.waitingFor === 'permission prompt')
        return { kind: 'built', needs: 'answer the permission prompt in its session' }
    // `startedAt` is moved later by the time away, so now minus it is the time worked
    const startedAt = startOf(t, now)
    const typ = typical[bucket(t.mode)]
    const total = startedAt === null ? null : expectedMs(typ, now - startedAt)
    const usual = startedAt !== null && total ? startedAt + total : null
    const own = t.branch ? ownEta(t.branch) : null
    if (own) return { kind: 'own', startedAt, ...own, at: earlier(own.at, usual) }
    if (startedAt === null) return { kind: 'unknown' }
    return { kind: 'usual', startedAt, at: usual, known: !!typ }
}

/**
 * When everything being built is landed and pushed: each ticket joins the queue when its estimate says
 * it finishes (now, when it is past the usual or already built), merges one at a time after what is
 * queued, and one push follows the last merge. Null with nothing being built.
 */
export function allDone(running: Ticket[], mq: Mq, agents: Agent[], typical: Typical, now: number) {
    if (!running.length) return null
    const slots = queueSlots(mq)
    const finishes: number[] = []
    const unknown: string[] = []
    let late = false
    for (const r of running) {
        const p = progressOf(r, slots, agents, typical, now)
        if (p.kind === 'queue') continue
        if (p.kind === 'unknown' || p.kind === 'again' || p.kind === 'paused' || (p.kind === 'usual' && !p.known)) unknown.push(r.ticket)
        else if (p.kind === 'built' || p.kind === 'followups') {
            // nobody can say when the user answers, so the end is a lower bound
            if (p.kind === 'built') late = true
            finishes.push(now)
        }
        else {
            if (p.at === null || p.at < now) late = true
            finishes.push(Math.max(now, p.at ?? now))
        }
    }
    let t = mq.queueDoneAt ?? (mq.push ? mq.push.endsAt : now)
    for (const f of finishes.sort((a, b) => a - b)) t = Math.max(t, f) + mq.mergeMs
    const merges = finishes.length || mq.queued.length || mq.merging
    return { at: merges ? t + mq.pushMs : t, late, unknown }
}

// ---- the computer
export { freeMemory } from './machine.ts'

/** Activity Monitor's "Memory Used": app memory, wired and compressed. */
function usedMemory(): number {
    const out = spawnSync('vm_stat', { encoding: 'utf8' }).stdout ?? ''
    const num = (re: RegExp) => {
        const m = out.match(re)
        if (!m) throw new Error(`cannot read memory use (vm_stat has no ${re.source})`)
        return Number(m[1])
    }
    const pages =
        num(/Anonymous pages:\s+(\d+)/) - num(/Pages purgeable:\s+(\d+)/) + num(/Pages wired down:\s+(\d+)/) + num(/Pages occupied by compressor:\s+(\d+)/)
    return pages * num(/page size of (\d+) bytes/)
}

export const cpuTimes = () =>
    cpus().reduce(
        (s, c) => {
            const all = Object.values(c.times).reduce((a, b) => a + b, 0)
            return { busy: s.busy + all - c.times.idle, all: s.all + all }
        },
        { busy: 0, all: 0 },
    )
let lastCpu: ReturnType<typeof cpuTimes> | null = null

export type Machine = { cpu: number; load: number; cores: number; memUsed: number; memTotal: number; diskFree: number; diskTotal: number }

/** CPU in use since the last call (over half a second on the first), the 1-minute load, memory, and the repo's disk. Shares are 0 to 1, sizes bytes. */
export function readMachine(): Machine | null {
    try {
        if (!lastCpu) {
            lastCpu = cpuTimes()
            Bun.sleepSync(500)
        }
        const t = cpuTimes()
        const cpu = t.all > lastCpu.all ? (t.busy - lastCpu.busy) / (t.all - lastCpu.all) : 0
        lastCpu = t
        const d = statfsSync(REPO)
        return { cpu, load: loadavg()[0], cores: cpus().length, memUsed: usedMemory(), memTotal: totalmem(), diskFree: d.bavail * d.bsize, diskTotal: d.blocks * d.bsize }
    } catch {
        return null
    }
}

/** Test runs that may share the lock: the project's `testLock` variable, else the DEFAULT_SLOTS its lock
 *  script on main declares (measured where test throughput stops rising), else 1 for a lock that runs one at a time. */
export function testSlots(): number {
    const lock = PROJECT?.testLock
    if (!lock) return 1
    const env = Number(lock.slotsEnv ? process.env[lock.slotsEnv] : NaN)
    if (env >= 1) return Math.floor(env)
    const src = spawnSync('git', ['-C', REPO, 'show', `main:${lock.script}`], { encoding: 'utf8' }).stdout ?? ''
    // a lock that does not share (no members/ list) runs one at a time
    if (!src.includes('members')) return 1
    // measured: how many average runs fit in the machine's cores, from the cores each recent run kept busy
    try {
        const runs = readFileSync(join(REPO, '.claude/coord/test-lock-history.jsonl'), 'utf8')
            .split('\n')
            .flatMap(l => {
                try {
                    const h = l ? JSON.parse(l) : null
                    return h?.cpuMs && h?.heldMs > 10_000 ? [h.cpuMs / h.heldMs] : []
                } catch {
                    return []
                }
            })
            .slice(-20)
        if (runs.length >= 5) {
            const perRun = [...runs].sort((a, b) => a - b)[Math.floor(runs.length / 2)]
            if (perRun > 0) return Math.max(1, Math.floor(cpus().length / perRun))
        }
    } catch {}
    const n = Number(src.match(/export const DEFAULT_SLOTS = (\d+)/)?.[1])
    return n >= 1 ? n : 2
}
