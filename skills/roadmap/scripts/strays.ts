#!/usr/bin/env bun
// strays: processes a test run started and left behind. A test that starts a server or an agent and never stops it leaves
// it running for weeks, a few MB to 100 MB each, and nothing else notices.
//
//   strays.ts           each process an agent's tests left in the temp folder: pid, age, whether its session still runs
//
// Who started a process is read from its environment, which it inherits, so one a person started is never listed; nor are macOS's own programs (sh, sleep), whose
// environment it hides; a shell whose test script is deleted is found by that instead (deadScripts). land.ts
// marks the landing's gate with MARK and stops whatever still carries the mark once the gate has ended; finish.ts refuses
// a branch whose session left some; audit.ts stops those of a session that is gone. cloud.ts asks for the container's.
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, readlinkSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export const MARK = 'ROADMAP_GATE_RUN'
export type Proc = { pid: number; ppid: number; secs: number; cmd: string; env: string }
export type Stray = Proc & { cwd: string; session: string | null }

const out = (cmd: string, ...a: string[]) => spawnSync(cmd, a, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }).stdout ?? ''

export function seconds(etime: string): number {
    const [d, rest] = etime.includes('-') ? etime.split('-') : ['0', etime]
    return Number(d) * 86400 + rest.split(':').reverse().reduce((s, x, i) => s + Number(x) * 60 ** i, 0)
}

/** The session that started a process, from its environment: a program may drop the first name and keep the second. */
export const sessionIn = (env: string): string | null =>
    env.match(/(?:^|\s)CLAUDE_CODE_SESSION_ID=([0-9a-f-]{36})\b/)?.[1] ?? env.match(/(?:^|\s)CLAUDE_CODE_CHILD_NOTES_DIR=\S*\/([0-9a-f-]{36})\/started\b/)?.[1] ?? null

/** Every process of this user with its environment. */
export function processes(): Proc[] {
    const rows = (s: string) => new Map(s.split('\n').flatMap(l => { const m = l.match(/^\s*(\d+)\s+(.*)$/); return m ? [[Number(m[1]), m[2]] as const] : [] }))
    const cmds = rows(out('ps', '-xww', '-o', 'pid=,command='))
    const linux = existsSync('/proc/self/environ')
    const envs = linux ? null : rows(out('ps', '-xEww', '-o', 'pid=,command='))
    const environ = (pid: number) => { try { return readFileSync(`/proc/${pid}/environ`, 'utf8').replaceAll('\0', ' ') } catch { return '' } }
    return [...rows(out('ps', '-xww', '-o', 'pid=,ppid=,etime='))].flatMap(([pid, r]) => {
        const [ppid, etime] = r.trim().split(/\s+/)
        const cmd = cmds.get(pid)
        // on a Mac the environment follows the command on the same line
        return cmd ? [{ pid, ppid: Number(ppid), secs: seconds(etime), cmd, env: envs ? (envs.get(pid) ?? '').slice(cmd.length) : environ(pid) }] : []
    })
}

/** The folders processes run in. */
export function cwds(pids: number[]): Map<number, string> {
    const found = new Map<number, string>()
    if (!pids.length) return found
    if (existsSync('/proc/self/cwd')) {
        for (const p of pids) try { found.set(p, readlinkSync(`/proc/${p}/cwd`).replace(/ \(deleted\)$/, '')) } catch {}
        return found
    }
    let pid = 0
    for (const l of out('lsof', '-a', '-p', pids.join(','), '-d', 'cwd', '-Fpn').split('\n'))
        if (l.startsWith('p')) pid = Number(l.slice(1))
        else if (l.startsWith('n')) found.set(pid, l.slice(1))
    return found
}

const real = (p: string) => { try { return realpathSync(p) } catch { return p } }
const inside = (path: string, dir: string) => path === dir || path.startsWith(`${dir}/`)
/** Where tests make their temp folders: the machine's own, above a run's folder when this runs inside one. */
const temp = () => real(process.platform === 'darwin' ? out('getconf', 'DARWIN_USER_TEMP_DIR').trim() || tmpdir() : tmpdir()).replace(/\/$/, '')

/** Orphans an agent's session started that run in `dir`, by default the machine's temp folder. */
export function strays(dir = temp()): Stray[] {
    const orphans = processes().flatMap(p => { const session = p.ppid === 1 ? sessionIn(p.env) : null; return session ? [{ ...p, session }] : [] })
    const at = cwds(orphans.map(p => p.pid))
    return orphans.flatMap(p => { const cwd = at.get(p.pid); return cwd && inside(cwd, dir) ? [{ ...p, cwd }] : [] })
}

/** The script file a shell runs, when that is all it was started with: `/bin/sh /tmp/x/loop.sh a b`. */
export const scriptOf = (cmd: string): string | null => cmd.match(/^(?:\/(?:usr\/)?bin\/)?(?:ba|z|da)?sh (\/\S+)/)?.[1] ?? null

/** Orphaned shells of a test run that is over: macOS hides a shell's environment, so what tells is that the script lay in
 *  the temp folder and is deleted, while the shell still runs in the project's own folder. */
export function deadScripts(repo: string, dir = temp(), all = processes()): Omit<Stray, 'session'>[] {
    const gone = all.filter(p => {
        const script = p.ppid === 1 ? scriptOf(p.cmd) : null
        return !!script && !existsSync(script) && [dir, dir.replace(/^\/private/, '')].some(d => inside(script, d))
    })
    const at = cwds(gone.map(p => p.pid))
    return gone.flatMap(p => { const cwd = at.get(p.pid); return cwd && inside(cwd, real(repo)) ? [{ ...p, cwd }] : [] })
}

/** Everything running in the folder a container's tests use as their temp folder. */
export function runningIn(dir: string): Stray[] {
    if (!existsSync(dir)) return []
    const all = processes().filter(p => p.pid !== process.pid)
    const at = cwds(all.map(p => p.pid))
    return all.flatMap(p => { const cwd = at.get(p.pid); return cwd && inside(cwd, real(dir)) ? [{ ...p, cwd, session: sessionIn(p.env) }] : [] })
}

/** What still carries a gate's mark. git keeps helpers of its own running on purpose. */
export const marked = (value: string, all = processes()): Proc[] => all.filter(p => p.pid !== process.pid && ` ${p.env} `.includes(` ${MARK}=${value} `) && !/^(\S*\/)?git[ -]/.test(p.cmd))

/** Asks each to stop, and ends what is still there two seconds later. Only the same process: a pid can be reused. */
export function stopAll(ps: Proc[]): void {
    if (!ps.length) return
    const kill = (p: Proc, s: 'SIGTERM' | 'SIGKILL') => { try { process.kill(p.pid, s) } catch {} }
    for (const p of ps) kill(p, 'SIGTERM')
    Bun.sleepSync(2000)
    const now = new Map(processes().map(p => [p.pid, p.cmd]))
    for (const p of ps) if (now.get(p.pid) === p.cmd) kill(p, 'SIGKILL')
}

export const show = (p: { pid: number; cmd: string }): string => `pid ${p.pid} ${p.cmd.length > 140 ? `${p.cmd.slice(0, 140)}…` : p.cmd}`

if (import.meta.main) {
    const { readAgents } = await import('./state.ts')
    const live = new Set(readAgents().map(a => a.sessionId))
    const found = strays()
    for (const p of found) console.log(`${show(p)} // ${Math.round(p.secs / 60)}m, in ${p.cwd}, session ${p.session!.slice(0, 8)} ${live.has(p.session!) ? 'runs' : 'is gone'}`)
    if (!found.length) console.log('none')
}
