#!/usr/bin/env bun
// tree: who is working on the project right now, as a tree: the roadmap session, each ticket's
// session, and the agents each session started. Read-only, from what is on disk.
//
//   bun tree.ts [--project <slug>] [--all] [--json]
//
// Sources: the roadmap claim (mq), each ticket's claim (`tk list`), `claude agents --json` (which
// sessions run), each ticket file's `Doing:` line (tk stage), and each session's transcript folder:
// `<session>/subagents/agent-*.meta.json` names an agent's type, model and whether it finished, and
// the transcript beside it gives when it started and what it did last. --all also lists agents that
// finished; without it they are counted.
import { existsSync, openSync, readSync, closeSync, fstatSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { REPO, type Agent, type Ticket, pausedUntil, readAgents, readTickets, roadmapSessionId, runFinished, sid, transcriptsOf, waitsFor } from './state.ts'

export type Sub = { type: string; what: string; model: string; state: 'running' | 'done'; minutes: number; last: string; id?: string; parent?: string; startedAt?: number; endedAt?: number }
export type Node = {
    role: 'roadmap' | 'ticket'
    ticket?: string
    title: string
    session: string | null
    state: 'working' | 'idle' | 'waiting for you' | 'paused' | 'built' | 'gone' | 'unknown'
    model: string
    doing: string
    thread?: string
    minutes: number | null
    startedAt?: number
    agents: Sub[]
    /** The agents that finished, the one that ended last first. */
    done: Sub[]
    finished: number
}

/** The last `bytes` of a file as text: a transcript can be hundreds of megabytes. */
function tail(file: string, bytes = 200_000): string {
    const fd = openSync(file, 'r')
    try {
        const size = fstatSync(fd).size
        const len = Math.min(size, bytes)
        const buf = Buffer.alloc(len)
        readSync(fd, buf, 0, len, size - len)
        return buf.toString('utf8')
    } finally {
        closeSync(fd)
    }
}
const head = (file: string) => {
    const fd = openSync(file, 'r')
    try {
        const buf = Buffer.alloc(4000)
        return buf.toString('utf8', 0, readSync(fd, buf, 0, 4000, 0))
    } finally {
        closeSync(fd)
    }
}
const short = (model: string) => model.replace(/^claude-/, '').replace(/-\d{8}$/, '')
/** The model of a transcript's last reply, and the last tool it called. */
export function lastOf(text: string): { model: string; tool: string } {
    const models = [...text.matchAll(/"model":"([^"]+)"/g)].map(m => m[1]).filter(m => m !== '<synthetic>')
    const tools = [...text.matchAll(/"type":"tool_use","id":"[^"]+","name":"([^"]+)"/g)].map(m => m[1])
    return { model: short(models.at(-1) ?? ''), tool: tools.at(-1) ?? '' }
}

/** When each of these agents last ended, from the notices in its session's transcript: a stopped agent gets
 *  no finished mark in its own files. */
export function endsOf(text: string, ids: string[]): Map<string, number> {
    const out = new Map<string, number>()
    for (const line of text.split('\n')) {
        if (!line.includes('<task-id>') || !/<status>(completed|failed|killed)</.test(line)) continue
        const at = Date.parse(line.match(/"timestamp":"([^"]+)"/)?.[1] ?? '')
        for (const id of ids) if (line.includes(`<task-id>${id}</task-id>`) && at > (out.get(id) ?? 0)) out.set(id, at)
    }
    return out
}

/** The agents a session started, from its transcript folder. */
export function subsOf(transcript: string, now: number): Sub[] {
    const dir = join(transcript.replace(/\.jsonl$/, ''), 'subagents')
    if (!existsSync(dir)) return []
    const files = readdirSync(dir).filter(f => f.endsWith('.meta.json'))
    const idOf = (f: string) => f.replace(/^agent-/, '').replace(/\.meta\.json$/, '')
    const ends = existsSync(transcript) ? endsOf(tail(transcript, 6_000_000), files.map(idOf)) : new Map<string, number>()
    return files
        .flatMap(f => {
            const log = join(dir, f.replace(/\.meta\.json$/, '.jsonl'))
            let meta: { agentType?: string; description?: string; model?: string; pickedEffortModel?: string; finished?: boolean; parentAgentId?: string }
            try {
                meta = JSON.parse(readFileSync(join(dir, f), 'utf8'))
            } catch {
                return []
            }
            if (!existsSync(log)) return []
            const started = Date.parse(head(log).match(/"timestamp":"([^"]+)"/)?.[1] ?? '') || statSync(log).mtimeMs
            const ended = statSync(log).mtimeMs
            // an agent with no finished mark whose transcript has been still for an hour died with its session
            // one that ended and wrote again since was resumed
            const running = !meta.finished && now - ended < 60 * 60_000 && !((ends.get(idOf(f)) ?? 0) >= ended - 5_000)
            const last = lastOf(tail(log, 60_000))
            return [{ type: meta.agentType ?? 'agent', what: meta.description ?? '', model: short(meta.model ?? last.model), state: running ? ('running' as const) : ('done' as const), minutes: Math.round(((running ? now : ended) - started) / 60_000), last: last.tool, id: idOf(f), startedAt: started, endedAt: ended, ...(meta.parentAgentId ? { parent: meta.parentAgentId } : {}) }]
        })
        .sort((a, b) => Number(b.state === 'running') - Number(a.state === 'running') || a.minutes - b.minutes)
}

function node(role: Node['role'], id: string | null, title: string, live: Map<string, Agent>, now: number, extra: Partial<Node> = {}): Node {
    const transcript = id ? transcriptsOf(id)[0] : undefined
    const agent = id ? live.get(id) : undefined
    // a session that is gone runs nothing, whatever its agents' files last said
    const subs = (transcript ? subsOf(transcript, now) : []).map(s => (agent ? s : { ...s, state: 'done' as const }))
    const last = transcript ? lastOf(tail(transcript)) : { model: '', tool: '' }
    return {
        role,
        title,
        session: id,
        state: !id ? 'unknown' : !agent ? 'gone' : agent.status === 'idle' || agent.waitingFor ? 'idle' : 'working',
        model: last.model,
        doing: '',
        minutes: agent ? Math.round((now - agent.startedAt) / 60_000) : null,
        ...(agent ? { startedAt: agent.startedAt } : {}),
        agents: subs.filter(s => s.state === 'running'),
        done: subs.filter(s => s.state === 'done').sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0)),
        finished: subs.filter(s => s.state === 'done').length,
        ...extra,
        ...(process.argv.includes('--all') ? { agents: subs } : {}),
    }
}

export function tree(now = Date.now(), running: Ticket[] = readTickets()?.[1]?.tickets ?? [], agents: Agent[] = readAgents()): Node[] {
    const live = new Map(agents.map(a => [a.sessionId, a]))
    const out = [node('roadmap', roadmapSessionId(), 'roadmap session', live, now)]
    for (const t of running) {
        const file = join(REPO, '.claude/tickets', `${t.ticket}.md`)
        const text = existsSync(file) ? readFileSync(file, 'utf8') : ''
        const doing = text.match(/^Doing: (.*?)(?: \(\d{4}-[^)]*\))?$/m)?.[1] ?? ''
        const thread = text.match(/^Thread: (.+)$/m)?.[1]
        const n = node('ticket', sid(t.session) ?? null, t.title, live, now, { ticket: t.ticket, doing, ...(thread ? { thread } : {}) })
        if (t.branch) {
            if (waitsFor(t.branch)) n.state = 'waiting for you'
            else if (pausedUntil(t.branch)) n.state = 'paused'
            else if (runFinished(t.branch)) n.state = 'built'
        }
        out.push(n)
    }
    return out
}

const time = (m: number | null) => (m === null ? '' : m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`)
/** Only the sessions that have an agent running now: what the dashboards show. */
export const busy = (nodes: Node[]) => nodes.filter(n => n.agents.some(a => a.state === 'running'))

/** The tree as lines, for a terminal and for the panel. */
export function draw(nodes: Node[]): string[] {
    const out: string[] = []
    for (const n of nodes) {
        const name = n.role === 'roadmap' ? 'roadmap' : `${n.ticket} ${n.title}`
        out.push([name, n.state, n.model, time(n.minutes), n.doing, n.thread ? `thread ${n.thread}` : ''].filter(Boolean).join(' // '))
        const rows = n.agents.map(a => [`${a.type}${a.what ? `: ${a.what}` : ''}`, a.state, a.model, time(a.minutes), a.state === 'running' && a.last ? `last ${a.last}` : ''].filter(Boolean).join(' // '))
        if (n.finished && !process.argv.includes('--all')) rows.push(`${n.finished} finished`)
        rows.forEach((r, i) => out.push(`${i === rows.length - 1 ? '`--' : '|--'} ${r}`))
    }
    return out
}

if (import.meta.main) {
    const nodes = tree()
    console.log(process.argv.includes('--json') ? JSON.stringify(nodes, null, 2) : draw(nodes).join('\n'))
}
