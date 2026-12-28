import { expect, test } from 'bun:test'
import { spawn } from 'node:child_process'
import { mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MARK, marked, processes, runningIn, seconds, sessionIn, stopAll } from './strays.ts'

const id = '0cf5cdce-5749-40e4-8257-2824f899e189'
const proc = (over: object) => ({ pid: 2, ppid: 1, secs: 9, cmd: 'bun run server.ts', env: '', ...over })

test('a process names the session that started it, by either variable, and a person\'s own names none', () => {
    expect(sessionIn(`A=1 CLAUDE_CODE_SESSION_ID=${id} B=2`)).toBe(id)
    expect(sessionIn(` CLAUDE_CODE_CHILD_NOTES_DIR=/private/tmp/x/${id}/started Z=1`)).toBe(id)
    expect(sessionIn('HOME=/Users/x PWD=/Users/x')).toBeNull()
    expect(seconds('13-13:18:42')).toBe(13 * 86400 + 13 * 3600 + 18 * 60 + 42)
})

test('a gate owns only what carries its own mark, and git keeps its helpers', () => {
    const all = [proc({ env: `${MARK}=ab` }), proc({ pid: 3, env: `${MARK}=abc` }), proc({ pid: 4 }), proc({ pid: 5, env: `${MARK}=ab`, cmd: 'git fsmonitor--daemon run' })]
    expect(marked('ab', all).map(p => p.pid)).toEqual([2])
})

test('a server left behind by a run is found through a shell that ended, and stopped', async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'strays-')))
    const mark = crypto.randomUUID()
    const sh = spawn('sh', ['-c', '"$BUN" -e "setTimeout(() => {}, 300000)" >/dev/null 2>&1 &'], { cwd: dir, env: { ...process.env, BUN: process.execPath, [MARK]: mark }, stdio: 'ignore' })
    await new Promise(r => sh.on('exit', r))
    await Bun.sleep(500)
    const left = marked(mark)
    expect(left).toHaveLength(1)
    expect(left[0].cmd).toContain('300000')
    expect(runningIn(dir).map(p => p.pid)).toEqual(left.map(p => p.pid))
    stopAll(left)
    expect(processes().some(p => p.pid === left[0].pid)).toBe(false)
}, 20_000)
