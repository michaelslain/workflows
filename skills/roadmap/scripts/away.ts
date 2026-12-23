#!/usr/bin/env bun
// away: when no work could happen on this computer, so estimates count only time that was worked.
//   bun away.ts [<hours>]     the away times of the last <hours> (24), one per line
// Away is the computer asleep (macOS's power log), or every Claude session silent for QUIET_MIN: the
// internet was down, the battery ran out, or nothing was running. What was read is kept in CACHE, so a
// call reads only what the sessions wrote since the last one; the power log itself goes back a week.
import { spawnSync } from 'node:child_process'
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const MIN = 60_000
// Measured 2026-12-14 on 90 landed tickets: predicting the rest of a half-built ticket was off by 18m on
// average at 5 minutes, 65m at 10, 155m at 20.
const QUIET_MIN = 5
const CACHE = process.env.AWAY_CACHE ?? join(homedir(), '.cache/claude-roadmap/away.json')
const SESSIONS = join(homedir(), '.claude/projects')
const CHUNK = 32 * 1024 * 1024

export type Span = [number, number]
// `read`: how far each session file was read; `minutes`: minutes since the epoch in which a session wrote
type Cache = { read: Record<string, number>; minutes: number[]; wake: string; asleep: Span[] }

function load(): Cache {
    try {
        return JSON.parse(readFileSync(CACHE, 'utf8'))
    } catch {
        return { read: {}, minutes: [], wake: '', asleep: [] }
    }
}

/** The power log's sleeps. A lid-closed Mac wakes for seconds at a time (DarkWake); those stay asleep. */
export function sleepsOf(log: string): Span[] {
    const out: Span[] = []
    let from = 0
    for (const l of log.split('\n')) {
        const m = l.match(/^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) ([-+]\d\d)(\d\d) (Sleep|Wake)\s/)
        if (!m) continue
        const at = Date.parse(`${m[1]}T${m[2]}${m[3]}:${m[4]}`)
        if (m[5] === 'Sleep' && l.includes('Entering Sleep')) from ||= at
        else if (m[5] === 'Wake' && from && l.includes('Wake from')) {
            if (at - from >= MIN) out.push([from, at])
            from = 0
        }
    }
    return out
}

export function merge(spans: Span[]): Span[] {
    const out: Span[] = []
    for (const [a, b] of [...spans].sort((x, y) => x[0] - y[0])) {
        const last = out.at(-1)
        if (last && a <= last[1]) last[1] = Math.max(last[1], b)
        else out.push([a, b])
    }
    return out
}

/** The stretches of at least QUIET_MIN with no session writing, up to `now`. */
export function quietOf(minutes: number[], now: number): Span[] {
    const out: Span[] = []
    const ends = [...minutes, Math.floor(now / MIN)]
    for (let i = 1; i < ends.length; i++) if (ends[i] - ends[i - 1] > QUIET_MIN) out.push([(ends[i - 1] + 1) * MIN, ends[i] * MIN])
    return out
}

function readNew(c: Cache, now: number): boolean {
    const minutes = new Set(c.minutes)
    const before = minutes.size
    let moved = false
    for (const rel of existsSync(SESSIONS) ? (readdirSync(SESSIONS, { recursive: true }) as string[]) : []) {
        if (!rel.endsWith('.jsonl')) continue
        const file = join(SESSIONS, rel)
        let size = 0
        try {
            size = statSync(file).size
        } catch {
            continue
        }
        let at = c.read[rel] ?? 0
        if (size <= at) continue
        moved = true
        const fd = openSync(file, 'r')
        // a little before the last end, so a time written across two reads is still found
        for (at = Math.max(0, at - 64); at < size; at += CHUNK) {
            const buf = Buffer.alloc(Math.min(CHUNK + 64, size - at))
            readSync(fd, buf, 0, buf.length, at)
            for (const m of buf.toString('latin1').matchAll(/"timestamp":"(\d{4}-\d\d-\d\dT\d\d:\d\d)/g)) {
                const t = Date.parse(`${m[1]}:00Z`)
                if (t <= now) minutes.add(t / MIN)
            }
        }
        closeSync(fd)
        c.read[rel] = size
    }
    if (minutes.size > before) c.minutes = [...minutes].sort((a, b) => a - b)
    return moved
}

let known: Span[] | null = null

/** Every away time on record, oldest first. Read once per process, then again after `refresh`. */
export function awaySpans(now = Date.now()): Span[] {
    if (known) return known
    const c = load()
    let moved = readNew(c, now)
    const wake = spawnSync('sysctl', ['-n', 'kern.waketime'], { encoding: 'utf8' }).stdout?.trim() ?? ''
    if (wake && wake !== c.wake) {
        const log = spawnSync('pmset', ['-g', 'log'], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }).stdout ?? ''
        c.asleep = merge([...c.asleep, ...sleepsOf(log)])
        c.wake = wake
        moved = true
    }
    if (moved) {
        mkdirSync(dirname(CACHE), { recursive: true })
        writeFileSync(`${CACHE}.${process.pid}.tmp`, JSON.stringify(c))
        renameSync(`${CACHE}.${process.pid}.tmp`, CACHE)
    }
    return (known = merge([...c.asleep, ...quietOf(c.minutes, now)]))
}

const secOf = (s: string) => Number(s.match(/sec = (\d+)/)?.[1] ?? NaN) * 1000

/** How long the computer has been properly awake, from the kernel's last sleep and last full wake
 *  (`sysctl -n kern.sleeptime kern.waketime`, two lines). 0 while it sleeps, a lid-closed wake of a few
 *  seconds included: that wake enters no new full wake, so the last sleep is the later of the two.
 *  Infinity where the kernel has neither (not macOS). A check that measures an age calls a thing late
 *  only once the computer has been awake that long, since nothing could have happened while it slept. */
export function awakeMs(now = Date.now(), out = spawnSync('sysctl', ['-n', 'kern.sleeptime', 'kern.waketime'], { encoding: 'utf8' }).stdout ?? ''): number {
    const [slept, woke] = out.trim().split('\n').map(secOf)
    if (!Number.isFinite(slept) || !Number.isFinite(woke)) return Infinity
    return slept > woke ? 0 : Math.max(0, now - woke)
}

/** Forget what was read, so the next call looks again (a dashboard that stays open). */
export const refreshAway = () => void (known = null)

/** How much of `from` to `to` was away. */
export const awayIn = (from: number, to: number, spans = awaySpans()) =>
    spans.reduce((sum, [a, b]) => sum + Math.max(0, Math.min(b, to) - Math.max(a, from)), 0)

/** Time worked between `from` and `to`. */
export const workedIn = (from: number, to: number, spans = awaySpans()) => Math.max(0, to - from - awayIn(from, to, spans))

if (import.meta.main) {
    const since = Date.now() - Number(process.argv[2] ?? 24) * 60 * MIN
    const t = (ms: number) => new Date(ms).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
    for (const [a, b] of awaySpans()) if (b > since) console.log(`${t(a)} to ${t(b)}  ${Math.round((b - a) / MIN)}m`)
}
