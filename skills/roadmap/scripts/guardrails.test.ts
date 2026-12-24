import { expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

const hook = join(homedir(), '.claude/hooks/guardrails.py')
const ask = (dir: string) =>
    spawnSync('python3', [hook], {
        input: JSON.stringify({ tool_name: 'Agent', transcript_path: `${dir}.jsonl`, tool_input: { model: 'sonnet' } }),
        env: { ...process.env, GUARD_CORES: '4', GUARD_LOAD: '3' },
        encoding: 'utf8',
    }).stdout

test('an agent started inside another agent does not take a place in the agent count', () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'guard-')), 'session')
    mkdirSync(join(dir, 'subagents'), { recursive: true })
    writeFileSync(join(dir, 'subagents/inner.meta.json'), '{"spawnDepth":2}')
    writeFileSync(join(dir, 'subagents/inner.jsonl'), '')
    expect(ask(dir)).toBe('')
    writeFileSync(join(dir, 'subagents/own.meta.json'), '{}')
    writeFileSync(join(dir, 'subagents/own.jsonl'), '')
    expect(ask(dir)).toContain('agent-room hook')
})
