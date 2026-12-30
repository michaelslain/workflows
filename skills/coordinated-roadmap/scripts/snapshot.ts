#!/usr/bin/env bun
// snapshot: what the dashboard page in the Claude project shows, as JSON. Read-only.
//   snapshot.ts [--project <slug>]     {"page": "<artifact slug or null>", "data": {...}, "more": [{"page", "doc", "data"}]}
// `data` is the roadmap panel's document (`dashboard/now`). `more` holds the artifact's other documents: the
// list of panels the shell draws, and each other panel's data (panels.ts says what a project's panels are).
// Same readers and estimates as the terminal dashboard (roadmap/scripts/state.ts). Times are whole
// minutes since the epoch in ms, so a snapshot changes only when something did.
import { overlayFile } from '../../roadmap/scripts/project.ts'
import { existsSync, readFileSync } from 'node:fs'
import { readAsks } from './asks.ts'
import { busy, tree } from '../../roadmap/scripts/tree.ts'
import { readFont, readPanels } from './panels.ts'
import { readJobs } from './jobs.ts'
import { efficiencyNow, pace, readReadings, usageStop } from './usage.ts'
import { join } from 'node:path'
import { isCloud,
    PROJECT, allDone, askLinks, landedPerHour, linksFor, pausedUntil, progressOf, queueSlots, readAgents, readMachine, readMq, readTickets, short, splitQueued, startOf, turnTimes, typicalTimes, waitsOn,
} from '../../roadmap/scripts/state.ts'

const MIN = 60_000
const round = (t: number) => Math.round(t / MIN) * MIN
const config = overlayFile(PROJECT.slug, 'coordinated.json')
const pages: { dashboardPage?: string | null; look?: unknown } = existsSync(config) ? JSON.parse(readFileSync(config, 'utf8')) : {}
const page = pages.dashboardPage ?? null
/** A font as the page reads it: which staged file holds which face. */
const pageFont = (f: { family: string; fallback: string; faces: { file: string; weight: number; style: string }[] }) => ({ family: f.family, fallback: f.fallback, faces: f.faces.map(({ file, weight, style }) => ({ file, weight, style })) })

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
// where each ticket is built, said only in a project that builds in both places
const both = PROJECT.tickets === 'cloud' || running.some(t => isCloud(t.session))
const data = {
    name: PROJECT.name,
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
        return { ...brief(t), where: both ? (isCloud(t.session) ? 'cloud' : 'local') : null, about: t.about ?? '', kind: p.kind, needs: p.kind === 'built' ? p.needs : null, until: p.kind === 'paused' ? p.until : p.kind === 'built' && t.branch ? pausedUntil(t.branch) : null, links: p.kind === 'built' && t.branch ? linksFor(t.branch) : [], at, startedAt: started === null ? null : round(started) }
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
    // the page shows tickets per 1% of the week's usage, and tickets an hour only where no usage is recorded
    perPoint: efficiencyNow(landed.flatMap(t => (t.landedAt ? [Date.parse(t.landedAt)] : [])), readReadings(), now),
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
    // the project's coordinator starts every session here and runs in the Claude app, where this computer cannot see it
    root: { title: 'Coordinator', where: 'in the Claude app' },
    sessions: nodes.map(n => ({
        role: n.role, ticket: n.ticket ?? '', title: n.title, state: n.state, model: n.model, doing: n.doing, startedAt: n.cloud && n.startedAt ? round(n.startedAt) : n.startedAt ?? null, where: both && n.role === 'ticket' ? (n.cloud ? 'cloud' : 'local') : null, finished: n.finished,
        agents: n.agents.filter(a => a.state === 'running').map(a => ({ id: a.id, parent: a.parent ?? null, type: a.type, what: a.what, model: a.model, startedAt: a.startedAt })),
    })),
}
// every panel but the roadmap, and the list of panels itself, each as one document of the same artifact
const panels = readPanels(PROJECT.slug)
const more: { page: string; doc: string; data: unknown }[] = []
if (page) {
    more.push({ page, doc: 'dashboard/panels', data: { look: pages.look ?? null, font: (f => f && { ...pageFont(f), headings: f.headings && pageFont(f.headings) })(readFont(PROJECT.slug)), panels: panels.map(p => ({ name: p.name, title: p.title, file: p.file, doc: p.doc })) } })
    for (const p of panels) {
        if (p.name === 'agents') more.push({ page, doc: p.doc, data: agentTree })
        if (p.name === 'scheduled') more.push({ page, doc: p.doc, data: { jobs: readJobs(PROJECT, now) } })
        if (!p.script) continue
        // a project's script that fails leaves its panel as it was, and the others go on
        const r = Bun.spawnSync(['bun', p.script], { timeout: 10_000 })
        try {
            if (r.exitCode === 0) more.push({ page, doc: p.doc, data: JSON.parse(r.stdout.toString()) })
        } catch {}
    }
}
console.log(JSON.stringify({ page, data, more }))
