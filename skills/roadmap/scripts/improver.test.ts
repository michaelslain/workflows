import { expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { HOUR, isCheckDue, job, news, saveCheck } from './improver.ts'

const at = 1_800_000_000_000
function repo(on: boolean) {
    const dir = mkdtempSync(join(tmpdir(), 'improver-'))
    process.env.RETRO_HOME = join(dir, 'home')
    spawnSync('git', ['init', '-q', dir])
    if (on) spawnSync('git', ['-C', dir, 'config', 'workflowretro.enabled', 'true'])
    return dir
}
const ended = (dir: string, run: string, how: string) => {
    const d = join(dir, 'home/workflow-retro', run)
    mkdirSync(d, { recursive: true })
    writeFileSync(join(d, 'repo'), `${dir}\n`)
    writeFileSync(join(d, 'outcome'), `${how}\n`)
    return d
}

test('one check an hour', () => {
    expect([isCheckDue(null, at), isCheckDue({ at }, at + HOUR - 1), isCheckDue({ at }, at + HOUR)]).toEqual([true, false, true])
})

test('the panel shows it only where it is on, and says what the last hour came to', () => {
    expect(job(repo(false), at)).toBeNull()
    const dir = repo(true)
    expect(job(dir, at)).toMatchObject({ every: 'hourly', state: null, last: null, next: at })
    saveCheck(dir, { at, why: 'no signal' })
    expect(job(dir, at + 1)).toMatchObject({ state: 'ok', result: 'nothing needed', next: at + HOUR })
    ended(dir, '2026-01-02-030405', 'changed: a shorter build brief')
    saveCheck(dir, { at, run: '2026-01-02-030405' })
    expect(job(dir, at)).toMatchObject({ state: 'ok', result: 'improved it' })
    ended(dir, '2026-01-02-040506', 'failed: exit 1')
    saveCheck(dir, { at, run: '2026-01-02-040506' })
    expect(job(dir, at)).toMatchObject({ state: 'failed', result: undefined })
})

test('a run that changed something or failed is told once, one that changed nothing never', () => {
    const dir = repo(true)
    const d = ended(dir, '2026-01-02-030405', 'changed: a shorter build brief')
    ended(dir, '2026-01-02-040506', 'nothing')
    ended(dir, '2026-01-02-050607', 'failed: exit 1')
    expect(news(dir).map(l => l.split(' (')[0])).toEqual(['improved: a shorter build brief', 'improver failed: exit 1'])
    expect(existsSync(join(d, 'told'))).toBe(true)
    expect(news(dir)).toEqual([])
})
