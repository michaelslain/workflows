// lock: one writer at a time for the files in .claude/coord, shared by tk.ts, mq.ts and the coordinated
// roadmap's capacity.ts.
//
// The lock is a file holding the holder's pid, created with link(2), which fails when the name exists, so
// exactly one taker wins. A lock is stale when its pid is gone, when it is older than STALE_MS (a crashed
// holder's pid reused by another process), or when it holds no pid and is older than 10 s. A stale lock is
// renamed away first: rename is atomic, so of two takers only one moves it, and a taker that moved a lock
// other than the one it judged stale puts it back.
import { linkSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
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

/** Runs `fn` holding the lock at `path`. Waits up to 60 s for a live holder, then calls `fail`, which throws. */
export function withFileLock<T>(path: string, fail: (msg: string) => never, fn: () => T): T {
    mkdirSync(dirname(path), { recursive: true })
    const deadline = Date.now() + WAIT_MS
    while (!tryTake(path)) {
        const h = holder(path)
        if (!h) continue
        if (h.pid ? !alive(h.pid) || h.age > STALE_MS : h.age > 10_000) {
            const dead = `${path}.dead.${process.pid}`
            try {
                renameSync(path, dead)
            } catch {
                continue // another taker moved it first
            }
            const moved = holder(dead)
            if (moved && moved.pid !== h.pid) {
                try {
                    linkSync(dead, path) // not the lock judged stale: give it back
                } catch {}
            }
            rmSync(dead, { recursive: true, force: true })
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
