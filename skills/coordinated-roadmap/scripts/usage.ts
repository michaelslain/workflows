#!/usr/bin/env bun
// usage: paces tickets so the weekly plan limit lasts until it resets.
//   bun usage.ts log <percent used> <resets at, ISO> [--building N] [--at <ISO>]
//                                  record one reading of the weekly all-models limit; the dashboard mod
//                                  logs one when the figure moves, a session can log get_usage's
//   bun usage.ts                   the pace now, one line
// Readings go to <main checkout>/.claude/coord/usage.jsonl with how many tickets were building, so the
// burn per ticket-hour is measured, never assumed.
import { overlayFile } from '../../roadmap/scripts/project.ts'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PROJECT, readTickets, REPO, runFinished, waitsFor, pausedUntil } from '../../roadmap/scripts/state.ts'

export type Reading = { at: number; pct: number; resetsAt: string; building: number }
export const USAGE = join(REPO, '.claude/coord/usage.jsonl')
// kept back for the roadmap thread, the coordinator and the user's own chats, in points of the week
export const RESERVE = 5
// readings this far back measure the burn; older ones describe a different mix of tickets
const WINDOW_MS = 6 * 3600_000
// a gap longer than this between readings (the Mac asleep overnight, the app closed) is not counted; the mod
// logs every 15 minutes while it runs, so a longer gap is time nothing was measured
const GAP_MS = 3 * 3600_000
const H = 3600_000

// a one-off weekly share at which every ticket parks (roadmap-projects/<slug>/coordinated.json usageStop: { pct, until }),
// null when none is set or its `until` has passed
export function usageStop(): number | null {
    const f = overlayFile(PROJECT.slug, 'coordinated.json')
    const s = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')).usageStop : null
    if (!s || typeof s.pct !== 'number') return null
    return s.until && Date.now() >= Date.parse(s.until) ? null : s.pct
}

export function readReadings(): Reading[] {
    if (!existsSync(USAGE)) return []
    return rising(
        readFileSync(USAGE, 'utf8')
            .split('\n')
            .flatMap(l => {
                try {
                    return l ? [JSON.parse(l) as Reading] : []
                } catch {
                    return []
                }
            }),
    )
}

/** A share of the week cannot fall before its reset: sessions log figures of different ages, so each reading
 *  is at least the highest one before it in the same week. */
export function rising(readings: Reading[]): Reading[] {
    let top = 0
    let week = ''
    return readings.map(r => {
        if (r.resetsAt !== week) [week, top] = [r.resetsAt, 0]
        top = Math.max(top, r.pct)
        return r.pct === top ? r : { ...r, pct: top }
    })
}

/** tickets building now: in progress, not paused, not waiting on the user, not finished */
export function buildingNow(): number {
    const cols = readTickets()
    if (!cols) return 0
    return cols[1].tickets.filter(t => !t.branch || !(pausedUntil(t.branch) || waitsFor(t.branch) || runFinished(t.branch))).length
}

// a reading is a whole percent, so under this many points the rounding alone moves the figure by a tenth or more
const MIN_POINTS = 10
const WEEK_MS = 7 * 24 * H
export type Efficiency = { perPoint: number; landed: number; points: number }

/** Points of the weekly limit used up to `t`, counted on through the resets. */
function usedUpTo(readings: Reading[], t: number): number {
    let sum = 0
    let last: Reading | null = null
    for (const r of readings) {
        if (r.at > t) break
        if (last) sum += r.resetsAt === last.resetsAt ? Math.max(0, r.pct - last.pct) : r.pct
        last = r
    }
    return sum
}

/** Tickets landed per 1% of the week's usage between two moments, two decimals. The limit is one for everything the
 *  user does with Claude, their chats and other projects included. null when the readings do not reach back to
 *  `from`, or too little was used to tell. */
export function efficiency(landedAt: number[], readings: Reading[], from: number, to: number): Efficiency | null {
    const sorted = [...readings].sort((a, b) => a.at - b.at)
    if (!sorted.length || sorted[0].at > from) return null
    const points = usedUpTo(sorted, to) - usedUpTo(sorted, from)
    const landed = landedAt.filter(t => t > from && t <= to).length
    return points < MIN_POINTS ? null : { perPoint: Math.round((100 * landed) / points) / 100, landed, points }
}

/** The last seven days and the seven days that ended a week ago: a week holds enough points for a steady figure. */
export function efficiencyNow(landedAt: number[], readings: Reading[], now: number) {
    const last = efficiency(landedAt, readings, now - WEEK_MS, now)
    return last && { ...last, before: efficiency(landedAt, readings, now - 2 * WEEK_MS, now - WEEK_MS)?.perPoint ?? null }
}

export type Pace = {
    pct: number
    resetsAt: string
    hoursLeft: number
    // points of the week used per hour lately, and per building ticket-hour; null before an hour of readings
    perHour: number | null
    perTicketHour: number | null
    // points per hour that last until the reset with RESERVE kept back
    budget: number
    projected: number | null
    // how many tickets that budget holds in all, null before there is a measurement
    tickets: number | null
}

export function pace(readings: Reading[], now: number): Pace | null {
    const last = readings.at(-1)
    if (!last) return null
    const hoursLeft = Math.max(0.1, (Date.parse(last.resetsAt) - now) / H)
    // the user's weekly stop when set, else everything but the reserve
    const budget = Math.max(0, ((usageStop() ?? 100 - RESERVE) - last.pct) / hoursLeft)
    // one week's readings only: a reset starts the count again
    const week = readings.filter(r => r.resetsAt === last.resetsAt && now - r.at <= WINDOW_MS)
    let points = 0
    let hours = 0
    let ticketHours = 0
    for (let i = 1; i < week.length; i++) {
        const a = week[i - 1]
        const b = week[i]
        const dt = b.at - a.at
        if (dt <= 0 || dt > GAP_MS || b.pct < a.pct) continue
        points += b.pct - a.pct
        hours += dt / H
        ticketHours += ((a.building + b.building) / 2) * (dt / H)
    }
    const measured = hours >= 1 && ticketHours >= 1
    const perHour = measured ? points / hours : null
    const perTicketHour = measured ? points / ticketHours : null
    return {
        pct: last.pct,
        resetsAt: last.resetsAt,
        hoursLeft,
        perHour,
        perTicketHour,
        budget,
        projected: perHour === null ? null : Math.round(last.pct + perHour * hoursLeft),
        tickets: perTicketHour ? Math.floor(budget / perTicketHour) : null,
    }
}

export const describe = (p: Pace) =>
    `${p.pct}% of the week used, resets in ${Math.round(p.hoursLeft)}h; ` +
    (p.perTicketHour === null
        ? 'no hour of readings yet to measure the burn'
        : `${p.perHour!.toFixed(1)} points an hour lately, ${p.perTicketHour.toFixed(2)} a ticket-hour; ` +
          `${p.budget.toFixed(2)} an hour lasts until the reset under ${usageStop() ?? 100 - RESERVE}%, ${p.tickets} tickets at once` +
          (p.projected! > 100 ? ` (at this rate it runs out in ${Math.round((100 - p.pct) / p.perHour!)}h)` : ` (at this rate ${p.projected}% by the reset)`))

if (import.meta.main) {
    const [cmd, pct, resetsAt] = process.argv.slice(2)
    const flag = (n: string) => {
        const i = process.argv.indexOf(`--${n}`)
        return i > 0 ? process.argv[i + 1] : undefined
    }
    if (cmd === 'log') {
        const p = Number(pct)
        if (!(p >= 0 && p <= 100) || !resetsAt || Number.isNaN(Date.parse(resetsAt))) {
            console.error('usage: log <percent used> <resets at, ISO> [--building N] [--at ISO]')
            process.exit(1)
        }
        const at = flag('at') ? Date.parse(flag('at')!) : Date.now()
        const building = flag('building') !== undefined ? Number(flag('building')) : buildingNow()
        // resetsAt rounded to the minute: the app reports 06:59:59.901 and 07:00 for the same reset
        const reset = new Date(Math.round(Date.parse(resetsAt) / 60_000) * 60_000).toISOString()
        appendFileSync(USAGE, JSON.stringify({ at, pct: p, resetsAt: reset, building }) + '\n')
        console.log(`logged ${p}% with ${building} building`)
    } else if (!cmd) {
        const p = pace(readReadings(), Date.now())
        console.log(p ? describe(p) : 'no usage readings yet: bun usage.ts log <percent> <resets at>')
    } else {
        console.error(`unknown command ${cmd}: log, or nothing`)
        process.exit(1)
    }
}
