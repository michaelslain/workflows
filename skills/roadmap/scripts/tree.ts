#!/usr/bin/env bun
// tree: who is working on the project right now, as a tree: the roadmap session, each ticket's
// session, every other live session in the project's folder, and the agents each session started. Read-only, from what is on disk.
//
//   bun tree.ts [--project <slug>] [--all] [--json]
//   bun tree.ts name "<what this session is>"   how the tree names the session that runs it
//
// Sources: the roadmap claim (mq), each ticket's claim (`tk list`), `claude agents --json` (which
// sessions run), each ticket file's `Doing:` line (tk stage), and each session's transcript folder:
// `<session>/subagents/agent-*.meta.json` names an agent's type, model and whether it finished, and
// the transcript beside it gives when it started and what it did last. --all also lists agents that
// finished; without it they are counted. A ticket built in a cloud thread has no files here: it counts as
// working from its claim until it waits, pauses or is built, and its agents cannot be seen.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, openSync, readSync, closeSync, fstatSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { REPO, type Agent, type Ticket, isCloud, pausedUntil, readAgents, readTickets, roadmapSessionId, runFinished, sid, startOf, transcriptsOf, waitsFor } from './state.ts'

export type Sub = { type: string; what: string; model: string; state: 'running' | 'done'; minutes: number; last: string; id?: string; parent?: string; startedAt?: number; endedAt?: number }
export type Node = {
    /** `session` is any other live session working in the project: an engineer, an observer, a chat. */
    role: 'roadmap' | 'ticket' | 'session'
    ticket?: string
    title: string
    session: string | null
    state: 'working' | 'idle' | 'waiting for you' | 'paused' | 'built' | 'gone' | 'unknown'
    model: string
    doing: string
    thread?: string
    minutes: number | null
    startedAt?: number
    /** Built in a cloud thread, which this computer cannot look into. */
    cloud?: true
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
const head = (file: string, bytes = 4000) => {
    const fd = openSync(file, 'r')
    try {
        const buf = Buffer.alloc(bytes)
        return buf.toString('utf8', 0, readSync(fd, buf, 0, bytes, 0))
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

/** When an agent began: its first prompt. The lines above that prompt are copied from the session that started it
 *  and carry that session's times. */
export function beganAt(file: string): number {
    for (const bytes of [4000, 2_000_000]) {
        for (const line of head(file, bytes).split('\n')) {
            if (!line.includes('"type":"user"')) continue
            const at = Date.parse(line.match(/"timestamp":"([^"]+)"/)?.[1] ?? '')
            if (at) return at
        }
    }
    return Date.parse(head(file).match(/"timestamp":"([^"]+)"/)?.[1] ?? '') || statSync(file).mtimeMs
}

/** Whether a transcript's last message is a finished reply, with no prompt or tool result after it. */
export function repliedLast(text: string): boolean {
    for (const line of text.split('\n').reverse()) {
        if (!/"type":"(user|assistant)"/.test(line)) continue
        try {
            const d = JSON.parse(line)
            if (d.type === 'user') return false
            if (d.type === 'assistant') return d.message?.stop_reason === 'end_turn'
        } catch {
            // the first line of a tail is cut
        }
    }
    return false
}

/** The agents a session started, from its transcript folder. */
export function subsOf(transcript: string, now: number): Sub[] {
    const dir = join(transcript.replace(/\.jsonl$/, ''), 'subagents')
    if (!existsSync(dir)) return []
    const files = readdirSync(dir).filter(f => f.endsWith('.meta.json'))
    const idOf = (f: string) => f.replace(/^agent-/, '').replace(/\.meta\.json$/, '')
    const ends = existsSync(transcript) ? endsOf(tail(transcript, 6_000_000), files.map(idOf)) : new Map<string, number>()
    const subs = files
        .flatMap(f => {
            const log = join(dir, f.replace(/\.meta\.json$/, '.jsonl'))
            let meta: { agentType?: string; description?: string; model?: string; pickedEffortModel?: string; finished?: boolean; parentAgentId?: string }
            try {
                meta = JSON.parse(readFileSync(join(dir, f), 'utf8'))
            } catch {
                return []
            }
            if (!existsSync(log)) return []
            const started = beganAt(log)
            const ended = statSync(log).mtimeMs
            // an agent with no finished mark whose transcript has been still for an hour died with its session
            // one that ended and wrote again since was resumed
            // an agent another agent started ends with no notice in the session's transcript: its finished reply says so
            const text = tail(log, 60_000)
            const replied = !!meta.parentAgentId && repliedLast(text)
            const running = !meta.finished && !replied && now - ended < 60 * 60_000 && !((ends.get(idOf(f)) ?? 0) >= ended - 5_000)
            const last = lastOf(text)
            return [{ type: meta.agentType ?? 'agent', what: meta.description ?? '', model: short(meta.model ?? last.model), state: running ? ('running' as const) : ('done' as const), minutes: Math.round(((running ? now : ended) - started) / 60_000), last: last.tool, id: idOf(f), startedAt: started, endedAt: ended, ...(meta.parentAgentId ? { parent: meta.parentAgentId } : {}) }]
        })
        .sort((a, b) => Number(b.state === 'running') - Number(a.state === 'running') || a.minutes - b.minutes)
    return ended(subs)
}

/** An agent ends with the agent that started it: one whose parent is done, and that wrote nothing after the
 *  parent ended, is done, whatever its own files say. */
export function ended(subs: Sub[]): Sub[] {
    const by = new Map(subs.map(s => [s.id, s]))
    for (let again = true; again; ) {
        again = false
        for (const s of subs) {
            const up = s.parent ? by.get(s.parent) : undefined
            if (s.state === 'running' && up?.state === 'done' && (s.endedAt ?? 0) <= (up.endedAt ?? 0) + 5_000) {
                s.state = 'done'
                again = true
            }
        }
    }
    return subs.sort((a, b) => Number(b.state === 'running') - Number(a.state === 'running') || a.minutes - b.minutes)
}

/** What a session was started to do, from the first message it was given: a ticket's number, `roadmap`, or
 *  nothing for any other session. A thread of a Claude project is started by a note after its instructions. */
export function startedAs(transcript: string): string | null {
    if (!existsSync(transcript)) return null
    const first = head(transcript, 400_000).split('\n').find(l => l.includes('"type":"user"')) ?? ''
    const text = first.slice(Math.max(first.lastIndexOf('<note>'), first.lastIndexOf('\\u003cnote'), 0))
    const ticket = text.match(/skills\/ticket\/SKILL\.md and follow it for ([A-Z]+\d+)|^[^<]*"\/ticket ([A-Z]+\d+)/)
    if (ticket) return ticket[1] ?? ticket[2]
    return /coordinated-roadmap\/SKILL\.md\s+and run the roadmap thread|"(content|text)":"\/(coordinated-)?roadmap\b/.test(text) ? 'roadmap' : null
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
        if (isCloud(t.session)) {
            const at = startOf(t, now)
            Object.assign(n, { cloud: true, state: 'working' }, at === null ? {} : { startedAt: at, minutes: Math.round((now - at) / 60_000) })
        }
        if (t.branch) {
            if (waitsFor(t.branch)) n.state = 'waiting for you'
            else if (pausedUntil(t.branch)) n.state = 'paused'
            else if (runFinished(t.branch)) n.state = 'built'
        }
        out.push(n)
    }
    // every other live session working in this project's folder, under the name it gave itself or its session's name
    const seen = new Set(out.map(n => n.session))
    const names = sessionNames()
    for (const a of agents) {
        if (seen.has(a.sessionId) || !(a.cwd === REPO || a.cwd?.startsWith(REPO + '/'))) continue
        const n = node('session', a.sessionId, names[a.sessionId] ?? a.name, live, now)
        // a session whose ticket landed, or that handed the roadmap over, is finished: it leaves the tree
        // unless an agent of its own still runs, and then it keeps the name of what it was
        const was = names[a.sessionId] ? null : startedAs(transcriptsOf(a.sessionId)[0] ?? '')
        if (was && !n.agents.length) continue
        if (was) n.title = was === 'roadmap' ? 'an earlier roadmap session' : `${was}, landed`
        out.push(n)
    }
    return out
}

const NAMES = join(REPO, '.claude/coord/session-names.json')
/** What a session called itself with `tree.ts name`, by session id. */
export function sessionNames(): Record<string, string> {
    try {
        return JSON.parse(readFileSync(NAMES, 'utf8'))
    } catch {
        return {}
    }
}
/** The live session this command runs in: the one whose process is an ancestor of this one. */
function self(agents: Agent[]): Agent | undefined {
    for (let pid = process.ppid, i = 0; pid > 1 && i < 12; i++) {
        const a = agents.find(x => x.pid === pid)
        if (a) return a
        pid = Number(spawnSync('ps', ['-o', 'ppid=', '-p', String(pid)], { encoding: 'utf8' }).stdout.trim()) || 0
    }
}

const time = (m: number | null) => (m === null ? '' : m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`)
/** Only the sessions that have an agent running now: what the dashboards show. */
export const busy = (nodes: Node[]) => nodes.filter(n => n.agents.some(a => a.state === 'running'))

/** The tree as lines, for a terminal and for the panel. */
export function draw(nodes: Node[]): string[] {
    const out: string[] = []
    for (const n of nodes) {
        const name = n.role === 'roadmap' ? 'roadmap' : n.role === 'session' ? n.title : `${n.ticket} ${n.title}`
        out.push([name, n.state, n.cloud ? 'cloud' : '', n.model, time(n.minutes), n.doing, n.thread ? `thread ${n.thread}` : ''].filter(Boolean).join(' // '))
        const rows = n.agents.map(a => [`${a.type}${a.what ? `: ${a.what}` : ''}`, a.state, a.model, time(a.minutes), a.state === 'running' && a.last ? `last ${a.last}` : ''].filter(Boolean).join(' // '))
        if (n.finished && !process.argv.includes('--all')) rows.push(`${n.finished} finished`)
        rows.forEach((r, i) => out.push(`${i === rows.length - 1 ? '`--' : '|--'} ${r}`))
    }
    return out
}

if (import.meta.main && process.argv[2] === 'name') {
    // tree.ts name "<what this session is>": how the tree and the dashboard name the session that runs it
    const title = process.argv[3]?.trim()
    const me = self(readAgents())
    if (!title || !me) {
        console.error(!title ? 'usage: tree.ts name "<what this session is>"' : 'tree: this command does not run inside a live session')
        process.exit(1)
    }
    const live = new Set(readAgents().map(a => a.sessionId))
    const names = Object.fromEntries(Object.entries(sessionNames()).filter(([id]) => live.has(id)))
    names[me.sessionId] = title
    mkdirSync(join(REPO, '.claude/coord'), { recursive: true })
    writeFileSync(NAMES, JSON.stringify(names, null, 1) + '\n')
    console.log(`${me.name} is "${title}" in the tree`)
} else if (import.meta.main) {
    const nodes = tree()
    console.log(process.argv.includes('--json') ? JSON.stringify(nodes, null, 2) : draw(nodes).join('\n'))
}
