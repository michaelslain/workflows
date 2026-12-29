#!/usr/bin/env bun
// capacity: how many tickets are best to run at once right now, and which ones to start.
//
//   capacity.ts [--project <slug>] [--json]      the number, what limits it, the tickets it would start
//   capacity.ts start [N] --skip T<a>,T<b>        start, passing over those tickets (overnight: the ones with something to try)
//   capacity.ts start [N] [--project <slug>]     the same, then record those tickets as handed out and
//                                                print one `/ticket T<n>` line each. N: that many more on
//                                                top of what runs, whatever the limits say
//   capacity.ts forget T<n>                      a handed-out ticket whose thread never claimed it
//   capacity.ts watch                            wait, then print the same once something needs the roadmap
//                                                thread (hands nothing out: `start` does): a ticket is ready and
//                                                there is room for it, `unclaimed:` a ticket handed out 15
//                                                minutes ago is still not claimed, or `queue idle:` a branch is
//                                                queued and nothing is landing it, or `slow:` a ticket's time
//                                                looks wrong (roadmap/scripts/slow.ts). A read that fails is tried
//                                                again; it gives up after 10 in a row, or when its session ends
//
// start = the least of: tickets the memory holds, cores left / one ticket's, tickets ready, and the project's
// maxTickets when it sets one. Memory is counted for all tickets together, since they do not peak at the same
// moment; cores left are what is free now, less what the tickets already running or handed out will still take. A ticket waiting for the user's look or in the merge queue is not
// building. Where the repo's test runs take turns on one lock, its free time is a limit too. Nothing starts while the queue is paused or main is being fixed. One ticket's memory and CPU are measured: every run samples the processes working in each
// building ticket's worktrees into .claude/coord/ticket-load.jsonl.
//
// With the project's tickets built in the cloud (project.ts tickets cloud) none of this machine's limits hold a
// ticket back: every ready ticket starts, unless the project's own `maxTickets`, `usageStop` or `paceUsage` says less.
// A ticket marked `tk local` is still built here, and this machine's limits hold for it alone.
import { overlayFile } from '../../roadmap/scripts/project.ts'
import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { cpus } from 'node:os'
import { join } from 'node:path'
import { withFileLock } from '../../roadmap/scripts/lock.ts'
import { newlySlow, slowTickets } from '../../roadmap/scripts/slow.ts'
import { look, sleepWatch } from '../../roadmap/scripts/watch.ts'
import { markWatcher, watcherRuns } from '../../roadmap/scripts/watcher.ts'
import { block, stampOf } from './block.ts'
import { describe as usageWhy, type Pace, pace, readReadings, usageStop } from './usage.ts'
import { isCloud, onAnswer, testSlots, cpuTimes, freeMemory, PROJECT, REPO, median, readAgents, readMq, readTickets, pausedUntil, runFinished, sid, type Ticket, typicalTimes, waitsFor } from '../../roadmap/scripts/state.ts'

const GB = 1024 ** 3
// Until MIN_SAMPLED finished tickets are sampled: the middle of six tickets sampled 2026-12-14 (peaks
// 2.1 to 5.5 GB, averages 0.2 to 1.0 cores). Four of the six were still being built, so a peak can be higher.
const SEED = { bytes: 4.1 * GB, cores: 0.7 }
const MIN_SAMPLED = 5
const WATCH_MS = Number(process.env.CAPACITY_WATCH_MS ?? 2 * 60_000)
const MAX_FAILED_READS = 10
// the wait coordinated-roadmap/SKILL.md gives a thread to start and claim; an estimate, not measured
const UNCLAIMED_MS = 15 * 60_000

const COORD = join(REPO, '.claude/coord')
const HANDED = join(COORD, 'handed-out.json')
const LOAD = join(COORD, 'ticket-load.jsonl')
const LOCK = join(COORD, 'capacity.lock')
const TEST_RUNS = join(COORD, 'test-lock-history.jsonl')
// Measured 2026-12-14 on 612 runs: a ticket's share of the lock over the last 30 minutes predicts its share of
// the next hour best (off by 0.033 on average; 0.035 from 1 hour, 0.053 from 3).
const TEST_WINDOW_MS = 30 * 60_000
const CPU = join(COORD, 'cpu-readings.json')
const CPU_WINDOW_MS = 5 * 60_000
const CPU_MIN_MS = 60_000
const CPU_SAMPLE_MS = 10_000

type Sample = { ticket: string; at: number; bytes: number; cores: number }

const sh = (cmd: string, args: string[]) => spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).stdout ?? ''

const readHanded = (): Record<string, number> => {
    try {
        return JSON.parse(readFileSync(HANDED, 'utf8'))
    } catch {
        return {}
    }
}
const writeHanded = (h: Record<string, number>) => {
    mkdirSync(COORD, { recursive: true })
    const tmp = `${HANDED}.${process.pid}.tmp`
    writeFileSync(tmp, JSON.stringify(h, null, 2) + '\n')
    renameSync(tmp, HANDED)
}

// whether the usage pace limits what starts, or is only shown (roadmap-projects/<slug>/coordinated.json paceUsage)
function paceUsage(): boolean {
    const f = overlayFile(PROJECT.slug, 'coordinated.json')
    return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')).paceUsage === true : false
}

/** The same share of the cores the audit's load line uses (audit.ts LOAD_SHARE): chosen there, not measured. */
const NEAR_FULL = 0.9
/** The most tickets the load record shows building at once for at least SEEN_MIN readings, or null with no
 *  record. The number at once rises one past it at a time, so each new height is measured before the next. */
const SEEN_MIN = 30
export function mostSeen(log: string): number | null {
    const at = new Map<string, number>()
    for (const l of log.split('\n')) {
        const m = l.match(/"at":(\d+)/)
        if (m) at.set(m[1], (at.get(m[1]) ?? 0) + 1)
    }
    const counts = new Map<number, number>()
    for (const n of at.values()) counts.set(n, (counts.get(n) ?? 0) + 1)
    const ok = [...counts].filter(([, c]) => c >= SEEN_MIN).map(([n]) => n)
    return ok.length ? Math.max(...ok) : null
}

/** Whether small tickets run on a cheaper model here (roadmap-projects/<slug>/coordinated.json smallModel). */
function smallModel(): string | null {
    const f = overlayFile(PROJECT.slug, 'coordinated.json')
    return existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')).smallModel ?? null) : null
}

function maxTickets(): number | null {
    const f = overlayFile(PROJECT.slug, 'coordinated.json')
    return existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')).maxTickets ?? null) : null
}

// what every process working in a ticket's worktree, plus its session, uses right now
function sample(building: Ticket[], pidOf: Map<string, number>): Sample[] {
    const cwd = new Map<number, string>()
    let pid = 0
    for (const l of sh('lsof', ['-a', '-d', 'cwd', '-F', 'pn']).split('\n')) {
        if (l[0] === 'p') pid = Number(l.slice(1))
        else if (l[0] === 'n') cwd.set(pid, l.slice(1))
    }
    const ps = sh('ps', ['-Ao', 'pid=,rss=,pcpu='])
        .split('\n')
        .map(l => l.trim().split(/\s+/).map(Number))
        .filter(p => p.length === 3)
    return building.flatMap(t => {
        const tree = join(REPO, '.claude/worktrees', t.branch ?? '-')
        const own = pidOf.get(sid(t.session) ?? '')
        // its own worktree, and the ones its parallel tasks and fixes work in
        const inTree = (dir = '') => dir.startsWith(tree) && /^(-(task|fix)-[^/]+)?(\/|$)/.test(dir.slice(tree.length))
        const mine = ps.filter(([p]) => p === own || inTree(cwd.get(p)))
        if (!mine.length) return []
        return [{ ticket: t.ticket, at: Date.now(), bytes: mine.reduce((s, p) => s + p[1] * 1024, 0), cores: mine.reduce((s, p) => s + p[2] / 100, 0) }]
    })
}

/** One ticket's cost: the middle ticket's peak memory, and its average cores. */
export function costOf(samples: Sample[]): { bytes: number; cores: number; tickets: number } {
    const by = Map.groupBy(samples, s => s.ticket)
    if (by.size < MIN_SAMPLED) return { ...SEED, tickets: by.size }
    const all = [...by.values()]
    return {
        bytes: median(all.map(xs => Math.max(...xs.map(x => x.bytes)))),
        cores: Math.max(0.1, median(all.map(xs => xs.reduce((s, x) => s + x.cores, 0) / xs.length))),
        tickets: by.size,
    }
}

// Checked 2026-12-14 on 297 moments with 3 to 14 tickets building, each predicted from the other tickets'
// samples: the total was never over this share's figure, and over the 95% one once, by 0.6 GB.
const MEMORY_SHARE = 0.99
const MEMORY_STEP = GB / 10
// more tickets than this machine ever holds: only where the table stops
const MOST = 40

/** The memory that holds 1, 2, … `max` tickets building at once in MEMORY_SHARE of moments: each ticket's use
 *  is a draw from what the sampled tickets used, every ticket weighing the same. */
export function memoryFor(samples: Sample[], max: number): number[] {
    const by = [...Map.groupBy(samples, s => s.ticket).values()]
    const one: number[] = []
    for (const xs of by)
        for (const x of xs) {
            const i = Math.ceil(x.bytes / MEMORY_STEP)
            one[i] = (one[i] ?? 0) + 1 / xs.length / by.length
        }
    const out: number[] = []
    let all = [1]
    for (let n = 1; n <= max; n++) {
        const next: number[] = new Array(all.length + one.length - 1).fill(0)
        all.forEach((p, i) => one.forEach((q, j) => (next[i + j] += p * q)))
        all = next
        let sum = 0
        out.push(all.findIndex(p => (sum += p) >= MEMORY_SHARE - 1e-9) * MEMORY_STEP)
    }
    return out
}

/** One JSON value a line; a line cut off by a crash is skipped. */
export const parseLines = <T>(text: string): T[] =>
    text.split('\n').flatMap(l => {
        try {
            return l ? [JSON.parse(l) as T] : []
        } catch {
            return []
        }
    })
const readLines = <T>(file: string) => (existsSync(file) ? parseLines<T>(readFileSync(file, 'utf8')) : [])
const readSamples = () => readLines<Sample>(LOAD)

export type TestRun = { acquiredAt: number; releasedAt: number; waitedMs: number }

/** How many more tickets the test lock has time for, null when nothing was measured. `tickets` are the spans
 *  in which tickets were being built, `inFlight` how many are now. A lock in use all the time has room for
 *  none. `waiting` is how many runs stood in line on average. */
export function testRoom(runs: TestRun[], tickets: [number, number][], inFlight: number, now: number, slots = 1) {
    const from = now - TEST_WINDOW_MS
    const within = (a: number, b: number) => Math.max(0, Math.min(b, now) - Math.max(a, from))
    const held = runs.reduce((s, x) => s + within(x.acquiredAt, x.releasedAt), 0)
    const waited = runs.reduce((s, x) => s + within(x.acquiredAt - x.waitedMs, x.acquiredAt), 0)
    const built = tickets.reduce((s, [a, b]) => s + within(a, b), 0)
    if (!held || !built) return null
    // runs that share the lock overlap, so `held` can pass the clock: `busy` is a share of all the slots
    const busy = held / (TEST_WINDOW_MS * slots)
    const waiting = waited / TEST_WINDOW_MS
    // at least one ticket's worth of building: lock time from merges and other sessions over a lone ticket
    // would otherwise read as one ticket needing several runs (327% at 8% busy, 2026-12-15)
    const share = held / Math.max(built, TEST_WINDOW_MS)
    return { busy, waiting, share, slots, n: Math.max(0, Math.floor(slots / share + 1e-9) - inFlight) }
}

export type CpuReading = { at: number; busy: number; all: number }

/** Cores in use on average since the oldest reading of the last 5 minutes, null when none is a minute old. */
export function busyCores(readings: CpuReading[], now: CpuReading, cores: number): number | null {
    const from = readings
        // a restart sets the counters back to zero
        .filter(x => now.at - x.at <= CPU_WINDOW_MS && now.at - x.at >= CPU_MIN_MS && now.all > x.all && now.busy >= x.busy)
        .sort((a, b) => a.at - b.at)[0]
    return from ? ((now.busy - from.busy) / (now.all - from.all)) * cores : null
}

// CPU time, the unit a ticket's cost is measured in. The load average counts threads that only wait: on this
// 15-core Mac it read 17 to 20 while 1.5 to 12 cores were in use (2026-12-14). Every run leaves a reading for
// the next, so `watch` gives `start` a few minutes to average over, and one burst does not decide.
function readBusyCores(): number {
    let old: CpuReading[] = []
    try {
        old = JSON.parse(readFileSync(CPU, 'utf8'))
    } catch {}
    const read = (): CpuReading => ({ at: Date.now(), ...cpuTimes() })
    let now = read()
    let busy = busyCores(old, now, cpus().length)
    if (busy === null) {
        const from = now
        Bun.sleepSync(CPU_SAMPLE_MS)
        now = read()
        busy = now.all > from.all ? ((now.busy - from.busy) / (now.all - from.all)) * cpus().length : 0
    }
    mkdirSync(COORD, { recursive: true })
    const tmp = `${CPU}.${process.pid}.tmp`
    writeFileSync(tmp, JSON.stringify([...old.filter(x => now.at - x.at <= CPU_WINDOW_MS), now]))
    renameSync(tmp, CPU)
    return busy
}

type Seen = { start: number; handed: Record<string, number>; idleQueue: string[] }

/** What `watch` ends for, given the read before this one. A handed-out ticket is named once, as it passes
 *  UNCLAIMED_MS; a queued branch once two reads in a row found nothing landing it. */
export function needsThread(prev: Seen | null, r: Seen, now: number, since: number): string[] {
    const late = Object.entries(r.handed).filter(([, at]) => now - at >= UNCLAIMED_MS && since - at < UNCLAIMED_MS)
    const idle = r.idleQueue.filter(b => prev?.idleQueue.includes(b))
    return [
        ...late.map(([t, at]) => `unclaimed: ${t}, handed out ${Math.round((now - at) / 60_000)}m ago`),
        ...(idle.length ? [`queue idle: ${idle.join(', ')} queued, nothing merging`] : []),
    ]
}

/** The tickets that start: in order, each while there is room at all, and one built here while this machine has room. */
export function choose(ready: string[], here: (t: string) => boolean, room: number, roomHere: number): string[] {
    const picks: string[] = []
    let used = 0
    for (const t of ready) {
        if (picks.length >= room) break
        if (here(t) && used++ >= roomHere) continue
        picks.push(t)
    }
    return picks
}

/** What the week's usage leaves room for, null when the project does not pace itself by it. */
export function usageRoom(use: Pace | null, going: number, paced: boolean): { n: number; why: string } | null {
    return use?.tickets != null && paced ? { n: use.tickets - going, why: `usage: ${usageWhy(use)}` } : null
}

function plan() {
    const cols = readTickets()
    const mq = readMq()
    if (!cols || !mq) throw new Error("can't read the Roadmap or the merge queue")
    const [queued, running] = cols.map(c => c.tickets)
    const agents = readAgents()
    // never empty when it can be read: the session running this is in it
    if (!agents.length) throw new Error("can't read the live sessions (claude agents --json)")
    const status = new Map(agents.map(a => [a.sessionId, a.status]))
    const inQueue = new Set([...(mq.merging ? [mq.merging] : []), ...mq.queued].map(s => s.branch))
    const building = running.filter(
        // a paused ticket is on the back burner: it keeps its work and takes no place, like one waiting for the user
        t => !t.branch || (!inQueue.has(t.branch) && !((runFinished(t.branch) || pausedUntil(t.branch) || (waitsFor(t.branch) && !onAnswer(t, agents))) && status.get(sid(t.session) ?? '') !== 'busy')),
    )

    // a ticket in a cloud thread uses nothing here
    const inCloud = PROJECT.tickets === 'cloud'
    const here = building.filter(t => !isCloud(t.session))

    const isQueued = new Set(queued.map(t => t.ticket))
    const before = readHanded()
    const handed = Object.fromEntries(Object.entries(before).filter(([t]) => isQueued.has(t)))
    if (Object.keys(handed).length !== Object.keys(before).length) writeHanded(handed)

    const now = sample(here, new Map(agents.flatMap(a => (a.pid ? [[a.sessionId, a.pid] as const] : []))))
    if (now.length) appendFileSync(LOAD, now.map(s => JSON.stringify(s) + '\n').join(''))
    // only tickets that are done building show a whole ticket's peak and average
    const unfinished = new Set(building.map(t => t.ticket))
    const finished = readSamples().filter(x => !unfinished.has(x.ticket))
    const cost = costOf(finished)

    // tk next owns what may be handed out: it skips every queued ticket outside ready
    const next = spawnSync('bun', [join(import.meta.dir, '../../roadmap/scripts/tk.ts'), 'next', String(Math.max(1, queued.length))], {
        encoding: 'utf8',
        cwd: REPO,
    })
    if (next.status !== 0 && !/no queued ticket/.test(next.stderr)) throw new Error(`tk next failed: ${next.stderr.trim()}`)
    const ready = [...next.stdout.matchAll(/^\/ticket ([A-Z]{1,3}\d+)/gm)].map(m => m[1]).filter(t => !(t in handed))

    // a ticket that has only begun will still grow to a usual ticket's size, so that much is spoken for
    const handedOut = Object.keys(handed).length
    const local = new Map(queued.filter(t => t.local).map(t => [t.ticket, t.local!]))
    const isHere = (t: string) => !inCloud || local.has(t)
    const readyHere = ready.filter(isHere)
    const starting = Object.keys(handed).filter(isHere).length
    const growth = (of: 'bytes' | 'cores') =>
        starting * cost[of] + here.reduce((s, t) => s + Math.max(0, cost[of] - (now.find(x => x.ticket === t.ticket)?.[of] ?? 0)), 0)
    const free = freeMemory()
    const busy = readBusyCores()
    const spare = { bytes: free - growth('bytes'), cores: cpus().length - busy - growth('cores') }
    const max = maxTickets()
    const using = now.reduce((s, x) => s + x.bytes, 0)
    const going = here.length + starting
    const gb = (n: number) => (n / GB).toFixed(1)
    const memory = () => {
        if (cost.tickets < MIN_SAMPLED)
            return { n: Math.floor(spare.bytes / cost.bytes), why: `${gb(free)} GB of memory free, ${gb(growth('bytes'))} of it for the ${inFlight}, about ${gb(cost.bytes)} a ticket` }
        const need = memoryFor(finished, MOST)
        const fit = need.filter(b => b <= free + using).length
        return { n: fit - going, why: `${gb(free)} GB of memory free and ${gb(using)} in use by the ${inFlight}, enough for ${fit} at once (${fit + 1} can need ${gb(need[fit] ?? need.at(-1)!)})` }
    }
    const inFlight = `${here.length} building and ${starting} starting`
    const at = Date.now()
    const tests = testRoom(
        readLines<TestRun>(TEST_RUNS),
        [
            ...here.map(t => [Date.parse(t.started ?? ''), at] as [number, number]),
            ...cols[2].tickets.map(t => [Date.parse(t.started ?? ''), Date.parse(t.landedAt ?? '')] as [number, number]),
        ].filter(([a, b]) => a < b),
        here.length + starting,
        at,
        testSlots(),
    )
    const use = pace(readReadings(), at)
    // a ticket started now runs a typical ticket's hours at the measured burn; it must finish under the stop
    const stop = usageStop()
    const ticketHours = median(cols[2].tickets.slice(-20).map(t => (Date.parse(t.landedAt ?? '') - Date.parse(t.started ?? '')) / 3600_000).filter(h => h > 0)) ?? 2
    // 3 points until a burn is measured: the user's estimate of a ticket's share, 2026-12-15
    const perTicket = use?.perTicketHour != null ? use.perTicketHour * ticketHours : 3
    // every ticket building plus each new one burns until it finishes; all of it must land under the stop
    const underStop = stop !== null && use !== null ? Math.floor((stop - use.pct) / perTicket) - running.filter(t => !t.branch || !runFinished(t.branch)).length - handedOut : null
    // 1-9 am local the user is asleep: what needs their look would pile up unseen (SKILL.md "Overnight"), in the cloud at no cost
    const hour = new Date(at).getHours()
    const night = readyHere.length > 0 && hour >= 1 && hour < 9
    const held = mq.paused ? 'the queue is paused (STOP)' : mq.fixingMain ? 'main is being fixed' : null
    const pressure = Number(spawnSync('sysctl', ['-n', 'kern.memorystatus_vm_pressure_level'], { encoding: 'utf8' }).stdout) || 1
    const seen = mostSeen(existsSync(LOAD) ? readFileSync(LOAD, 'utf8') : '')
    const thisMachine = () => [
        memory(),
        // the system's own warning, not a figure chosen here: under it nothing new starts
        ...(pressure >= 2 ? [{ n: 0, why: `macOS reports memory pressure (${pressure >= 4 ? 'critical' : 'high'}): nothing new starts until it clears` }] : []),
        // the share of cores at which the audit tells the user the Mac is near full
        ...(busy > cpus().length * NEAR_FULL ? [{ n: 0, why: `${busy.toFixed(1)} of ${cpus().length} cores busy: the Mac is near full` }] : []),
        ...(seen === null ? [] : [{ n: seen + 1 - here.length - starting, why: `one more than the ${seen} this Mac has been measured building at once` }]),
        { n: Math.floor(spare.cores / cost.cores), why: `${Math.max(0, cpus().length - busy).toFixed(1)} of ${cpus().length} cores free, ${growth('cores').toFixed(1)} of them for the ${inFlight}, about ${cost.cores.toFixed(1)} a ticket` },
        ...(tests
            ? [{ n: tests.n, why: `the test lock (${tests.slots} run${tests.slots === 1 ? '' : 's'} at once) was in use ${Math.round(tests.busy * 100)}% of the last 30 minutes, ${tests.waiting.toFixed(1)} runs waiting on average, about ${Math.round(tests.share * 100)}% of a run a ticket` }]
            : []),
    ]
    const usageLimit = usageRoom(use, building.length + handedOut, paceUsage())
    const floor = <T extends { n: number }>(l: T) => ({ ...l, n: Math.max(0, l.n) })
    const machine = (!inCloud || readyHere.length ? thisMachine() : []).map(floor)
    const shared = [
        ...(held ? [{ n: 0, why: held }] : []),
        ...(underStop !== null ? [{ n: underStop, why: `usage stop ${stop}%: ${use!.pct}% used, about ${perTicket.toFixed(1)} points a ticket (${ticketHours.toFixed(1)}h typical) for each unfinished ticket, paused ones included` }] : []),
        ...(usageLimit ? [usageLimit] : []),
        { n: ready.length, why: `${ready.length} tickets ready to start` },
        ...(max === null ? [] : [{ n: max - building.length - handedOut, why: `the project's maxTickets, ${max}` }]),
    ].map(floor)
    const room = Math.min(...shared.map(l => l.n))
    const roomHere = Math.min(Infinity, ...machine.map(l => l.n))
    const start = choose(ready, isHere, room, roomHere).length
    const limits = [...machine.map(l => (inCloud ? { ...l, why: `on this machine, for ${readyHere.join(', ')}: ${l.why}` } : l)), ...shared]
    return {
        start,
        held,
        night,
        inCloud,
        room,
        // null: no limit, which json has no number for
        roomHere: Number.isFinite(roomHere) ? roomHere : null,
        local: Object.fromEntries(local),
        // off in the project: no mark counts, so its tickets all run on the usual model again
        models: smallModel() ? Object.fromEntries(queued.filter(t => t.model).map(t => [t.ticket, t.model!])) : ({} as Record<string, string>),
        usage: use && !usageLimit ? usageWhy(use) : null,
        slow: held ? [] : slowTickets(running, mq, agents, typicalTimes(cols[2].tickets), Date.now()),
        idleQueue: held || mq.merging || mq.push ? [] : mq.queued.map(q => q.branch),
        limits,
        building: building.map(t => t.ticket),
        handed,
        ready,
        sampledTickets: cost.tickets,
        titles: Object.fromEntries(queued.map(t => [t.ticket, t.title])),
    }
}

let stopSaid = ''
// once a week, the moment the weekly share reaches the stop
function usageStopNote(): string[] {
    const stop = usageStop()
    const last = readReadings().at(-1)
    if (stop === null || !last || last.pct < stop || stopSaid === last.resetsAt) return []
    stopSaid = last.resetsAt
    const until = `usage resets ${last.resetsAt.slice(0, 16)}Z`
    return [`usage-stop: ${last.pct}% of the week used, the stop is ${stop}% // do: tell every building ticket to park at a safe point (commit its work on its branch, never mid-merge or mid-test, no new test run), run tk pause T<n> --until "${until}" for each, stop your own timers and watchers, and spend no usage credits`]
}

// Ready tickets that do not start are said once, with what limits them, so the user is never the one who
// notices. Ten minutes and the hourly repeat are chosen, not measured.
const STUCK_MS = 10 * 60_000
const STUCK_AGAIN_MS = 60 * 60_000
const STUCK = join(COORD, 'ready-waiting.json')
export function readyWaiting(r: { start: number; ready: string[]; held: string | null; limits: { n: number; why: string }[]; handed: Record<string, number> }, now: number, file = STUCK): string[] {
    type Was = { since: number; said?: { why: string; at: number } }
    let was: Was | null = null
    try {
        was = JSON.parse(readFileSync(file, 'utf8'))
    } catch {}
    const waiting = r.ready.filter(t => !(t in r.handed))
    const tight = r.held ?? [...r.limits].sort((a, b) => a.n - b.n)[0]?.why ?? ''
    // every place the user allows is taken by a ticket being built: nothing is wrong
    if (r.start > 0 || !waiting.length || /maxTickets/.test(tight)) {
        if (was) rmSync(file, { force: true })
        return []
    }
    const why = r.held ?? [...r.limits].sort((a, b) => a.n - b.n)[0]?.why ?? 'nothing names a limit'
    const next: Was = { since: was?.since ?? now, said: was?.said }
    const due = now - next.since >= STUCK_MS && (!next.said || next.said.why.replace(/[\d.]+/g, '') !== why.replace(/[\d.]+/g, '') || now - next.said.at >= STUCK_AGAIN_MS)
    if (due) next.said = { why, at: now }
    writeFileSync(file, JSON.stringify(next))
    return due ? [`ready-waiting: ${waiting.length} ready, none started for ${Math.round((now - next.since) / 60_000)}m // why: ${why} // do: if this limit is wrong or stale, fix it or file a workflow fault; otherwise tell the coordinator in one line why nothing starts`] : []
}

// The coordinator cannot read this machine: a block that changed under a running thread is sent at once.
const BLOCK_SENT = join(COORD, 'block-sent')
export function blockNote(now = stampOf(block()), file = BLOCK_SENT): string[] {
    const sent = existsSync(file) ? readFileSync(file, 'utf8').trim() : null
    // no record yet: the thread's start sends the block, so the current one counts as sent
    if (sent === null) writeFileSync(file, now + '\n')
    return sent !== null && sent !== now ? [`block: the coordinator's block changed (${sent} to ${now}) // do: send the coordinator the block block.ts prints, every <…> filled in, then run capacity.ts block-sent`] : []
}

async function watch(found: (notes: string[]) => void) {
    markWatcher(REPO)
    const parent = process.ppid
    const since = Date.now()
    let prev: ReturnType<typeof plan> | null = null
    let failed = 0
    // a tick is WATCH_MS long here, so a sleep is a tick a minute late, over at the next tick on time
    const slept = sleepWatch(since, WATCH_MS + 60_000, WATCH_MS / 2)
    const fixed: string[] = []
    for (;;) {
        // the session that started it is gone, so nobody would read the answer
        if (process.ppid !== parent) process.exit(1)
        try {
            const r = plan()
            failed = 0
            const seen = look(() => newlySlow(r.slow))
            fixed.push(...seen.fixed)
            const woke = slept()
            const notes = [...(woke ? [woke] : []), ...needsThread(prev, r, Date.now(), since), ...seen.wake, ...usageStopNote(), ...readyWaiting(r, Date.now()), ...blockNote()]
            if (r.start || notes.length) {
                found([...notes, ...fixed])
                return r
            }
            prev = r
        } catch (e) {
            if (++failed >= MAX_FAILED_READS) throw e
        }
        await Bun.sleep(WATCH_MS)
    }
}

export async function main(args: string[]) {
    const p = args.indexOf('--project')
    if (p >= 0) args.splice(p, 2)
    const asJson = args.includes('--json')
    const k = args.indexOf('--skip')
    const skipList = k >= 0 ? args.splice(k, 2)[1] ?? '' : ''
    const [cmd, arg] = args.filter(a => a !== '--json')
    const fail = (msg: string): never => {
        throw new Error(msg)
    }
    // held around reading and writing handed-out.json, so two runs never give out the same ticket
    const locked = <T>(fn: () => T) => withFileLock(LOCK, fail, fn)
    try {
        if (cmd === 'block-sent') {
            mkdirSync(COORD, { recursive: true })
            writeFileSync(BLOCK_SENT, stampOf(block()) + '\n')
            console.log(`block ${stampOf(block())} recorded as sent`)
        } else if (cmd === 'forget') {
            locked(() => {
                const h = readHanded()
                if (!arg || !(arg in h)) throw new Error(`${arg ?? 'no ticket'} is not handed out`)
                delete h[arg]
                writeHanded(h)
            })
            console.log(`${arg} can be handed out again`)
        } else if (!cmd || cmd === 'start' || cmd === 'watch') {
            if (arg && !/^[1-9]\d*$/.test(arg)) throw new Error(`"${arg}" is not a number of tickets`)
            const skipped = new Set(skipList.split(',').filter(t => /^[A-Z]{1,3}\d+$/.test(t)))
            const pick = (r: ReturnType<typeof plan>) => {
                const ready = r.held ? [] : r.ready.filter(t => !skipped.has(t))
                return arg ? ready.slice(0, Number(arg)) : choose(ready, t => !r.inCloud || t in r.local, r.room, r.roomHere ?? Infinity)
            }
            let r: ReturnType<typeof plan>
            let notes: string[] = []
            if (cmd === 'watch') r = await watch(found => (notes = found))
            else
                r = locked(() => {
                    const p = plan()
                    if (cmd === 'start') writeHanded({ ...p.handed, ...Object.fromEntries(pick(p).map(t => [t, Date.now()])) })
                    return p
                })
            const picks = pick(r)
            if (asJson) console.log(JSON.stringify({ ...r, picks, notes }, null, 2))
            else {
                console.log(arg ? `starting ${picks.length} more (asked for ${arg})` : `start ${picks.length} now`)
                for (const n of notes) console.log(n)
                if (r.usage) console.log(`  (not limiting: usage, ${r.usage})`)
                if (r.night && picks.length) console.log(`night: 1-9 am, start only tickets with nothing to try (the notes' Nothing to try)${r.inCloud ? ', of those built on this machine' : ''}; skip the rest with --skip T<n>,...`)
                for (const l of r.limits) console.log(`  ${l.n === r.start && !arg ? '>' : ' '} room for ${l.n}: ${l.why}`)
                for (const [t, at] of Object.entries(r.handed)) console.log(`  handed out ${Math.round((Date.now() - at) / 60000)}m ago, not claimed yet: ${t}`)
                if (cmd === 'start' && r.inCloud && picks.some(t => !(t in r.local))) console.log('cloud: these are built in cloud threads: cloud.ts brief T<n> for each, then its prompt to the coordinator ("Tickets in the cloud")')
                for (const t of picks) console.log((cmd === 'start' ? `/ticket ${t}  ${r.titles[t]}` : `  next: ${t} ${r.titles[t]}`) + (r.inCloud && t in r.local ? ` // on this machine, never in the cloud: ${r.local[t]}` : '') + (r.models[t] ? ` // model: ${r.models[t]}` : ''))
                // a restart of the roadmap thread kills its background tasks, and a watcher that ended may never be started again
                if (cmd !== 'watch' && !r.held && !watcherRuns(REPO)) console.log('watch: no watch.ts --coordinated is running; start it again in the background')
            }
        } else throw new Error(`unknown command ${cmd}: use start [N], watch, forget T<n>, block-sent, or no command`)
    } catch (e) {
        console.error(`capacity: ${(e as Error).message}`)
        process.exit(1)
    }
}

if (import.meta.main) await main(process.argv.slice(2))
