import { expect, test } from 'bun:test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { markWatcher, watcherRuns } from './watcher.ts'

const repo = () => mkdtempSync(join(tmpdir(), 'watcher-'))

test('a watcher counts for its own project only, and only while it runs', async () => {
    const [mine, other] = [repo(), repo()]
    const p = Bun.spawn(['bun', '-e', 'await Bun.sleep(20000)', 'watch.ts'])
    markWatcher(mine, p.pid)
    expect(watcherRuns(mine)).toBe(true)
    expect(watcherRuns(other)).toBe(false)
    p.kill()
    await p.exited
    expect(watcherRuns(mine)).toBe(false)
})

test('a pid used again by another program is not the watcher', () => {
    const r = repo()
    markWatcher(r)
    expect(watcherRuns(r, /no such command/)).toBe(false)
})
