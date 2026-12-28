// improver: the hourly workflow improver. Once an hour the roadmap session's watcher asks `retro.ts hourly`
// whether the tickets landed since the last run show something to improve; only then does a model run (retro.ts).
// Here: whether a check is due, what the last one came to, and what a finished run has to tell. No model, no git
// beyond one config read, so the watcher can ask every time it looks. A repo has it on with
// `git config workflowretro.enabled true` (or skillretro.enabled).
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'

export const HOUR = 3_600_000
const root = () => join(process.env.RETRO_HOME ?? join(homedir(), '.claude'), 'workflow-retro')
const file = (repo: string) => join(repo, '.claude/coord/improver.json')

/** One hourly check: when, the run it started if any, and why it started none. */
export type Check = { at: number; run?: string; why?: string }
/** How a run ended, written by hooks/workflow-retro-on-push.sh. */
export type Outcome = { how: 'changed' | 'nothing' | 'failed'; what: string }

export const isOn = (repo: string) =>
    ['workflowretro.enabled', 'skillretro.enabled'].some(k => spawnSync('git', ['-C', repo, 'config', '--bool', k], { encoding: 'utf8' }).stdout?.trim() === 'true')

export function readCheck(repo: string): Check | null {
    try {
        return JSON.parse(readFileSync(file(repo), 'utf8')) as Check
    } catch {
        return null
    }
}
export function saveCheck(repo: string, c: Check) {
    mkdirSync(join(repo, '.claude/coord'), { recursive: true })
    writeFileSync(file(repo), JSON.stringify(c) + '\n')
}
export const isCheckDue = (c: Check | null, now: number) => !c || now - c.at >= HOUR

/** The run going on now, by its stamp; null when none is. */
export function running(): string | null {
    const pid = Number(existsSync(join(root(), '.lock/pid')) ? readFileSync(join(root(), '.lock/pid'), 'utf8') : 0)
    if (!pid) return null
    try {
        process.kill(pid, 0)
    } catch {
        return null
    }
    return stamps().pop() ?? null
}
const stamps = () => (existsSync(root()) ? readdirSync(root()).filter(d => /^20\d\d-\d\d-\d\d-\d{6}$/.test(d)).sort() : [])

export function outcome(run: string): Outcome | null {
    const f = join(root(), run, 'outcome')
    if (!existsSync(f)) return null
    const [, how, what] = readFileSync(f, 'utf8').trim().match(/^(changed|nothing|failed)\b:? ?(.*)$/s) ?? []
    return how ? { how: how as Outcome['how'], what } : null
}

/** One line for each run over this repo that ended and was not told yet; one that changed nothing is told to nobody. */
export function news(repo: string): string[] {
    return stamps()
        .slice(-5)
        .flatMap(run => {
            const dir = join(root(), run)
            const o = outcome(run)
            if (!o || existsSync(join(dir, 'told')) || !existsSync(join(dir, 'repo')) || readFileSync(join(dir, 'repo'), 'utf8').trim() !== repo) return []
            writeFileSync(join(dir, 'told'), '')
            if (o.how === 'nothing') return []
            return [o.how === 'changed' ? `improved: ${o.what} (${join(dir, 'report.md')})` : `improver failed: ${o.what} (${join(dir, 'claude.log')})`]
        })
}

/** For the dashboard's Scheduled panel; null in a repo that has it off. */
export function job(repo: string, now: number) {
    if (!isOn(repo)) return null
    const check = readCheck(repo)
    const going = running()
    const last = check?.run ? outcome(check.run) : null
    const state = going && going === check?.run ? ('running' as const) : !check ? null : last?.how === 'failed' ? ('failed' as const) : ('ok' as const)
    return {
        title: 'workflow improver', does: 'finds what slowed the last tickets and fixes the workflow', every: 'hourly', on: true,
        state, last: check?.at ?? null, result: state !== 'ok' ? undefined : last?.how === 'changed' ? 'improved it' : 'nothing needed', next: Math.max(now, (check?.at ?? 0) + HOUR),
    }
}
