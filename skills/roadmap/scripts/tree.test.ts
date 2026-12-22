import { expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { busy, draw, lastOf, subsOf, type Node } from './tree.ts'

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
