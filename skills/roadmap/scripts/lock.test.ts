import { expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const DIR = mkdtempSync(join(tmpdir(), 'lock-'))
const LOCK = join(DIR, 'x.lock')
const COUNT = join(DIR, 'count')

test('twelve writers at once, after a crashed one left its lock, lose no write', async () => {
    writeFileSync(LOCK, '999999')
    writeFileSync(COUNT, '0')
    const code = `
        import { readFileSync, writeFileSync } from 'node:fs'
        import { withFileLock } from ${JSON.stringify(join(import.meta.dir, 'lock.ts'))}
        withFileLock(${JSON.stringify(LOCK)}, m => { throw new Error(m) }, () => {
            const n = Number(readFileSync(${JSON.stringify(COUNT)}, 'utf8'))
            Bun.sleepSync(20)
            writeFileSync(${JSON.stringify(COUNT)}, String(n + 1))
        })`
    const codes = await Promise.all(Array.from({ length: 12 }, () => Bun.spawn(['bun', '-e', code]).exited))
    expect(codes.every(c => c === 0)).toBe(true)
    expect(readFileSync(COUNT, 'utf8')).toBe('12')
    expect(existsSync(LOCK)).toBe(false)
})
