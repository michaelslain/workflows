import { afterAll, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = mkdtempSync(join(tmpdir(), 'context-'))
const dir = join(home, '.claude/projects/p')
mkdirSync(dir, { recursive: true })
afterAll(() => rmSync(home, { recursive: true, force: true }))

type Turn = { size: number; command?: string; model?: string }
/** What context.ts prints for a thread whose turns had these sizes; each turn is written twice, as the app does. */
function run(id: string, turns: Turn[]) {
    const lines = turns.flatMap(({ size, command, model = 'm' }, k) => {
        const line = (content: unknown[]) => JSON.stringify({ message: { id: `${k}`, model, usage: { input_tokens: size }, content } })
        return [line([]), line(command ? [{ type: 'tool_use', input: { command } }] : [])]
    })
    writeFileSync(join(dir, `${id}.jsonl`), lines.join('\n'))
    const r = Bun.spawnSync(['bun', join(import.meta.dir, 'context.ts'), '--session-id', id], { env: { ...process.env, HOME: home } })
    return r.stdout.toString()
}
const grow = (from: number, by: number, n: number): Turn[] => Array.from({ length: n }, (_, k) => ({ size: from + by * k }))
const start: Turn[] = [{ size: 125_000 }, { size: 230_000, command: 'bun watch.ts --coordinated' }]

test('what a thread reads at its start is not a busy stretch', () => {
    // 60k of room left: more than the 40k that 20 turns took, less than the 105k the start took
    const out = run('early', [...start, ...grow(232_000, 2_000, 38)])
    expect(out).toContain('needs ~40k')
    expect(out).toContain('handover: no')
})

test('a thread with less room than a busy stretch hands over', () => {
    expect(run('full', [...start, ...grow(232_000, 2_000, 55)])).toContain('handover: yes')
})

test('an app notice written with no usage is not a compaction', () => {
    const out = run('notice', [...start, ...grow(232_000, 2_000, 25), { size: 0, model: '<synthetic>' }, ...grow(282_000, 2_000, 5)])
    expect(out).toContain('of ~366k')
    expect(out).toContain('context:  290k')
})
