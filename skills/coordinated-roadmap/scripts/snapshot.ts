#!/usr/bin/env bun
// snapshot: what the dashboard page in the Claude project shows, as JSON. Read-only.
//   snapshot.ts [--project <slug>]     {"page": "<artifact slug or null>", "data": {...}, "more": [{"page", "data"}]}
// `more` holds the other live pages: the agent tree (`agentsPage`) and each of the project's own
// (`livePages`: a page and the script in the project's overlay that prints its data), when it has any.
// Same readers and estimates as the terminal dashboard (roadmap/scripts/state.ts). Times are whole
// minutes since the epoch in ms, so a snapshot changes only when something did.
import { overlayFile } from '../../roadmap/scripts/project.ts'
import { existsSync, readFileSync } from 'node:fs'
import { readAsks } from './asks.ts'
import { busy, tree } from '../../roadmap/scripts/tree.ts'
import { pace, readReadings, usageStop } from './usage.ts'
import { join } from 'node:path'
import {
    PROJECT, allDone, askLinks, landedPerHour, linksFor, pausedUntil, progressOf, queueSlots, readAgents, readMachine, readMq, readTickets, short, splitQueued, startOf, turnTimes, typicalTimes, waitsOn,
} from '../../roadmap/scripts/state.ts'

const MIN = 60_000
const round = (t: number) => Math.round(t / MIN) * MIN
const config = overlayFile(PROJECT.slug, 'coordinated.json')
const pages: { dashboardPage?: string | null; agentsPage?: string | null; livePages?: { page: string; script: string }[]; panels?: { title: string; page: string }[] | null } = existsSync(config) ? JSON.parse(readFileSync(config, 'utf8')) : {}
const page = pages.dashboardPage ?? null

const now = Date.now()
const cols = readTickets()
const mq = readMq()
if (!cols || !mq) {
    console.error("snapshot: can't read the Roadmap or the merge queue")
    process.exit(1)
}
const [queued, running, landed] = cols.map(c => c.tickets)
const agents = readAgents()
const typical = typicalTimes(landed)
const slots = queueSlots(mq)
const { asks, ready, waiting, backBurner } = splitQueued(queued)
const done = allDone(running, mq, agents, typical, now)
const brief = (t: { ticket: string; title: string }) => ({ ticket: t.ticket, title: t.title })

const nodes = tree(now, running, agents)

// rounded, so the page is not rewritten for every flicker
const pc = readMachine()
const gib = (b: number) => Math.round(b / 1024 ** 3)
const data = {
    name: PROJECT.name,
    // the other panels the dashboard shows as tiles beside the roadmap: the project's own list, or the agent tree alone
    panels: pages.panels ?? (pages.agentsPage ? [{ title: 'Agents', page: pages.agentsPage }] : []),
    computer: pc && {
        cpu: Math.round(pc.cpu * 20) * 5,
        load: Math.round(pc.load * 10) / 10,
        cores: pc.cores,
        memUsed: gib(pc.memUsed),
        memTotal: gib(pc.memTotal),
        diskFree: Math.round(pc.diskFree / 1e9),
        diskTotal: Math.round(pc.diskTotal / 1e9),
    },
    building: running.map(t => {
        const p = progressOf(t, slots, agents, typical, now)
        const started = startOf(t, now)
        const at = 'at' in p && p.at !== null ? round(p.at) : null
        return { ...brief(t), about: t.about ?? '', kind: p.kind, needs: p.kind === 'built' ? p.needs : null, until: p.kind === 'paused' ? p.until : p.kind === 'built' && t.branch ? pausedUntil(t.branch) : null, links: p.kind === 'built' && t.branch ? linksFor(t.branch) : [], at, startedAt: started === null ? null : round(started) }
    }),
    // the agents each session has running, to the minute rounded to five so the page is not rewritten each tick
    agents: busy(nodes).flatMap(n => n.agents.map(a => ({ ticket: n.ticket ?? '', title: `${a.type}${a.what ? `: ${a.what}` : ''}`, model: a.model, minutes: Math.round(a.minutes / 5) * 5 }))),
    ready: ready.map(brief),
    waiting: waiting.map(t => ({ ...brief(t), on: waitsOn(t) })),
    asks: asks.map(t => ({ ...brief(t), question: short(t.reason) || t.title, links: askLinks(t.ticket) })),
    outside: readAsks().map(a => ({ ticket: /^[A-Z]{1,3}\d+$/.test(a.id) ? a.id : '', title: a.title, ask: a.ask, links: a.links, held: a.held, kind: a.kind ?? 'question' })),
    backBurner: backBurner.map(t => ({ ...brief(t), why: short(t.reason) })),
    queue: {
        paused: !!mq.paused,
        fixingMain: !!mq.fixingMain,
        pushing: mq.push ? round(mq.push.endsAt) : null,
        unpushed: mq.aheadOfOrigin,
        rows: [...slots.values()].map(s => ({ branch: s.branch, ticket: s.ticket, at: s.held ? null : round(s.endsAt), merging: s === mq.merging })),
        failed: mq.failed.map(f => f.branch),
    },
    landed: landed
        .filter(t => t.landedAt && now - Date.parse(t.landedAt) < 24 * 60 * MIN)
        .sort((a, b) => Date.parse(b.landedAt!) - Date.parse(a.landedAt!))
        .map(t => ({ ...brief(t), at: Date.parse(t.landedAt!) })),
    perHour: landedPerHour(landed, now),
    turns: turnTimes([...running, ...landed], now),
    usage: (() => {
        const u = pace(readReadings(), now)
        if (!u) return null
        const verdict = u.perHour === null ? null : u.perHour > u.budget ? 'ahead' : 'behind'
        return { stop: usageStop(), pct: u.pct, resetsAt: Date.parse(u.resetsAt), perHour: u.perHour === null ? null : Math.round(u.perHour * 10) / 10, projected: u.projected, runsOutAt: u.perHour && u.projected! > 100 ? round(now + ((100 - u.pct) / u.perHour) * 3600_000) : null, budget: Math.round(u.budget * 10) / 10, pace: verdict }
    })(),
    done: done && { at: round(done.at), late: done.late },
}
// the agent tree: the sessions, and under each the agents it has running now
const agentTree = {
    name: PROJECT.name,
    sessions: nodes.map(n => ({
        role: n.role, ticket: n.ticket ?? '', title: n.title, state: n.state, model: n.model, doing: n.doing, startedAt: n.startedAt ?? null, finished: n.finished,
        agents: n.agents.filter(a => a.state === 'running').map(a => ({ id: a.id, parent: a.parent ?? null, type: a.type, what: a.what, model: a.model, startedAt: a.startedAt })),
    })),
}
const more: { page: string; data: unknown }[] = pages.agentsPage ? [{ page: pages.agentsPage, data: agentTree }] : []
for (const own of pages.livePages ?? []) {
    // a project's script that fails leaves its page as it was, and the other pages go on
    const r = Bun.spawnSync(['bun', overlayFile(PROJECT.slug, own.script)], { timeout: 10_000 })
    try {
        if (r.exitCode === 0) more.push({ page: own.page, data: JSON.parse(r.stdout.toString()) })
    } catch {}
}
console.log(JSON.stringify({ page, data, more }))
