#!/usr/bin/env bun
// mq: the merge queue the roadmap session works down, plus the time estimates every session prints.
//
// State lives in the repo's MAIN checkout (resolved from any worktree via git's common dir):
//   .claude/coord/merge-queue.json     the queue, the running merge and push, pause state
//   .claude/coord/merge-history.jsonl  one line per finished merge or push, for the estimates
//
// The estimates also read the repo's machine-wide test lock (the project's `testLock`), in the
// same folder: `test.lock/owner` (the holder and `at=` when it took the lock), `test.lock.waiting/`
// (the runs waiting for it) and `test-lock-history.jsonl` (how long each label held it). A merge or
// push waits behind other checkouts' test runs, so their expected remaining time is added before it.
//
// usage: bun mq.ts <command> [args]
//   claim --session-id ID          this session ($CLAUDE_CODE_SESSION_ID) is the roadmap session; refuses
//                                  while another recorded one is live, unless that one ran handover
//   handover --session-id ID       the roadmap session hands over: who answers "handing over" until the next claim
//   who                            the roadmap session's current name, looked up by its session id: the
//                                  SendMessage `to` (exit 1 when none is running)
//   engineer [--session-id ID]     the workflow engineer's current name, looked up by its session id: the SendMessage
//                                  `to` for a workflow fault or an `improved:` line, from any project (exit 1 when
//                                  none is running); with an id, records that session as the engineer
//   add --branch B --worktree P --from "NAME [REF]" --session-id ID --report-file F [--priority]
//                                  queue a branch; --priority, or a branch that failed, goes to the front
//   status [--branch B]            queue + ETAs (B: that branch's lines)
//   unfinished                     exit 0 + summary when saved work exists (a landed branch whose Roadmap
//                                  work is pending counts), exit 1 when there is none
//   show B                         print B's finish report and sender
//   sender B                       the SendMessage `to` for B's sender now, looked up by its session id
//   start B [--with C,D]           B is merging now, C and D in the same landing: one gate, then done for each
//   done B --sha SHA               B landed on main. A final landing keeps B as `landed` (report, sha,
//                                  ticket) until `roadmapped`, and prints the `tk land` line for B's
//                                  Roadmap ticket plus the `roadmapped` line to run after it
//   notified B                     B's sender has been sent its landed message (roadmapped and
//                                  push-start refuse while a landed branch's sender is untold)
//   roadmapped B                   B's Roadmap work (tk land, any TICKET add) is done: remove the landed entry
//   ticket B T<n>                  B builds Roadmap ticket T<n> (recorded before or after B is queued)
//   fail B --reason TEXT [--log P] B's merge stopped; it waits for its sender's fix
//   requeue B [--front]            put B back in the queue (--front: as priority)
//   remove B                       drop B without merging (also removes a landed entry)
//   push-start --sha SHA           a push of main began
//   push-end ok|fail|cancel        that push exited (fail: main is being fixed)
//   fixed                          the failed push's fix is committed on main
//   push-decision                  a branch arrived mid-push: finish or cancel
//   pause --told "A [r1]" ...      STOP: freeze the queue, remember who was told to pause
//   allow <branch|T<n>>            during a STOP: this branch, picked by the user, merges
//   resume                         RESUME: unfreeze; prints the sessions to tell
//   override                       archive the saved state and start an empty queue
//   history                        the recorded durations
import { spawnSync } from 'node:child_process'
import {
    appendFileSync,
    copyFileSync,
    existsSync,
    mkdirSync,
    readdirSync,
    readFileSync,
    renameSync,
    writeFileSync,
} from 'node:fs'
import { cpus } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { helpIfAsked } from './help.ts'
import { withFileLock } from './lock.ts'
import { findProject } from './project.ts'

helpIfAsked(import.meta.path)

type Entry = {
    branch: string
    worktree: string
    from: string
    // The sender's session id: `mq sender` turns it into the name it answers to now.
    fromSession?: string
    report: string
    addedAt: number
    // `landed`: on main, waiting for its Roadmap work (tk land, TICKET add) and `mq roadmapped`. It is
    // not queued or merging, so it never counts in an ETA, the status line, "to land" or a push decision.
    state: 'queued' | 'merging' | 'failed' | 'landed'
    sha?: string
    ticket?: string
    landedAt?: number
    // The sender has been sent its `merge queue: <branch> landed` message (`mq notified`). A landed
    // entry without it blocks `roadmapped` and `push-start`, so a landing is never left untold.
    notified?: boolean
    priority?: boolean
    startedAt?: number
    reason?: string
    log?: string
    fails?: number
    // The pre-collapse merge commit and the live gate log, so a compacted or new session can pick
    // the merge up where it stopped.
    m?: string
    gateLog?: string
    // The sender committed again while this branch was merging: land it again after this merge.
    moved?: boolean
    // The branches tested and landed together with this one (land.ts, a group). They stay queued here until each is done.
    with?: string[]
}
type Push = { sha: string; startedAt: number }
// allow: branches the user picked to run during the STOP; they merge and main pushes, the rest wait
type Pause = { since: number; told: string[]; allow?: string[] }
// Roadmap ticket per branch, keyed by branch: a ticket reports its branch when it starts, long before
// its branch is queued, so this lives beside the entries rather than on one.
type Queue = {
    entries: Entry[]
    push: Push | null
    fixingMain: number | null
    paused: Pause | null
    tickets: Record<string, string>
}
type HistoryLine = {
    kind: 'merge' | 'push'
    branch?: string
    startedAt: number
    endedAt: number
    ms: number
    outcome: 'ok' | 'fail' | 'cancel'
}

const MIN = 60_000
const DEFAULT_MERGE_MS = 6 * MIN
const DEFAULT_PUSH_MS = 12 * MIN
// A push this far along (share of its estimate) or this close to done is finished, not cancelled.
const FINISH_SHARE = 0.75
const FINISH_LEFT_MS = 2 * MIN
// A test-lock label with fewer than 2 recorded holds is expected to hold it this long.
const DEFAULT_HOLD_MS = 3 * MIN
// The project (project.ts) gives the pre-push test run's lock label and whether main is pushed at
// all; mq works without one, as a plain queue on the defaults.
const PROJECT = findProject()
const PUSH_LABEL = PROJECT ? PROJECT.pushTestLabel : null
const PUSHES = PROJECT ? PROJECT.push : true

// Thrown, not exited, so `withLock`'s `finally` always removes the lock; caught once at the bottom.
class MqError extends Error {}

function die(msg: string): never {
    throw new MqError(msg)
}

function mainCheckout(): string {
    const r = spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' })
    if (r.status !== 0) die('not inside a git repository')
    return dirname(r.stdout.trim())
}

const coord = join(mainCheckout(), '.claude', 'coord')
const queueFile = join(coord, 'merge-queue.json')
const historyFile = join(coord, 'merge-history.jsonl')
const lockFile = join(coord, 'merge-queue.lock')
const mainDir = dirname(dirname(coord))
const testLock = join(coord, 'test.lock')
const testLockHistory = join(coord, 'test-lock-history.jsonl')
// The roadmap session is recorded by session id, never by name: a session renames itself, while
// `claude agents --json` maps a live session id to its current name at the moment of sending.
const roadmapFile = join(coord, 'roadmap-session.json')

type Agent = { pid?: number; sessionId?: string; name?: string; status?: string; cwd?: string }

function agents(): Agent[] {
    const home = process.env.HOME ?? ''
    for (const bin of [join(home, '.local/bin/claude'), 'claude']) {
        const r = spawnSync(bin, ['agents', '--json'], { encoding: 'utf8' })
        if (r.status === 0) return JSON.parse(r.stdout) as Agent[]
    }
    die('`claude agents --json` failed: cannot see the live sessions')
}

function roadmapSession(): { sessionId: string; claimedAt: number; handover?: number } | null {
    return existsSync(roadmapFile) ? JSON.parse(readFileSync(roadmapFile, 'utf8')) : null
}

const withLock = <T>(fn: () => T): T => withFileLock(lockFile, die, fn)

function empty(): Queue {
    return { entries: [], push: null, fixingMain: null, paused: null, tickets: {} }
}

function load(): Queue {
    if (!existsSync(queueFile)) return empty()
    return { ...empty(), ...JSON.parse(readFileSync(queueFile, 'utf8')) }
}

function save(q: Queue) {
    // Priority entries first, each group in arrival order; the merging entry leads.
    const rank = (e: Entry) => (e.state === 'merging' ? 0 : e.state === 'landed' ? 3 : e.priority ? 1 : 2)
    q.entries = q.entries
        .map((e, i) => ({ e, i }))
        .sort((a, b) => rank(a.e) - rank(b.e) || a.i - b.i)
        .map(x => x.e)
    mkdirSync(coord, { recursive: true })
    const tmp = `${queueFile}.${process.pid}.tmp`
    writeFileSync(tmp, JSON.stringify(q, null, 2) + '\n')
    renameSync(tmp, queueFile)
    writeLine(q)
}

function aheadOfOrigin(): number {
    const r = spawnSync('git', ['-C', dirname(dirname(coord)), 'rev-list', '--count', 'origin/main..main'], {
        encoding: 'utf8',
    })
    return r.status === 0 ? Number(r.stdout.trim()) : 0
}

// The status line's input: `key value` lines with absolute epoch seconds, so ~/.claude/statusline.sh
// formats them with shell arithmetic and never runs bun. Rewritten on every queue change.
function writeLine(q: Queue) {
    const now = Date.now()
    const pl = plan(q, now)
    const s = (t: number) => Math.round(t / 1000)
    const ahead = aheadOfOrigin()
    const n = pl.queued.length + (pl.merging ? 1 : 0)
    const pushNext = !n && !q.push && !q.fixingMain && ahead > 0
    const pushEnd = pl.pushDoneAt ?? (pushNext ? now + estimate('push').ms : 0)
    const out = [
        `paused ${q.paused ? 1 : 0}`,
        `fixing ${q.fixingMain ? 1 : 0}`,
        `n ${n}`,
        `failed ${pl.failed.length}`,
        `merging ${pl.merging?.e.branch ?? '-'}`,
        `merging_end ${pl.merging ? s(pl.merging.endsAt) : 0}`,
        `queue_end ${n ? s(pl.queueDoneAt) : 0}`,
        `push_running ${q.push ? 1 : 0}`,
        `push_next ${pushNext ? 1 : 0}`,
        `push_end ${pushEnd ? s(pushEnd) : 0}`,
        ...[...(pl.merging ? [pl.merging] : []), ...pl.queued].flatMap((x, i) => [
            `eta ${x.e.branch} ${s(x.endsAt)}`,
            `pos ${x.e.branch} ${i + 1}`,
        ]),
    ]
    const file = join(coord, 'merge-queue.line')
    writeFileSync(`${file}.${process.pid}.tmp`, out.join('\n') + '\n')
    renameSync(`${file}.${process.pid}.tmp`, file)
}

function history(): HistoryLine[] {
    if (!existsSync(historyFile)) return []
    return readFileSync(historyFile, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map(l => JSON.parse(l))
}

function record(h: HistoryLine) {
    appendFileSync(historyFile, JSON.stringify(h) + '\n')
}

function median(xs: number[]): number {
    const s = [...xs].sort((a, b) => a - b)
    return s[Math.floor(s.length / 2)]
}

type Estimate = { ms: number; basis: string }

function estimate(kind: 'merge' | 'push'): Estimate {
    const xs = history()
        .filter(h => h.kind === kind && h.outcome === 'ok')
        .slice(kind === 'merge' ? -10 : -5)
        .map(h => h.ms)
    if (xs.length < 2) {
        const ms = kind === 'merge' ? DEFAULT_MERGE_MS : DEFAULT_PUSH_MS
        return { ms, basis: `${kind} ${fmtDur(ms)} default (fewer than 2 recorded)` }
    }
    const ms = median(xs)
    return { ms, basis: `${kind} median ${fmtDur(ms)} of last ${xs.length}` }
}

// --- the machine-wide test lock -------------------------------------------------------------------

type LockRun = { label: string; pid: number | undefined; at: number | undefined; cwd: string }
type LockHold = { label: string; cwd: string; acquiredAt: number; releasedAt: number; heldMs: number }

/** An owner or waiter line: `<label> pid=N [since HH:MM:SS] [at=MS] <cwd>`. */
function parseLockLine(line: string): LockRun | null {
    const m = line.trim().match(/^(.*?) pid=(\d+)(?: since \S+)?(?: at=(\d+))? (.+)$/)
    if (!m) return line.trim() ? { label: 'by hand', pid: undefined, at: undefined, cwd: '' } : null
    return { label: m[1], pid: Number(m[2]), at: m[3] ? Number(m[3]) : undefined, cwd: m[4] }
}

function alive(pid: number | undefined): boolean {
    if (pid === undefined) return true
    try {
        process.kill(pid, 0)
        return true
    } catch (e) {
        return (e as NodeJS.ErrnoException).code === 'EPERM'
    }
}

function lockHolder(): LockRun | null {
    try {
        const run = parseLockLine(readFileSync(join(testLock, 'owner'), 'utf8'))
        return run && alive(run.pid) ? run : null
    } catch {
        return null
    }
}

function lockWaiters(): LockRun[] {
    let names: string[] = []
    try {
        names = readdirSync(`${testLock}.waiting`)
    } catch {
        return []
    }
    return names.flatMap(n => {
        try {
            const run = parseLockLine(readFileSync(join(`${testLock}.waiting`, n), 'utf8'))
            return run && alive(run.pid) ? [run] : []
        } catch {
            return []
        }
    })
}

function lockHolds(): LockHold[] {
    try {
        return readFileSync(testLockHistory, 'utf8')
            .split('\n')
            .filter(Boolean)
            .map(l => JSON.parse(l))
    } catch {
        return []
    }
}

/** How long a run with this label holds the lock: the median of its last 10 holds. */
function holdMs(label: string, holds = lockHolds()): number {
    const xs = holds.filter(h => h.label === label).slice(-10).map(h => h.heldMs)
    return xs.length < 2 ? DEFAULT_HOLD_MS : median(xs)
}

/** Test runs that may share the lock: as state.ts testSlots, read here from this repo's main. */
function testSlots(): number {
    const lock = PROJECT?.testLock
    if (!lock) return 1
    const env = Number(lock.slotsEnv ? process.env[lock.slotsEnv] : NaN)
    if (env >= 1) return Math.floor(env)
    const src = spawnSync('git', ['-C', mainDir, 'show', `main:${lock.script}`], { encoding: 'utf8' }).stdout ?? ''
    // a lock that does not share (no members/ list) runs one at a time
    if (!src.includes('members')) return 1
    // measured: how many average runs fit in the machine's cores, from the cores each recent run kept busy
    try {
        const runs = readFileSync(join(mainDir, '.claude/coord/test-lock-history.jsonl'), 'utf8')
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

/** A run from the main checkout or the landing folder is the roadmap session's own push or merge, already inside its estimate. */
const ours = (r: LockRun) => r.cwd === mainDir || r.cwd === join(mainDir, '.claude/worktrees/landing')

/** Expected time before the roadmap session's next test run gets the lock: what other checkouts' holder has
 *  left, plus every other checkout's waiter. */
function foreignLockMs(now: number): { ms: number; why: string } {
    const holds = lockHolds()
    const h = lockHolder()
    let ms = 0
    const parts: string[] = []
    // a lock shared by several runs (test.lock/members/) has a free place: the next run joins at once
    let sharing = 0
    try {
        sharing = readdirSync(join(testLock, 'members')).filter(n => alive(Number(n))).length
    } catch {}
    if (h && !ours(h) && sharing && sharing < testSlots()) parts.push(`${sharing} of ${testSlots()} test runs sharing the lock, a place free`)
    else if (h && !ours(h)) {
        const left = Math.max(holdMs(h.label, holds) - (h.at ? now - h.at : 0), MIN)
        ms += left
        parts.push(`${h.label} in ${h.cwd ? h.cwd.split('/').pop() : 'a hand-made lock'} holds it, ~${fmtDur(left)} left`)
    }
    const ws = lockWaiters().filter(w => !ours(w))
    for (const w of ws) ms += holdMs(w.label, holds)
    if (ws.length) parts.push(`${ws.length} other run${ws.length === 1 ? '' : 's'} waiting`)
    return { ms, why: parts.join(', ') }
}

function fmtDur(ms: number): string {
    const m = Math.max(1, Math.round(ms / MIN))
    return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`
}

function fmtClock(t: number): string {
    const d = new Date(t)
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function at(t: number, now: number): string {
    return `~${fmtClock(t)} (in ~${fmtDur(t - now)})`
}

function arg(name: string): string | undefined {
    const i = process.argv.indexOf(`--${name}`)
    return i > 0 ? process.argv[i + 1] : undefined
}

function args(name: string): string[] {
    const i = process.argv.indexOf(`--${name}`)
    if (i < 0) return []
    const out: string[] = []
    for (const a of process.argv.slice(i + 1)) {
        if (a.startsWith('--')) break
        out.push(a)
    }
    return out
}

function need(name: string): string {
    return arg(name) ?? die(`missing --${name}`)
}

function find(q: Queue, branch: string | undefined): Entry {
    if (!branch) die('which branch?')
    return q.entries.find(e => e.branch === branch) ?? die(`${branch} is not in the queue`)
}

/** A branch that can still be merged, failed or requeued: not one already on main. */
function live(q: Queue, branch: string | undefined): Entry {
    const e = find(q, branch)
    if (e.state === 'landed')
        die(`${branch} already landed as ${e.sha ?? '?'}; mq roadmapped ${branch} once its Roadmap work is done`)
    return e
}

const landedLine = (e: Entry) =>
    `roadmap pending: ${e.branch} (${e.sha ?? '?'})${e.notified ? '' : ', sender not told it landed'}`

// A landed branch whose sender has not been sent its landed message.
const untold = (q: Queue) => q.entries.filter(e => e.state === 'landed' && !e.notified)
const tellLine = (e: Entry) =>
    `tell:    message the sender (mq sender ${e.branch}) "merge queue: ${e.branch} landed on main as ${e.sha ?? '?'}", then run bun ~/.claude/skills/roadmap/scripts/mq.ts notified ${e.branch}`

type Decision = { verdict: 'finish' | 'cancel'; leftMs: number; why: string }

// The push is judged by its test run, the part a cancel throws away: progress counts from when the
// pre-push test run (the config's pushTestLabel) took the test lock. A push still waiting for the lock has lost nothing
// yet; one whose test run already released the lock is only uploading.
function pushDecision(q: Queue, now: number): Decision | null {
    if (!q.push) return null
    const holds = lockHolds()
    const doneTests = holds.some(
        h => h.label === PUSH_LABEL && h.cwd === mainDir && h.acquiredAt >= q.push!.startedAt,
    )
    if (doneTests) return { verdict: 'finish', leftMs: MIN, why: 'its tests passed; only the upload is left' }
    const h = lockHolder()
    const testing = h && ours(h) && h.label === PUSH_LABEL && h.at !== undefined && h.at >= q.push.startedAt
    if (!testing) {
        const leftMs = Math.max(estimate('push').ms - (now - q.push.startedAt), MIN)
        return { verdict: 'cancel', leftMs, why: "its tests have not started (docs check or waiting for the test lock)" }
    }
    const pushHolds = holds.filter(x => x.label === PUSH_LABEL && x.cwd === mainDir)
    const est = pushHolds.length >= 2 ? holdMs(PUSH_LABEL, pushHolds) : estimate('push').ms
    const elapsed = now - h.at!
    const leftMs = Math.max(est - elapsed, MIN)
    const pct = Math.round((elapsed / est) * 100)
    if (elapsed / est >= FINISH_SHARE || est - elapsed <= FINISH_LEFT_MS)
        return { verdict: 'finish', leftMs, why: `${pct}% of its test run's estimate elapsed` }
    return { verdict: 'cancel', leftMs, why: `only ${pct}% of its test run's estimate elapsed` }
}

/** Whether a queued branch is part of the landing that runs now. */
const inGroup = (q: Queue, branch: string) => !!q.entries.find(e => e.state === 'merging')?.with?.includes(branch)

type Slot = { e: Entry; endsAt: number }
type Plan = {
    merging: Slot | null
    queued: Slot[]
    failed: Entry[]
    queueDoneAt: number
    pushDoneAt: number | null
    push: { endsAt: number; decision: Decision | null } | null
}

function plan(q: Queue, now: number): Plan {
    const m = estimate('merge').ms
    const p = estimate('push').ms
    let t = now
    let push: Plan['push'] = null
    const waiting = q.entries.some(e => e.state === 'queued')
    // Other checkouts' test runs come before the roadmap session's next one, unless its own run holds the lock.
    const h = lockHolder()
    const lockWait = h && ours(h) ? 0 : foreignLockMs(now).ms
    let waitUsed = false
    if (q.push) {
        const decision = waiting ? pushDecision(q, now) : null
        const endsAt = now + Math.max(p - (now - q.push.startedAt), MIN) + lockWait
        waitUsed = true
        push = { endsAt, decision }
        if (!decision || decision.verdict === 'finish') t = endsAt
    }
    let merging: Slot | null = null
    const cur = q.entries.find(e => e.state === 'merging')
    if (cur) {
        const wait = waitUsed ? 0 : lockWait
        waitUsed = true
        merging = { e: cur, endsAt: Math.max((cur.startedAt ?? now) + m, now + MIN) + wait }
        t = Math.max(t, merging.endsAt)
    }
    if (!waitUsed) t += lockWait
    const queued = q.entries
        .filter(e => e.state === 'queued')
        .map(e => {
            if (merging && inGroup(q, e.branch)) return { e, endsAt: merging.endsAt }
            t += m
            return { e, endsAt: t }
        })
    const anyMerge = !!merging || queued.length > 0
    return {
        merging,
        queued,
        failed: q.entries.filter(e => e.state === 'failed'),
        queueDoneAt: t,
        pushDoneAt: !PUSHES ? null : anyMerge ? t + p : push ? push.endsAt : null,
        push,
    }
}

// the plan as data, for the dashboard (dash.ts): every time is epoch ms, null when it does not apply
function statusJson(q: Queue) {
    const now = Date.now()
    const pl = plan(q, now)
    const ahead = spawnSync('git', ['rev-list', '--count', 'origin/main..main'], { encoding: 'utf8' })
    const slot = (x: { e: Entry; endsAt: number }) => ({
        branch: x.e.branch,
        from: x.e.from,
        ticket: x.e.ticket ?? q.tickets[x.e.branch] ?? null,
        priority: !!x.e.priority,
        startedAt: x.e.startedAt ?? null,
        endsAt: x.endsAt,
        held: !allowed(q, x.e.branch),
    })
    console.log(
        JSON.stringify({
            now,
            paused: q.paused ? q.paused.since : null,
            fixingMain: q.fixingMain,
            merging: pl.merging ? slot(pl.merging) : null,
            queued: pl.queued.map(slot),
            failed: pl.failed.map(e => ({ branch: e.branch, from: e.from, reason: e.reason ?? null })),
            landed: q.entries.filter(e => e.state === 'landed').map(e => ({ branch: e.branch, sha: e.sha ?? null })),
            push: q.push ? { startedAt: q.push.startedAt, endsAt: pl.push!.endsAt } : null,
            queueDoneAt: pl.merging || pl.queued.length ? pl.queueDoneAt : null,
            pushDoneAt: pl.pushDoneAt,
            pushMs: estimate('push').ms,
            mergeMs: estimate('merge').ms,
            aheadOfOrigin: ahead.status === 0 ? Number(ahead.stdout.trim()) : 0,
            lock: foreignLockMs(now),
        }),
    )
}

function holdLines(q: Queue): string[] {
    const out: string[] = []
    const allow = (q.paused?.allow ?? []).filter(b => b !== 'push') // `push`: an older allow form, pushes need none
    if (q.paused) out.push(`paused:  since ${fmtClock(q.paused.since)} (STOP); ${allow.length ? `only ${allow.join(', ')} lands` : 'nothing lands'} until RESUME`)
    if (q.fixingMain)
        out.push(
            `fixing:  main, since ${fmtClock(q.fixingMain)} (the push's tests failed); estimates start after the fix`,
        )
    return out
}

function printStatus(q: Queue, branch?: string) {
    const now = Date.now()
    const pl = plan(q, now)
    const lines = holdLines(q)
    const timed = !q.paused || (branch ? allowed(q, branch) : q.entries.every(e => e.state === 'landed' || e.state === 'failed' || allowed(q, e.branch)))
    const when = (t: number) => (timed ? at(t, now) : 'after RESUME')
    if (branch) {
        const all = [...(pl.merging ? [pl.merging] : []), ...pl.queued]
        const i = all.findIndex(x => x.e.branch === branch)
        const landed = q.entries.find(e => e.branch === branch && e.state === 'landed')
        if (i < 0 && landed) {
            console.log([...lines, landedLine(landed)].join('\n'))
            return
        }
        if (i < 0) die(`${branch} is not queued or merging`)
        const e = all[i].e
        const pos = e.state === 'merging' ? 'merging now' : `#${i + 1} in the queue${e.priority ? ' (priority)' : ''}`
        lines.push(`queued:  ${branch}, ${pos}`)
        if (pl.merging && pl.merging.e.branch !== branch)
            lines.push(`now:     merging ${pl.merging.e.branch}, done ${when(pl.merging.endsAt)}`)
        lines.push(`lands:   ${when(all[i].endsAt)}`)
        lines.push(`queue:   empty ${when(pl.queueDoneAt)}, ${all.length} branch${all.length === 1 ? '' : 'es'}`)
        if (pl.pushDoneAt) lines.push(`push:    ~${fmtDur(estimate('push').ms)}, main pushed ${when(pl.pushDoneAt)}`)
    } else {
        if (pl.push) {
            const d = pl.push.decision
            lines.push(
                `push:    running since ${fmtClock(q.push!.startedAt)}, done ${when(pl.push.endsAt)}` +
                    (d ? `; a branch is waiting -> ${d.verdict} (${d.why})` : ''),
            )
        }
        if (pl.merging) {
            const over = now - (pl.merging.e.startedAt! + estimate('merge').ms)
            const done = timed && over > 0 ? `overdue by ~${fmtDur(over)}` : `done ${when(pl.merging.endsAt)}`
            lines.push(`merging: ${[pl.merging.e.branch, ...(pl.merging.e.with ?? [])].join(' + ')} (since ${fmtClock(pl.merging.e.startedAt!)}), ${done}`)
        }
        // two or more that wait are one landing with one test run (the roadmap skill's loop, step 3)
        const together = pl.queued.map(x => x.e.branch).filter(b => !inGroup(q, b) && allowed(q, b)).slice(0, 4)
        if (together.length > 1 && !q.fixingMain) lines.push(`next:    one landing for ${together.length}, one test run: land.ts ${together.join(' ')}`)
        pl.queued.forEach((x, i) =>
            lines.push(
                `#${i + (pl.merging ? 2 : 1)}:      ${x.e.branch}${x.e.priority ? ' (priority)' : ''} from ${x.e.from}, lands ${when(x.endsAt)}`,
            ),
        )
        for (const f of pl.failed)
            lines.push(
                `failed:  ${f.branch} from ${f.from}: ${f.reason ?? 'no reason recorded'}; waiting for the sender's fix`,
            )
        // landed, waiting for its Roadmap work: listed, never counted
        for (const e of q.entries) if (e.state === 'landed') lines.push(landedLine(e))
        // A restart of the roadmap session kills its background tasks (once: no watcher for 56 h).
        if (spawnSync('pgrep', ['-f', 'scripts/(watch.ts|capacity.ts watch)']).status !== 0)
            lines.push('watch:   watch.ts is not running; start it again in the background (Start step 6)')
        const n = pl.queued.length + (pl.merging ? 1 : 0)
        lines.push(
            `size:    ${n} branch${n === 1 ? '' : 'es'} to land` +
                (pl.merging ? ` (1 merging, ${pl.queued.length} queued)` : '') +
                (pl.failed.length ? `, ${pl.failed.length} failed` : ''),
        )
        if (!n) {
            lines.push('queue:   empty')
            const ahead = spawnSync('git', ['rev-list', '--count', 'origin/main..main'], { encoding: 'utf8' })
            const count = ahead.status === 0 ? Number(ahead.stdout.trim()) : 0
            if (!q.push && !q.fixingMain && count > 0)
                lines.push(
                    `push:    next, ${count} commit${count === 1 ? '' : 's'}, ~${fmtDur(estimate('push').ms)}, main pushed ${at(now + estimate('push').ms, now)}`,
                )
        } else {
            lines.push(`queue:   empty ${when(pl.queueDoneAt)}`)
            if (pl.pushDoneAt)
                lines.push(`push:    ~${fmtDur(estimate('push').ms)} after that, main pushed ${when(pl.pushDoneAt)}`)
        }
    }
    const lw = foreignLockMs(now)
    if (lw.ms) lines.push(`lock:    ${lw.why}; ~${fmtDur(lw.ms)} added before the roadmap session's next test run`)
    lines.push(`basis:   ${estimate('merge').basis}; ${estimate('push').basis}`)
    console.log(lines.join('\n'))
}

/** Whether a branch may merge now: no STOP, or the user picked it to run during one. */
const allowed = (q: Queue, branch: string) => !q.paused || (q.paused.allow ?? []).includes(branch)

function blocked(q: Queue, branch?: string, push = false): string | null {
    // a STOP holds starts and landings, never the push of what already landed
    if (q.paused && !push && !(branch && allowed(q, branch)))
        return `the queue is paused (STOP); RESUME first, or \`mq allow ${branch ?? '<branch>'}\` for a ticket the user picked to run during it`
    if (q.fixingMain) return 'main is being fixed after a failed push; run `fixed` once the fix is committed'
    return null
}

const [cmd, pos] = process.argv.slice(2)
const now = Date.now()

try {
    switch (cmd) {
        case 'add': {
            const branch = need('branch')
            const report = readFileSync(resolve(need('report-file')), 'utf8')
            withLock(() => {
                const q = load()
                const old = q.entries.find(e => e.branch === branch)
                if (old && (old.state === 'merging' || (old.state === 'queued' && inGroup(q, branch)))) {
                    // The running merge took the old tip; the new commits land in a second pass.
                    old.moved = true
                    old.report = report
                    old.from = need('from')
                    old.fromSession = arg('session-id') ?? old.fromSession
                    save(q)
                    console.log(`moved:   ${branch} is merging now; its new commits land right after this merge`)
                    printStatus(q, branch)
                    return
                }
                // a landed entry of the same name is replaced and carries nothing over
                const prev = old?.state === 'landed' ? undefined : old
                q.entries = q.entries.filter(e => e.branch !== branch)
                q.entries.push({
                    branch,
                    worktree: need('worktree'),
                    from: need('from'),
                    fromSession: arg('session-id'),
                    report,
                    addedAt: now,
                    state: 'queued',
                    // A fix for a failed merge, or a sender's `--priority`, goes next, ahead of
                    // everything that was waiting.
                    priority:
                        process.argv.includes('--priority') || prev?.state === 'failed' || prev?.priority || undefined,
                    fails: prev?.fails,
                })
                save(q)
                printStatus(q, branch)
            })
            break
        }
        case 'status':
            if (process.argv.includes('--json')) statusJson(load())
            else printStatus(load(), arg('branch'))
            break
        case 'unfinished': {
            const q = load()
            // Failed entries alone wait on their senders, not on a roadmap session: nothing to resume.
            const work = q.entries.some(e => e.state !== 'failed') || q.push || q.fixingMain || q.paused
            if (!work) {
                console.log('nothing saved')
                process.exit(1)
            }
            printStatus(q)
            break
        }
        case 'show': {
            const e = find(load(), pos)
            const extra = [
                e.state === 'landed' && `landed as: ${e.sha ?? '?'}${e.ticket ? ` (ticket ${e.ticket})` : ''}`,
                e.m && `merge M: ${e.m}`,
                e.gateLog && `gate log: ${e.gateLog}`,
                e.moved && 'moved: new commits arrived during this merge',
            ].filter(Boolean)
            console.log(
                `from: ${e.from}\nworktree: ${e.worktree}\nstate: ${e.state}${e.reason ? ` (${e.reason})` : ''}\n` +
                    (extra.length ? extra.join('\n') + '\n' : '') +
                    `\n${e.report}`,
            )
            break
        }
        case 'note':
            withLock(() => {
                const q = load()
                const e = find(q, pos)
                if (arg('m')) e.m = arg('m')
                if (arg('log')) e.gateLog = resolve(arg('log')!)
                save(q)
                console.log(`noted:   ${e.branch}${e.m ? ` M=${e.m}` : ''}${e.gateLog ? ` log=${e.gateLog}` : ''}`)
            })
            break
        case 'start':
            withLock(() => {
                const q = load()
                const why = blocked(q, pos)
                if (why) die(why)
                const busy = q.entries.find(e => e.state === 'merging' && e.branch !== pos)
                if (busy) die(`${busy.branch} is still merging; done or fail it first`)
                if (q.push) die('a push is running; push-end it first')
                const e = live(q, pos)
                if (e.state === 'failed') die(`${pos} failed and waits for its sender's fix`)
                const group = (arg('with') ?? '').split(',').filter(Boolean)
                for (const b of group) {
                    const no = blocked(q, b) ?? (live(q, b).state === 'failed' ? `${b} failed and waits for its sender's fix` : null)
                    if (no) die(no)
                    delete live(q, b).moved
                }
                e.state = 'merging'
                e.startedAt = now
                for (const k of ['moved', 'm', 'gateLog', 'with'] as const) delete e[k]
                if (group.length) e.with = group
                save(q)
                printStatus(q)
            })
            break
        case 'done':
            withLock(() => {
                const q = load()
                const e = live(q, pos)
                const sha = need('sha')
                if (e.startedAt)
                    record({
                        kind: 'merge',
                        branch: e.branch,
                        startedAt: e.startedAt,
                        endedAt: now,
                        ms: now - e.startedAt,
                        outcome: 'ok',
                    })
                const final = !e.moved
                let ticket: string | undefined
                if (!final) {
                    // New commits arrived mid-merge: back to the front for a second pass.
                    e.state = 'queued'
                    e.priority = true
                    for (const k of ['moved', 'startedAt', 'm', 'gateLog', 'with'] as const) delete e[k]
                } else {
                    // A final landing keeps the entry (report, sha, ticket) until `mq roadmapped`, so a
                    // compacted or new session still finds the Roadmap work that is owed.
                    ticket = q.tickets[e.branch]
                    delete q.tickets[e.branch]
                    e.state = 'landed'
                    e.sha = sha
                    e.landedAt = now
                    if (ticket) e.ticket = ticket
                    for (const k of ['moved', 'startedAt', 'm', 'gateLog', 'with', 'priority', 'reason', 'log'] as const) delete e[k]
                }
                save(q)
                console.log(`landed:  ${e.branch} as ${sha}${final ? '' : '; its newer commits are queued next'}`)
                // Printed for every final landing, not only a branch with a recorded ticket: tk finds
                // the ticket by its branch (a missed `ticket: … started` message loses nothing) and
                // says `no ticket on <branch>` when there is none. A recorded ticket is named, so a
                // branch that took another name still lands it.
                if (final) {
                    const tk = '~/.claude/skills/roadmap/scripts/tk.ts'
                    console.log(
                        ticket
                            ? `ticket:  ${ticket}: run bun ${tk} land ${ticket} --branch ${e.branch} --sha ${sha}`
                            : `ticket:  run bun ${tk} land --branch ${e.branch} --sha ${sha}`,
                    )
                    console.log(tellLine(e))
                    console.log(
                        `then: run bun ~/.claude/skills/roadmap/scripts/mq.ts roadmapped ${e.branch} once tk land and any TICKET add are done`,
                    )
                }
                printStatus(q)
            })
            break
        case 'ticket': {
            const ticket = process.argv[4]
            if (!pos || !ticket || !/^[A-Z]{1,3}\d+$/.test(ticket)) die('usage: ticket <branch> T<n>')
            withLock(() => {
                const q = load()
                q.tickets[pos] = ticket
                save(q)
                console.log(`ticket:  ${pos} builds ${ticket}`)
            })
            break
        }
        case 'fail':
            withLock(() => {
                const q = load()
                const e = live(q, pos)
                e.state = 'failed'
                e.reason = need('reason')
                e.log = arg('log')
                e.fails = (e.fails ?? 0) + 1
                delete e.startedAt
                delete e.priority
                delete e.with
                save(q)
                console.log(`tell:    ${e.from}`)
                printStatus(q)
            })
            break
        case 'requeue':
            withLock(() => {
                const q = load()
                const e = live(q, pos)
                e.state = 'queued'
                if (process.argv.includes('--front')) e.priority = true
                for (const k of ['reason', 'startedAt', 'moved', 'm', 'gateLog', 'with'] as const) delete e[k]
                save(q)
                printStatus(q)
            })
            break
        case 'remove':
            withLock(() => {
                const q = load()
                const e = find(q, pos)
                q.entries = q.entries.filter(x => x !== e)
                delete q.tickets[e.branch]
                save(q)
                printStatus(q)
            })
            break
        case 'notified':
            withLock(() => {
                const q = load()
                const e = find(q, pos)
                if (e.state !== 'landed') die(`${pos} is ${e.state}, not landed; notified marks a landed branch (mq done first)`)
                e.notified = true
                save(q)
                console.log(`notified: ${e.branch} (${e.sha ?? '?'})`)
            })
            break
        case 'roadmapped':
            withLock(() => {
                const q = load()
                const e = find(q, pos)
                if (e.state !== 'landed')
                    die(`${pos} is ${e.state}, not landed; roadmapped only clears a branch that landed (mq done first)`)
                if (!e.notified) die(`${e.branch}'s sender was not told it landed\n${tellLine(e)}`)
                q.entries = q.entries.filter(x => x !== e)
                save(q)
                console.log(`roadmapped: ${e.branch} (${e.sha ?? '?'}) removed`)
                printStatus(q)
            })
            break
        case 'push-start':
            withLock(() => {
                const q = load()
                const why = blocked(q, undefined, true)
                if (why) die(why)
                const busy = q.entries.find(e => e.state === 'merging')
                if (busy) die(`${busy.branch} is merging; a push waits for the queue`)
                const owed = untold(q)
                if (owed.length) die(owed.map(tellLine).join('\n'))
                q.push = { sha: need('sha'), startedAt: now }
                save(q)
                printStatus(q)
            })
            break
        case 'push-end': {
            const outcome = pos as HistoryLine['outcome']
            if (!['ok', 'fail', 'cancel'].includes(outcome)) die('push-end ok|fail|cancel')
            withLock(() => {
                const q = load()
                if (!q.push) die('no push is recorded as running')
                record({ kind: 'push', startedAt: q.push.startedAt, endedAt: now, ms: now - q.push.startedAt, outcome })
                q.push = null
                if (outcome === 'fail') q.fixingMain = now
                save(q)
                printStatus(q)
            })
            break
        }
        case 'fixed':
            withLock(() => {
                const q = load()
                q.fixingMain = null
                save(q)
                printStatus(q)
            })
            break
        case 'push-decision': {
            const d = pushDecision(load(), now)
            if (!d) die('no push is recorded as running')
            console.log(`${d.verdict}: ${d.why}; ~${fmtDur(d.leftMs)} left of the push`)
            break
        }
        case 'pause':
            withLock(() => {
                const q = load()
                q.paused = {
                    since: q.paused?.since ?? now,
                    told: [...new Set([...(q.paused?.told ?? []), ...args('told')])],
                }
                save(q)
                printStatus(q)
            })
            break
        case 'allow':
            withLock(() => {
                const q = load()
                if (!q.paused) die('the queue is not paused; nothing to allow')
                const b = /^[A-Z]{1,3}\d+$/.test(pos ?? '') ? Object.entries(q.tickets).find(([, t]) => t === pos)?.[0] : pos
                if (!b) die('allow needs <branch> or a ticket the queue knows')
                q.paused.allow = [...new Set([...(q.paused.allow ?? []), b])]
                save(q)
                console.log(`allowed: ${b} merges during the STOP`)
                printStatus(q, q.entries.some(e => e.branch === b && e.state !== 'landed') ? b : undefined)
            })
            break
        case 'resume':
            withLock(() => {
                const q = load()
                const told = q.paused?.told ?? []
                q.paused = null
                save(q)
                console.log(`tell:    ${told.length ? told.join(', ') : '(nobody was told to pause)'}`)
                printStatus(q)
            })
            break
        case 'override':
            withLock(() => {
                if (existsSync(queueFile)) {
                    const stamp = new Date(now).toISOString().replace(/[:.]/g, '-')
                    const archive = join(coord, `merge-queue.${stamp}.json`)
                    copyFileSync(queueFile, archive)
                    console.log(`archived: ${archive}`)
                }
                save(empty())
                console.log('queue:   empty (overridden)')
            })
            break
        case 'claim': {
            const id = need('session-id')
            // locked: two sessions claiming at the same moment both saw no other holder
            withLock(() => {
                const live = agents()
                const me = live.find(a => a.sessionId === id)
                if (!me) die(`session ${id} is not among the live sessions (claude agents --json)`)
                const held = roadmapSession()
                const other = held && held.sessionId !== id ? live.find(a => a.sessionId === held.sessionId) : undefined
                if (other && !held?.handover) die(`another roadmap session is live: "${other.name}" (${other.sessionId}, pid ${other.pid})`)
                writeFileSync(roadmapFile, JSON.stringify({ sessionId: id, claimedAt: now }) + '\n')
                console.log(`roadmap session: "${me.name}" (${id})`)
            })
            break
        }
        case 'sender': {
            const e = find(load(), pos)
            const a = e.fromSession ? agents().find(x => x.sessionId === e.fromSession) : undefined
            if (a) console.log(`to:      ${a.name}`)
            else if (e.fromSession) die(`${e.branch}'s sender (${e.from}, ${e.fromSession}) is not running`)
            else console.log(`to:      ${e.from}  (no session id recorded; the name it was queued under)`)
            break
        }
        case 'handover': {
            const id = need('session-id')
            withLock(() => {
                const held = roadmapSession()
                if (held?.sessionId !== id) die(`session ${id} is not the roadmap session`)
                writeFileSync(roadmapFile, JSON.stringify({ ...held, handover: now }) + '\n')
                console.log('handover: the next mq claim takes over; until then mq who answers "handing over"')
            })
            break
        }
        case 'engineer': {
            const file = join(process.env.HOME ?? '', '.cache/roadmap-engineer.json')
            const id = arg('session-id')
            if (id) {
                mkdirSync(dirname(file), { recursive: true })
                writeFileSync(file, JSON.stringify({ sessionId: id }) + '\n')
            }
            const held: string | null = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).sessionId : null
            const live = agents()
            const me = live.find(a => a.sessionId === held)
            if (!me) die('no workflow engineer is running here: in a Claude project send it to the coordinator, starting "workflow fault:"; elsewhere add it to ~/.claude/workflow/engine-requests.md')
            console.log(`to:      ${me.name}`)
            console.log(`session: ${held} (pid ${me.pid}, ${me.status})`)
            if (live.filter(a => a.name === me.name).length > 1) console.log(`warning: more than one live session is named "${me.name}"; send to the ListAgents row whose cwd is ${me.cwd}`)
            break
        }
        case 'who': {
            const held = roadmapSession()
            if (held?.handover)
                die(
                    `handing over since ${new Date(held.handover).toTimeString().slice(0, 5)}: a new roadmap thread is starting; queue with mq add and send nothing, it lands the queue when it starts`,
                )
            if (!held)
                die(
                    `no roadmap session recorded in ${coord} (run from inside the repo; another cwd reads another repo's coord): ask the user to run /roadmap in the session that should land branches`,
                )
            const live = agents()
            const me = live.find(a => a.sessionId === held.sessionId)
            if (!me) die(`the roadmap session (${held.sessionId}) is not running: ask the user to run /roadmap`)
            console.log(`to:      ${me.name}`)
            console.log(`session: ${held.sessionId} (pid ${me.pid}, ${me.status})`)
            const twins = live.filter(a => a.name === me.name).length
            if (twins > 1)
                console.log(`warning: ${twins} live sessions are named "${me.name}"; send to the ListAgents row "${me.name} [<ref>]" whose cwd is ${me.cwd}`)
            break
        }
        case 'history':
            for (const h of history())
                console.log(`${fmtClock(h.startedAt)} ${h.kind} ${h.branch ?? ''} ${fmtDur(h.ms)} ${h.outcome}`)
            break
        default:
            die(
                'commands: claim who engineer sender add status unfinished show note start done notified roadmapped ticket fail requeue remove push-start push-end fixed push-decision pause allow resume override history',
            )
    }
} catch (err) {
    if (!(err instanceof MqError)) throw err
    process.stderr.write(`mq: ${err.message}\n`)
    process.exitCode = 2
}
