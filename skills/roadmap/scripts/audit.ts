#!/usr/bin/env bun
// audit: the faults a roadmap session should catch before the user does, one line each, with the fix.
//   bun audit.ts            every fault found now (no output: none)
//   bun audit.ts --new      only faults not reported in the last REPEAT_MS (what watch.ts
//                           ends for); records what it printed in .claude/coord/audit-reported.json
// Lines start `audit: <kind> T<n>: … // do: <fix>`. Kinds:
//   paused-busy   a paused ticket's session is working anyway
//   resume        a pause's condition is met (every ticket it names landed): tell the session to go on
//   stalled       a ticket in progress whose session is idle, not paused, not waiting for the user, not
//                 queued, and whose transcript has not changed for STALL_MS
//   gone          a ticket in progress whose session is not running (tk lost has the details)
//   cloud-quiet   a ticket built in a cloud thread that has sent no word for CLOUD_QUIET_MS
//   stray         a test, gate or server process whose worktree is gone or whose ticket is not running
//   two-marks     a ticket both paused and waiting for the user: the dashboard shows one, so one is stale
//   dashboard     the dashboard page has had no data for DASH_STALE_MS while the roadmap session runs
//   load          the machine is near full (1-minute load above LOAD_SHARE of its cores): say what runs
//                 before the user notices; a little load is fine and is not reported
//   memory        macOS itself reports memory pressure (its own warn or critical level): names the largest
//                 process, so a model or server that grew to many GB is caught before the user says so
//   battery       the battery is at 10% or less, where macOS slows the machine: tests then run past their limits
//   landed        the branch the queue shows as merging is already on main and its branch is gone
// A ruling the user gave that was not applied cannot be read from files; the pause one is covered by
// `resume`, which reads the pause line rather than a session's memory.
//
//   bun audit.ts --fix      repair what needs no judgment, one `fixed: …` line each, and nothing else:
//                           a test, gate or server process left running in a removed folder, or one a test
//                           left in the temp folder whose session is gone (stopped by its pid), a merge the queue still shows as running though it landed (mq done),
//                           a ticket claimed by a session that is gone with nothing built (tk release),
//                           an overlay behind the template (project.ts sync)
// Limits (--new): a fault is printed at most once per REPEAT_MS. Printed GIVE_UP times in a row without
// going away, it is printed once more as `audit: repeated …`, for the user, and then never again until
// it has been gone for REPEAT_MS. Every line printed by --new or --fix is appended to
// .claude/coord/faults.jsonl.
import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { cpus, homedir } from 'node:os'
import { join } from 'node:path'
import { awakeMs } from './away.ts'
import { ticketIdsIn } from './project.ts'
import { deadScripts, show, stopAll, strays } from './strays.ts'
import { cpuTimes, pausedAt, pausedUntil, PREFIX, roadmapSessionId, readAgents, readMq, readTickets, REPO, runFinished, isCloud, sid, waitsFor } from './state.ts'

const STALL_MS = 25 * 60_000
const PAUSE_SETTLE_MS = 5 * 60_000
// chosen, not measured: longer than a usual ticket's build between two of its messages
const CLOUD_QUIET_MS = 3 * 60 * 60_000
const STRAY_SECS = 24 * 3600
const REPEAT_MS = 30 * 60_000
const GIVE_UP = 3
const LOAD_SHARE = 0.9
// the mod sends unchanged data every 5 minutes, so an age under that says nothing
const DASH_STALE_MS = 7 * 60_000
const COORD = join(REPO, '.claude/coord')
const REPORTED = join(COORD, 'audit-reported.json')
const FAULTS = join(COORD, 'faults.jsonl')
const DIR = import.meta.dir

/** One line per fault reported or fixed, for whoever reads how the run went. */
export function logFaults(lines: string[], now = Date.now()) {
    if (!lines.length) return
    mkdirSync(COORD, { recursive: true })
    appendFileSync(FAULTS, lines.map(line => JSON.stringify({ at: new Date(now).toISOString(), line })).join('\n') + '\n')
}

const git = (...a: string[]) => spawnSync('git', ['-C', REPO, ...a], { encoding: 'utf8' })
/** The commit on main that a landed branch was collapsed into, when its branch is gone. */
function landedSha(branch: string): string | null {
    if (git('show-ref', '--quiet', `refs/heads/${branch}`).status === 0) return null
    // a landing removes the branch before it closes its queue entry: while its land.ts runs, nothing is stuck
    const ps = spawnSync('ps', ['-axo', 'command='], { encoding: 'utf8' }).stdout ?? ''
    if (ps.split('\n').some(l => l.includes('land.ts') && l.includes(branch))) return null
    return git('log', 'main', '-1', '--format=%H', '--fixed-strings', `--grep=squashed from ${branch} (`).stdout.trim() || null
}

/** When a cloud ticket last sent word: each message is written to its run file (tk stage, eta, waits, working). */
function heardFrom(branch: string, started: number): number {
    const f = join(REPO, '.claude/bust', `${branch}.md`)
    return existsSync(f) ? Math.max(started, statSync(f).mtimeMs) : started
}

function transcriptAge(session: string, now: number): number | null {
    const root = join(homedir(), '.claude/projects')
    for (const d of readdirSync(root)) {
        const f = join(root, d, `${session}.jsonl`)
        if (existsSync(f)) return now - statSync(f).mtimeMs
    }
    return null
}

function processes(): { pid: number; secs: number; cmd: string; cwd: string }[] {
    const ps = spawnSync('ps', ['-axo', 'pid=,etime=,command='], { encoding: 'utf8' }).stdout ?? ''
    const secs = (e: string) => {
        const [d, rest] = e.includes('-') ? e.split('-') : ['0', e]
        return Number(d) * 86400 + rest.split(':').reverse().reduce((s, x, i) => s + Number(x) * 60 ** i, 0)
    }
    return ps
        .split('\n')
        .map(l => l.trim().match(/^(\d+)\s+(\S+)\s+(.*)$/))
        .filter((m): m is RegExpMatchArray => !!m && /\b(bun test|treeGate|gate\.ts|storybook dev|vite)\b/.test(m[3]))
        .map(m => {
            const cwd = (spawnSync('lsof', ['-a', '-p', m[1], '-d', 'cwd', '-Fn'], { encoding: 'utf8' }).stdout ?? '')
                .split('\n')
                .find(l => l.startsWith('n'))
                ?.slice(1) ?? ''
            return { pid: Number(m[1]), secs: secs(m[2]), cmd: m[3].slice(0, 80), cwd }
        })
}

export function audit(now = Date.now()): string[] {
    const cols = readTickets()
    const mq = readMq()
    if (!cols || !mq) return []
    const awake = awakeMs(now)
    let procs: ReturnType<typeof processes> | undefined
    const all = cols.flatMap(c => c.tickets.map(t => ({ ...t, status: c.status })))
    const status = new Map(all.map(t => [t.ticket, t.status]))
    const running = all.filter(t => t.status === 'in progress')
    const agents = new Map(readAgents().map(a => [a.sessionId, a]))
    const inQueue = new Set([...(mq.merging ? [mq.merging] : []), ...mq.queued].map(s => s.branch))
    const out: string[] = []
    for (const t of running) {
        if (!t.branch) continue
        if (isCloud(t.session)) {
            const quiet = now - heardFrom(t.branch, Date.parse(t.started ?? '') || now)
            if (!inQueue.has(t.branch) && !runFinished(t.branch) && !waitsFor(t.branch) && !pausedUntil(t.branch) && quiet > CLOUD_QUIET_MS)
                out.push(`audit: cloud-quiet ${t.ticket}: its cloud thread has sent nothing for ${Math.round(quiet / 60_000)}m // do: ask the coordinator what its thread is doing; dead, have it start a new one with the same brief and run cloud.ts claim again`)
            continue
        }
        const id = sid(t.session)
        const agent = id ? agents.get(id) : undefined
        const until = pausedUntil(t.branch)
        if (!agent) {
            // a session idle for about an hour is ended by the Claude app and resumed, transcript and all, by
            // the next message to its thread (2026-12-19: T197's thread and this workflow thread both came
            // back that way), so a ticket waiting for the user or paused has lost nothing
            if (!inQueue.has(t.branch) && !runFinished(t.branch) && !waitsFor(t.branch) && !until)
                out.push(`audit: gone ${t.ticket}: its session is not running // do: tk lost --hand, then give its /ticket line to a new session`)
            continue
        }
        if (until && waitsFor(t.branch))
            out.push(`audit: two-marks ${t.ticket}: paused until ${until} and waiting for the user // do: ask its session which is true, then tk working or tk pause again`)
        if (until) {
            const named = ticketIdsIn(until, PREFIX)
            if (named.length && named.every(n => status.get(n) === 'landed'))
                out.push(`audit: resume ${t.ticket}: ${named.join(' and ')} landed // do: tell its session to go on (tk unpause)`)
            // a session takes a few minutes to reach a safe point after its pause; five is chosen, not measured
            else if (agent.status === 'busy' && Date.now() - (pausedAt(t.branch) ?? 0) > PAUSE_SETTLE_MS)
                out.push(`audit: paused-busy ${t.ticket}: working while paused until ${until} // do: tell its session to stop at the next safe point`)
            continue
        }
        if (agent.status === 'busy' || inQueue.has(t.branch) || runFinished(t.branch) || waitsFor(t.branch)) continue
        const age = id ? transcriptAge(id, now) : null
        // an age counts the time the computer slept, so both are late only once it has been awake that long
        // its tests or gate running, or waiting their turn for the test lock, are work: the session is quiet meanwhile
        if (age !== null && Math.min(age, awake) > STALL_MS && !(procs ??= processes()).some(p => p.cwd.includes(`/${t.branch}`) || p.cmd.includes(`/${t.branch}/`)))
            out.push(`audit: stalled ${t.ticket}: idle ${Math.round(age / 60_000)}m, not paused or waiting for the user // do: ask its session what it waits for, and nudge it on`)
    }
    // `landing` is the folder land.ts merges and tests in; its runs belong to the roadmap session
    const live = new Set(['landing', ...(running.map(t => t.branch).filter(Boolean) as string[])])
    for (const p of processes()) {
        const wt = p.cwd.match(/\.claude\/worktrees\/([^/]+)/)?.[1]
        // another project's processes are its own roadmap session's to report
        if (!p.cwd || !p.cwd.startsWith(`${REPO}/`)) continue
        if (!existsSync(p.cwd)) out.push(`audit: stray pid ${p.pid}: ${p.cmd} runs in a removed folder ${p.cwd} // do: kill ${p.pid}`)
        else if (wt && !live.has(wt) && !inQueue.has(wt) && p.secs > 15 * 60)
            out.push(`audit: stray pid ${p.pid}: ${p.cmd} in ${wt}, whose ticket is not running, for ${Math.round(p.secs / 60)}m // do: the session that started it stops it; that session gone, ask the user once whether to stop pid ${p.pid}`)
    }
    if (mq.merging && landedSha(mq.merging.branch))
        out.push(`audit: landed ${mq.merging.branch}: main holds it as ${landedSha(mq.merging.branch)!.slice(0, 10)} and the queue still shows it merging // do: bun ${DIR}/audit.ts --fix`)
    // the mod's mark after each publish that went through
    const sent = join(REPO, '.claude/coord/dashboard-sent')
    const fault = join(REPO, '.claude/coord/dashboard-fault')
    const rid = roadmapSessionId()
    if (existsSync(sent) && rid && agents.has(rid) && Math.min(now - statSync(sent).mtimeMs, awake) > DASH_STALE_MS) {
        // what the mod's last try failed with; empty when it failed with nothing or never tried
        const why = existsSync(fault) ? readFileSync(fault, 'utf8').trim().split('\n')[0].replaceAll(' // ', ' ') : ''
        out.push(`audit: dashboard has had no new data for ${Math.round((now - statSync(sent).mtimeMs) / 60_000)}m${why ? ` (${why})` : ''} // do: nothing now: a turn in the roadmap session starts the publishing again, and this line began one. Raised again: run bun ${DIR}/mq.ts claim --session-id <this session>; still old 2 minutes later, tell the user the dashboard is behind`)
    }
    // cores busy since the oldest of capacity.ts's CPU readings in the last 10 minutes: the load average
    // counts threads that only wait, and read 17 to 20 on 15 cores while 1.5 to 12 were in use (2026-12-14)
    const cores = cpus().length
    let load = 0
    try {
        const readings: { at: number; busy: number; all: number }[] = JSON.parse(readFileSync(join(REPO, '.claude/coord/cpu-readings.json'), 'utf8'))
        const cur = cpuTimes()
        const from = readings.filter(x => now - x.at <= 10 * 60_000 && now - x.at >= 30_000 && cur.all > x.all && cur.busy >= x.busy).sort((a, b) => a.at - b.at)[0]
        if (from) load = ((cur.busy - from.busy) / (cur.all - from.all)) * cores
    } catch {}
    const mem = memoryPressure()
    if (mem) out.push(mem)
    const power = lowBattery()
    if (power) out.push(power)
    if (load > cores * LOAD_SHARE) {
        let owner = 'nothing'
        try {
            owner = readFileSync(join(REPO, '.claude/coord/test.lock/owner'), 'utf8').split(' pid=')[0].trim()
            const sharing = readdirSync(join(REPO, '.claude/coord/test.lock/members')).length
            if (sharing > 1) owner += ` and ${sharing - 1} more run${sharing > 2 ? 's' : ''} sharing it`
        } catch {}
        out.push(`audit: load ${load.toFixed(1)} of ${cores} cores busy, the test lock held by ${owner} // do: tell the user in one line what runs and until about when`)
    }
    return out
}

/** The line for memory pressure, or null. The level is the system's own (1 normal, 2 warn, 4 critical), not a
 *  figure chosen here; another system than macOS has no such reading and reports nothing. */
export function memoryPressure(level = Number(spawnSync('sysctl', ['-n', 'kern.memorystatus_vm_pressure_level'], { encoding: 'utf8' }).stdout), ps = spawnSync('ps', ['-axo', 'rss=,pid=,comm='], { encoding: 'utf8' }).stdout ?? ''): string | null {
    if (!(level >= 2)) return null
    const top = ps
        .split('\n')
        .map(l => l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/))
        .filter((m): m is RegExpMatchArray => !!m)
        .map(m => ({ gb: Number(m[1]) / 1024 / 1024, pid: m[2], name: m[3].split('/').pop()! }))
        .sort((a, b) => b.gb - a.gb)[0]
    // many small processes of one program add up (a browser's tabs, a test run's workers)
    const sums = new Map<string, number>()
    for (const l of ps.split('\n')) {
        const m = l.trim().match(/^(\d+)\s+\d+\s+(.*)$/)
        if (m) sums.set(m[2].split('/').pop()!, (sums.get(m[2].split('/').pop()!) ?? 0) + Number(m[1]) / 1024 / 1024)
    }
    const most = [...sums].sort((a, b) => b[1] - a[1])[0]
    const swap = (spawnSync('sysctl', ['-n', 'vm.swapusage'], { encoding: 'utf8' }).stdout ?? '').match(/used = ([\d.]+)M/)?.[1]
    return `audit: memory pressure ${level >= 4 ? 'critical' : 'high'}${swap ? `, swap ${(Number(swap) / 1024).toFixed(1)} GB used` : ''}; the largest process is ${top ? `${top.name} (pid ${top.pid}, ${top.gb.toFixed(1)} GB)` : 'unknown'}${most && top && most[0] !== top.name ? `, and all ${most[0]} processes hold ${most[1].toFixed(1)} GB` : ''} // do: if a ticket or agent started it, tell that session to stop it now; otherwise tell the user in one line what it is`
}

/** The line for a nearly empty battery, or null. 10% is where macOS itself warns. A charger that gives less than
 *  its name says is held back by its cable, and a machine that uses as much as it gives never charges. */
export function lowBattery(batt = spawnSync('pmset', ['-g', 'batt'], { encoding: 'utf8' }).stdout ?? '', adapter?: string): string | null {
    const pct = Number(batt.match(/\t(\d+)%;/)?.[1] ?? NaN)
    if (!(pct <= 10)) return null
    const plugged = batt.includes("'AC Power'")
    const from = plugged ? (adapter ?? spawnSync('ioreg', ['-rn', 'AppleSmartBattery'], { encoding: 'utf8' }).stdout ?? '').match(/"AdapterDetails" = \{.*/)?.[0] : undefined
    const gives = Number(from?.match(/"Watts"=(\d+)/)?.[1] ?? 0)
    const named = Number(from?.match(/"Name"="(\d+)W/)?.[1] ?? 0)
    const cable = gives && named > gives ? `, its ${named} W charger giving ${gives} W, most likely the cable's limit` : ''
    return `audit: battery at ${pct}%${plugged ? ` while plugged in${cable}` : ', not plugged in'}: the machine slows down and tests run past their limits // do: tell the user in one line, ${plugged ? 'and to use the cable that came with it or one marked 100 W' : 'and to plug it in'}; read no timed-out test as a fault until it is above that`
}

type Seen = Record<string, { at: number; n: number; muted?: boolean } | number>

/** The faults to print now, by the limits in the header, recorded as printed. */
export function limited(found: string[], seen: Seen, now: number): string[] {
    // a line's key leaves out its numbers but ticket ids, so a stall growing older or a load moving is the same fault
    const key = (l: string) => (l.startsWith('audit: memory pressure') ? l.match(/^audit: memory pressure \w+/)![0] : l.startsWith('audit: stray') ? l.replace(/, for \d+m(?= \/\/ do:)/, '') : l.replace(/(?<![A-Z\d])\d+(\.\d+)?m?\b/g, '#'))
    const present = new Set(found.map(key))
    // gone for REPEAT_MS: forgotten, so it counts from one when it comes back
    for (const k of Object.keys(seen)) {
        const e = seen[k]
        if (!present.has(k) && now - (typeof e === 'number' ? e : e.at) > REPEAT_MS) delete seen[k]
    }
    const out: string[] = []
    for (const l of found) {
        const k = key(l)
        const old = seen[k]
        const e = typeof old === 'number' ? { at: old, n: 1 } : old ?? { at: 0, n: 0 }
        if (e.muted) {
            e.at = now
        } else if (now - e.at >= REPEAT_MS) {
            e.at = now
            if (++e.n > GIVE_UP) {
                e.muted = true
                out.push(`audit: repeated ${l.replace(/^audit: /, '').split(' // do:')[0]} // do: stop retrying it; tell the user once, with what was tried ${GIVE_UP} times, and say it will not be raised again until it changes`)
            } else out.push(l)
        }
        seen[k] = e
    }
    return out
}

export function auditNew(now = Date.now()): string[] {
    let seen: Seen = {}
    try {
        seen = JSON.parse(readFileSync(REPORTED, 'utf8'))
    } catch {}
    const fresh = limited(audit(now), seen, now)
    mkdirSync(COORD, { recursive: true })
    writeFileSync(REPORTED, JSON.stringify(seen))
    logFaults(fresh, now)
    return fresh
}

/** Repairs what needs no judgment. Each line says what was done; a repair that fails says nothing and
 *  the fault stays for `audit`. */
export function auditFix(now = Date.now()): string[] {
    const out: string[] = []
    const run = (script: string, ...a: string[]) => spawnSync('bun', [join(DIR, script), ...a], { encoding: 'utf8', cwd: REPO })
    for (const p of processes()) {
        if (!p.cwd || existsSync(p.cwd) || !p.cwd.startsWith(`${REPO}/`)) continue
        try {
            process.kill(p.pid, 'SIGTERM')
            out.push(`fixed: stopped pid ${p.pid} (${p.cmd}), left running in the removed folder ${p.cwd}`)
        } catch {}
    }
    // a session idle for an hour is ended and may come back, so its own are left for a day
    const running = new Set(readAgents().map(a => a.sessionId))
    // its script deleted, a shell belongs to no test still going: an hour is enough
    const dead = deadScripts(REPO).filter(p => p.secs > 3600)
    const left = running.size ? strays().filter(p => p.secs > STRAY_SECS && !running.has(p.session!)) : []
    stopAll([...left, ...dead])
    for (const p of dead) out.push(`fixed: stopped ${show(p)}, whose test and script are gone, ${Math.round(p.secs / 3600)}h old`)
    for (const p of left) out.push(`fixed: stopped ${show(p)}, which a test left running ${Math.round(p.secs / 3600)}h ago`)
    const mq = readMq()
    const cols = readTickets()
    if (mq?.merging) {
        const sha = landedSha(mq.merging.branch)
        if (sha && run('mq.ts', 'done', mq.merging.branch, '--sha', sha).status === 0)
            out.push(`fixed: ${mq.merging.branch} was already on main as ${sha.slice(0, 10)}; the queue now shows it landed // do: its tk land, sender message and mq roadmapped lines from mq status`)
    }
    if (mq && cols) {
        const agents = new Set(readAgents().map(a => a.sessionId))
        const inQueue = new Set([...(mq.merging ? [mq.merging] : []), ...mq.queued, ...mq.failed, ...mq.landed].map(s => s.branch))
        const worktrees = git('worktree', 'list', '--porcelain').stdout
        // never empty when it can be read: the session that started this is in it
        for (const t of agents.size ? cols.find(c => c.status === 'in progress')?.tickets ?? [] : []) {
            const id = sid(t.session)
            if (!t.branch || !id || agents.has(id) || inQueue.has(t.branch)) continue
            if (worktrees.includes(`branch refs/heads/${t.branch}\n`) || waitsFor(t.branch) || pausedUntil(t.branch) || runFinished(t.branch)) continue
            const ahead = git('rev-list', '--count', `main..refs/heads/${t.branch}`)
            if (ahead.status === 0 && ahead.stdout.trim() !== '0') continue
            if (run('tk.ts', 'release', t.ticket).status === 0)
                out.push(`fixed: ${t.ticket} went back to the queue: its session is gone and nothing was built on ${t.branch}`)
        }
    }
    const sync = run('project.ts', 'sync').stdout ?? ''
    for (const l of sync.split('\n').filter(l => l.trim() && /^sync: \S+ added /.test(l))) out.push(`fixed: overlay: ${l.replace(/^sync:\s*/, '')}`)
    logFaults(out, now)
    return out
}

if (import.meta.main)
    for (const l of process.argv.includes('--fix') ? auditFix() : process.argv.includes('--new') ? auditNew() : audit()) console.log(l)
