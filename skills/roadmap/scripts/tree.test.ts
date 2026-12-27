import { expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beganAt, busy, draw, ended, endsOf, lastOf, repliedLast, subsOf, tree, type Node } from './tree.ts'
import type { Ticket } from './state.ts'

const line = (at: string, body: string) => `{"timestamp":"${at}",${body}}\n`

test('a session folder gives its agents: running first, a finished mark or an hour of silence means done', () => {
    const root = mkdtempSync(join(tmpdir(), 'tree-'))
    const dir = join(root, 'sess', 'subagents')
    mkdirSync(dir, { recursive: true })
    const now = Date.parse('2026-12-22T12:00:00Z')
    const put = (id: string, meta: object, startedMin: number, stillMin: number) => {
        writeFileSync(join(dir, `agent-${id}.meta.json`), JSON.stringify(meta))
        const log = join(dir, `agent-${id}.jsonl`)
        writeFileSync(log, line(new Date(now - startedMin * 60_000).toISOString(), '"message":{"model":"claude-sonnet-5-6","content":[{"type":"tool_use","id":"t1","name":"Bash"}]}'))
        utimesSync(log, new Date(now - stillMin * 60_000), new Date(now - stillMin * 60_000))
    }
    put('a', { agentType: 'builder', description: 'step 2', model: 'sonnet' }, 10, 1)
    put('b', { agentType: 'reviewer', description: 'the diff', model: 'opus', finished: true }, 30, 20)
    put('c', { agentType: 'builder', description: 'died with its session' }, 300, 200)
    const subs = subsOf(join(root, 'sess.jsonl'), now)
    expect(subs.map(s => [s.type, s.state, s.minutes])).toEqual([['builder', 'running', 10], ['reviewer', 'done', 10], ['builder', 'done', 100]])
    expect(subs[0].last).toBe('Bash')
    expect(subs[2].model).toBe('sonnet-5-6')
})

test('an agent its session stopped is done, and running again once it writes after that', () => {
    const root = mkdtempSync(join(tmpdir(), 'tree-'))
    const dir = join(root, 'sess', 'subagents')
    mkdirSync(dir, { recursive: true })
    const now = Date.parse('2026-12-22T12:00:00Z')
    const ago = (min: number) => new Date(now - min * 60_000)
    for (const id of ['a', 'b']) {
        writeFileSync(join(dir, `agent-${id}.meta.json`), JSON.stringify({ agentType: 'builder', model: 'sonnet', ...(id === 'b' ? { parentAgentId: 'a' } : {}) }))
        writeFileSync(join(dir, `agent-${id}.jsonl`), line(ago(20).toISOString(), '"message":{}'))
    }
    const stopped = (id: string) => line(ago(5).toISOString(), `"content":"<task-id>${id}</task-id>\\n<status>killed</status>"`)
    writeFileSync(join(root, 'sess.jsonl'), stopped('a') + stopped('b'))
    utimesSync(join(dir, 'agent-a.jsonl'), ago(5), ago(5))
    utimesSync(join(dir, 'agent-b.jsonl'), ago(1), ago(1))
    const subs = subsOf(join(root, 'sess.jsonl'), now)
    expect(subs.map(s => [s.id, s.state, s.parent])).toEqual([['b', 'running', 'a'], ['a', 'done', undefined]])
    expect(endsOf('no notices here', ['a']).size).toBe(0)
})

test('an agent whose parent ended after its last write is done', () => {
    const subs = ended([
        { type: 'reviewer', what: '', model: '', state: 'done', minutes: 5, last: '', id: 'a', endedAt: 2_000_000 },
        { type: 'agent', what: '', model: '', state: 'running', minutes: 5, last: '', id: 'b', parent: 'a', endedAt: 1_000_000 },
        { type: 'agent', what: '', model: '', state: 'running', minutes: 5, last: '', id: 'c', parent: 'b', endedAt: 900_000 },
    ])
    expect(subs.map(s => [s.id, s.state])).toEqual([['a', 'done'], ['b', 'done'], ['c', 'done']])
})

test('the last model and tool of a transcript', () => {
    expect(lastOf('"model":"claude-opus-5-6" x "type":"tool_use","id":"a","name":"Read" "model":"<synthetic>"')).toEqual({ model: 'opus-5-6', tool: 'Read' })
})

test('the drawing: one line a session, its agents under it, and only busy sessions on a dashboard', () => {
    const base = { session: 's', model: 'opus-5-6', minutes: 65, finished: 0 }
    const nodes: Node[] = [
        { ...base, role: 'roadmap', title: 'roadmap session', state: 'idle', doing: '', agents: [] },
        { ...base, role: 'ticket', ticket: 'T4', title: 'blue', state: 'working', doing: 'build: step 2', finished: 3, agents: [{ type: 'builder', what: 'step 2', model: 'sonnet', state: 'running', minutes: 4, last: 'Edit' }] },
    ]
    expect(draw(nodes)).toEqual([
        'roadmap // idle // opus-5-6 // 1h 5m',
        'T4 blue // working // opus-5-6 // 1h 5m // build: step 2',
        '|-- builder: step 2 // running // sonnet // 4m // last Edit',
        '`-- 3 finished',
    ])
    expect(busy(nodes).map(n => n.ticket)).toEqual(['T4'])
})

test('an agent began at its first prompt, not at the lines copied from its parent', () => {
    const root = mkdtempSync(join(tmpdir(), 'tree-'))
    const log = join(root, 'a.jsonl')
    writeFileSync(log, line('2026-12-22T10:00:00Z', `"type":"attachment","x":"${'a'.repeat(9000)}"`) + line('2026-12-22T11:00:00Z', '"type":"user","message":{}'))
    expect(beganAt(log)).toBe(Date.parse('2026-12-22T11:00:00Z'))
    writeFileSync(log, line('2026-12-22T10:00:00Z', '"message":{}'))
    expect(beganAt(log)).toBe(Date.parse('2026-12-22T10:00:00Z'))
})

test('an agent another agent started is done once its last message is a finished reply', () => {
    const reply = (stop: string) => line('2026-12-22T11:00:00Z', `"type":"assistant","message":{"stop_reason":"${stop}"}`)
    const user = line('2026-12-22T11:01:00Z', '"type":"user","message":{}')
    expect(repliedLast(user + reply('end_turn') + line('2026-12-22T11:02:00Z', '"type":"api-request"'))).toBe(true)
    expect(repliedLast(user + reply('tool_use'))).toBe(false)
    expect(repliedLast(reply('end_turn') + user)).toBe(false)

    const root = mkdtempSync(join(tmpdir(), 'tree-'))
    const dir = join(root, 'sess', 'subagents')
    mkdirSync(dir, { recursive: true })
    for (const id of ['a', 'b']) {
        writeFileSync(join(dir, `agent-${id}.meta.json`), JSON.stringify({ agentType: 'reviewer', ...(id === 'b' ? { parentAgentId: 'a' } : {}) }))
        writeFileSync(join(dir, `agent-${id}.jsonl`), user + reply('end_turn'))
    }
    expect(subsOf(join(root, 'sess.jsonl'), Date.now()).map(s => [s.id, s.state])).toEqual([['a', 'running'], ['b', 'done']])
})

test('a ticket built in the cloud says so and counts as working', () => {
    const n: Node = { role: 'ticket', ticket: 'T1', title: 'x', session: null, state: 'working', cloud: true, model: '', doing: '', minutes: 5, agents: [], done: [], finished: 0 }
    expect(draw([n])).toEqual(['T1 x // working // cloud // 5m'])
    const [, ticket] = tree(Date.now(), [{ ticket: 'T1', title: 'x', session: 'cloud [cmsg_abc]', started: new Date().toISOString() } as Ticket], [])
    expect([ticket.state, ticket.cloud]).toEqual(['working', true])
})
