#!/usr/bin/env bun
// watch: the one background task a roadmap session keeps running. It uses no model: it sleeps, looks,
// repairs what a script can repair, and exits with lines only when the session has to act.
//   bun watch.ts                 for /roadmap (terminal or the app's Code tab)
//   bun watch.ts --coordinated   for /coordinated-roadmap: the same, and it also ends when a ticket is
//                                ready and there is room for it (coordinated-roadmap/scripts/capacity.ts)
// It ends, exit 0, with one line per thing to do:
//   slept 23:41 to 08:05 (8h 24m)        the computer slept and is properly awake again
//   audit: <kind> … // do: <command>     a fault no script can repair, with the evidence and the fix
//   slow: T<n> …                         a ticket whose time looks wrong
//   improved: … / improver failed: …     how a run of the hourly workflow improver ended (improver.ts); waits like `fixed:`
//   fixed: …                             what it repaired by itself since it started; relay each in one line
// A `fixed:` line ends it only when it carries a `// do:` step for the session; other repairs wait for
// the next reason to end, and are in .claude/coord/faults.jsonl meanwhile. It exits 1, with nothing to do, when the session that started
// it is gone. Start it again after every exit.
import { spawnSync } from 'node:child_process'
import { readFileSync as readHelp } from 'node:fs'
import { auditFix, auditNew } from './audit.ts'
import { isCheckDue, isOn, news, readCheck } from './improver.ts'
import { markWatcher } from './watcher.ts'
import { newlySlow, slowTickets } from './slow.ts'
import { tidyHourly } from './temps.ts'
import { PROJECT, readAgents, readMq, readTickets, REPO, typicalTimes } from './state.ts'

const TICK_MS = Number(process.env.WATCH_TICK_MS ?? 5000)
const CHECK_MS = Number(process.env.WATCH_CHECK_MS ?? 2 * 60_000)
const GAP_MS = Number(process.env.WATCH_GAP_MS ?? 60_000)
const SETTLE_MS = Number(process.env.WATCH_SETTLE_MS ?? 90_000)
const MAX_FAILED = 10

const clock = (t: number) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })

/** Finds a sleep from late ticks: sleep stops a timer but not the clock. A lid-closed laptop wakes for
 *  under a minute at a time, so the sleep is over only after SETTLE_MS of ticks with no gap. */
export function sleepWatch(start = Date.now(), gapMs = GAP_MS, settleMs = SETTLE_MS) {
    let last = start
    let from = 0
    let to = 0
    // `busy`: time since the last tick that the caller spent working, which is not sleep
    return (now = Date.now(), busy = 0): string | null => {
        if (now - last - busy > gapMs) {
            from ||= last
            to = now
        }
        last = now
        if (!from || now - to < settleMs) return null
        const min = Math.round((to - from) / 60_000)
        const line = `slept ${clock(from)} to ${clock(to)} (${min < 60 ? `${min}m` : `${Math.floor(min / 60)}h ${min % 60}m`})`
        from = to = 0
        return line
    }
}

/** Slow tickets, read from the Roadmap. Not for a caller that has already read it. */
// read once: a repo that turns the improver on restarts its watcher
const improves = isOn(REPO)
function slowLines(): string[] {
    const cols = readTickets()
    const mq = readMq()
    if (!cols || !mq || mq.paused) return []
    const by = (s: string) => cols.find(c => c.status === s)?.tickets ?? []
    return newlySlow(slowTickets(by('in progress'), mq, readAgents(), typicalTimes(by('landed')), Date.now()))
}

/** One look: repairs first, then the faults left. `wake` lines end the watcher, `fixed` lines wait. */
export function look(slow: () => string[] = slowLines): { wake: string[]; fixed: string[] } {
    const done = auditFix()
    // a repair that leaves the session a step to finish ends the watcher like a fault
    const todo = done.filter(l => l.includes(' // do: '))
    // the hourly workflow improver: a script decides whether a model has to look
    if (improves && isCheckDue(readCheck(REPO), Date.now())) spawnSync('bun', [`${import.meta.dir}/retro.ts`, 'hourly'], { cwd: REPO, timeout: 60_000 })
    tidyHourly(REPO, PROJECT.testTemp)
    return { wake: [...todo, ...auditNew(), ...slow()], fixed: [...done.filter(l => !todo.includes(l)), ...news(REPO)] }
}

async function main() {
    if (process.argv.includes('--help') || process.argv.includes('-h')) {
        // the lines under the shebang are the help; printing them starts no watcher
        console.log(readHelp(import.meta.path, 'utf8').split('\n').slice(1).filter((l, i, a) => a.slice(0, i + 1).every(x => x.startsWith('//'))).map(l => l.replace(/^\/\/ ?/, '')).join('\n'))
        return
    }
    if (process.argv.includes('--coordinated')) {
        const { main: capacity } = await import('../../coordinated-roadmap/scripts/capacity.ts')
        return capacity(['watch', ...process.argv.slice(2).filter(a => a !== '--coordinated')])
    }
    markWatcher(REPO)
    const parent = process.ppid
    const slept = sleepWatch()
    const fixed: string[] = []
    let failed = 0
    let checked = Date.now()
    let busy = 0
    for (;;) {
        await Bun.sleep(TICK_MS)
        // the session that started it is gone, so nobody would read the answer
        if (process.ppid !== parent) process.exit(1)
        const now = Date.now()
        const wake: string[] = []
        const s = slept(now, busy)
        busy = 0
        if (s) wake.push(s)
        if (now - checked >= CHECK_MS) {
            checked = now
            try {
                const r = look()
                busy = Date.now() - now
                failed = 0
                fixed.push(...r.fixed)
                wake.push(...r.wake)
            } catch (e) {
                if (++failed >= MAX_FAILED) {
                    console.log(`watch: ${MAX_FAILED} looks in a row failed: ${(e as Error).message} // do: run bun ${import.meta.dir}/audit.ts by hand and read its error`)
                    process.exit(0)
                }
            }
        }
        if (wake.length) {
            for (const l of [...wake, ...fixed]) console.log(l)
            process.exit(0)
        }
    }
}

if (import.meta.main) await main()
