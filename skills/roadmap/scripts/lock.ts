// lock: one writer at a time for the files in .claude/coord, shared by tk.ts, mq.ts and the coordinated
// roadmap's capacity.ts.
//
// The lock is a file holding the holder's pid, created with link(2), which fails when the name exists, so
// exactly one taker wins. A lock is stale when its pid is gone, when it is older than STALE_MS (a crashed
// holder's pid reused by another process), or when it holds no pid and is older than 10 s. A stale lock is
// removed by one taker at a time, which holds `<lock>.clearing` and judges the lock again first, so a lock
// taken in between is never removed.
import { linkSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

const STALE_MS = 10 * 60_000
const WAIT_MS = 60_000

export function alive(pid: number): boolean {
    try {
        process.kill(pid, 0)
        return true
    } catch (e) {
        return (e as NodeJS.ErrnoException).code === 'EPERM'
    }
}

function holder(path: string): { pid: number; age: number } | null {
    try {
        const age = Date.now() - statSync(path).mtimeMs
        let pid = 0
        try {
            pid = Number(readFileSync(path, 'utf8').trim()) || 0
        } catch {}
        return { pid, age }
    } catch {
        return null
    }
}

function tryTake(path: string): boolean {
    const tmp = `${path}.${process.pid}.tmp`
    writeFileSync(tmp, String(process.pid))
    try {
        linkSync(tmp, path)
        return true
    } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'EEXIST') return false
        throw e
    } finally {
        rmSync(tmp, { force: true })
    }
}

/** Read twice: a holder that lets go and exits between the read and the check of its pid looks dead, while the
 *  lock is already someone else's. */
function stale(path: string): boolean {
    const h = holder(path)
    if (!h || !(h.pid ? !alive(h.pid) || h.age > STALE_MS : h.age > 10_000)) return false
    return holder(path)?.pid === h.pid
}

/** Removes a stale lock, one taker at a time. The lock is judged again once this taker is the only one clearing:
 *  only a clearer removes a lock it does not hold, so a lock that is stale then is still the same one when it goes. */
function clearStale(path: string): void {
    const clearing = `${path}.clearing`
    if (!tryTake(clearing)) {
        if (stale(clearing)) rmSync(clearing, { force: true })
        Bun.sleepSync(5)
        return
    }
    try {
        if (stale(path)) rmSync(path, { recursive: true, force: true })
    } finally {
        rmSync(clearing, { force: true })
    }
}

/** Runs `fn` holding the lock at `path`. Waits up to 60 s for a live holder, then calls `fail`, which throws. */
export function withFileLock<T>(path: string, fail: (msg: string) => never, fn: () => T): T {
    mkdirSync(dirname(path), { recursive: true })
    const deadline = Date.now() + WAIT_MS
    while (!tryTake(path)) {
        const h = holder(path)
        if (!h) continue
        if (stale(path)) {
            clearStale(path)
            continue
        }
        if (Date.now() > deadline) fail(`lock held by pid ${h.pid || '?'} for ${WAIT_MS / 1000} s: ${path}`)
        Bun.sleepSync(50)
    }
    try {
        return fn()
    } finally {
        if (holder(path)?.pid === process.pid) rmSync(path, { force: true })
    }
}
