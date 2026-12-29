#!/usr/bin/env bun
// slow: tickets being built whose time looks wrong, so the roadmap session finds out why.
//   slow.ts [--project <slug>]         every one, one line each; nothing when all look normal
//   slow.ts new [--project <slug>]     only what was not printed by `new` before, and records it
// A ticket is named when the time it has worked is longer than three in four of the newest landed tickets of
// its mode took, and again when it is then past its own estimate too: a missed estimate inside the usual time
// is a wrong guess, not a slow ticket. What it says is left never names it: a session guesses long,
// and a long guess on a ticket that has just started is no sign of trouble. Time the computer was away
// does not count. `new` names a ticket again only when its time worked has grown by that much once more.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { withFileLock } from './lock.ts'
import {
    type Agent, type Mq, type Ticket, type Typical, PROJECT, REPO, bucket, ownEta, progressOf, queueSlots, isCloud, readAgents, readMq, readTickets, sid, startOf,
    typicalTimes,
} from './state.ts'

const COORD = join(REPO, '.claude/coord')
const SEEN = join(COORD, 'slow-seen.json')
const MIN = 60_000
const dur = (ms: number) => {
    const m = Math.round(ms / MIN)
    return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`
}

// Newest landed tickets the usual time is taken over. Measured on 233 landings, each judged by those before it:
// over every ticket ever landed 44% of the newest third were named, over the newest 20 26%, where one in four is meant.
const NEWEST = 20

export type Slow = { key: string; why: string }

/** Why one ticket looks slow. `all` is how long landed tickets of its mode took, oldest first, `ownAt` its own estimate. */
export function slowOf(spent: number, ownAt: number | null, all: number[], now: number): Slow[] {
    const out: Slow[] = []
    const newest = all.slice(-NEWEST).sort((a, b) => a - b)
    const usual = newest[Math.floor(newest.length * 0.75)]
    const left = ownAt === null ? 0 : Math.max(0, ownAt - now)
    if (usual && spent > usual)
        out.push({
            key: `long ${Math.floor(spent / usual)}`,
            why: `${dur(spent)} worked${left ? ` and it says ${dur(left)} left` : ''}; three in four of the newest tickets took under ${dur(usual)} in all`,
        })
    if (ownAt !== null && now > ownAt && !(usual && spent <= usual))
        out.push({ key: `late ${usual ? Math.floor(spent / usual) : 1}`, why: `${dur(now - ownAt)} past its own estimate` })
    return out
}

export function slowTickets(running: Ticket[], mq: Mq, agents: Agent[], typical: Typical, now: number): (Slow & { ticket: string; session: string })[] {
    const slots = queueSlots(mq)
    return running.flatMap(t => {
        const p = progressOf(t, slots, agents, typical, now)
        const started = startOf(t, now)
        // waiting for the user or for its merge says nothing about the work
        if ((p.kind !== 'own' && p.kind !== 'usual') || started === null) return []
        const a = agents.find(x => x.sessionId === sid(t.session))
        const session = a ? `${a.name} ${a.status}` : isCloud(t.session) ? 'a cloud thread: ask through the coordinator' : 'session not running'
        const own = t.branch ? ownEta(t.branch) : null
        return slowOf(now - started, own?.at ?? null, typical[bucket(t.mode)]?.all ?? [], now).map(s => ({ ...s, ticket: t.ticket, session }))
    })
}

/** The lines not handed out before, recorded so each is printed once. */
export function newlySlow(found: ReturnType<typeof slowTickets>): string[] {
    const fail = (m: string): never => {
        throw new Error(m)
    }
    return withFileLock(join(COORD, 'slow-seen.lock'), fail, () => {
        let seen: string[] = []
        try {
            seen = JSON.parse(readFileSync(SEEN, 'utf8'))
        } catch {}
        const id = (s: (typeof found)[number]) => `${s.ticket} ${s.key}`
        const fresh = found.filter(s => !seen.includes(id(s)))
        if (fresh.length) {
            mkdirSync(COORD, { recursive: true })
            writeFileSync(`${SEEN}.tmp`, JSON.stringify([...seen, ...fresh.map(id)].slice(-500)) + '\n')
            renameSync(`${SEEN}.tmp`, SEEN)
        }
        return fresh.map(lineOf)
    })
}

export const lineOf = (s: ReturnType<typeof slowTickets>[number]) => `slow: ${s.ticket} (${s.session}): ${s.why}`

if (import.meta.main) {
    const cols = readTickets()
    const mq = readMq()
    const agents = readAgents()
    if (!cols || !mq || !agents.length) {
        console.error(`slow: can't read ${!cols ? 'the Roadmap' : !mq ? 'the merge queue' : 'the live sessions'} of ${PROJECT.slug}`)
        process.exit(1)
    }
    const found = slowTickets(cols[1].tickets, mq, agents, typicalTimes(cols[2].tickets), Date.now())
    for (const l of process.argv.includes('new') ? newlySlow(found) : found.map(lineOf)) console.log(l)
}
