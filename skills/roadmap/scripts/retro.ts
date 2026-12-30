#!/usr/bin/env bun
// retro: when the workflow retro is worth running, and what it reads. No model is called here.
//
//   retro.ts fit                    how much landed work a past retro needed before it changed something,
//                                   from every run in ~/.claude/workflow-retro; writes fit.json there
//   retro.ts due [--json]           `retro: due …` or `retro: not due …`: enough tickets landed since the last
//                                   run (fit.json's amount) AND at least one signal
//   retro.ts inputs [--since <ms>]  markdown for the retro: minutes and tokens per stage of each landed ticket,
//                                   the signals with their evidence, engine requests, faults, the ledger's verdicts
//   retro.ts ledger                 each change a past retro made, the number it named, and whether it moved;
//                                   `revert <files>` for one that moved nothing after two later runs
//   retro.ts deep                   `deep: due` when three runs in a row moved no median (the Fable review)
//   retro.ts hourly                 what the watcher runs once an hour (improver.ts): starts the run when it is due, at
//                                   most one deep run a week, and records the check for the dashboard's Scheduled panel
//   retro.ts start [--deep]         start the run (hooks/workflow-retro-on-push.sh --start); refuses when not due
//
// A retro's change is one line in ~/.claude/workflow/retro-ledger.jsonl, written by the retro:
//   {"run":"<stamp>","change":"<what>","files":["skills/…"],"metric":"<name>","expect":"down","before":<n>}
// metric is one of the names `retro.ts inputs` prints under "Medians". A change that stops a fault that happened once,
// and saves no time in the tickets without it, also carries "guard":"<the fault>": it is never marked `revert`.
import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { merge, workedIn } from './away.ts'
import { isCheckDue, isOn, readCheck, running, saveCheck } from './improver.ts'

const HOME = process.env.RETRO_HOME ?? join(homedir(), '.claude')
const ROOT = join(HOME, 'workflow-retro')
const LEDGER = join(HOME, 'workflow/retro-ledger.jsonl')
const MIN = 60_000
const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : null)

// ---- fit: the amount of work
export type Past = { work: number; changed: boolean }
/** Whether a past report changed something: its Changes section names a file of the workflow. */
export function changedIn(report: string): boolean {
    const body = report.match(/^## Changes?\b.*?\n([\s\S]*?)(?=^## |$(?![\s\S]))/m)?.[1] ?? ''
    if (/^\s*(none|nothing|no changes?)\b/i.test(body.trim())) return false
    return /^\s*[-*] .*`(skills|rules|workflow|hooks|agents)\//m.test(body) || /^### /m.test(body)
}
/** The least work at which a run was more likely to change something than a run with less: the cut that
 *  best separates the runs that changed something from those that did not (hits above minus misses above). */
export function cut(runs: Past[]): number {
    const yes = runs.filter(r => r.changed).length
    const no = runs.length - yes
    let best = 1
    let score = -Infinity
    for (const k of [...new Set(runs.map(r => r.work))].sort((a, b) => a - b)) {
        const above = runs.filter(r => r.work >= k)
        const s = (yes ? above.filter(r => r.changed).length / yes : 0) - (no ? above.filter(r => !r.changed).length / no : 0)
        if (s > score) [best, score] = [k, s]
    }
    return best
}
export function pastRuns(): Past[] {
    if (!existsSync(ROOT)) return []
    return readdirSync(ROOT)
        .filter(d => /^20\d\d-/.test(d))
        .sort()
        .flatMap(d => {
            const report = join(ROOT, d, 'report.md')
            const commits = join(ROOT, d, 'commits')
            if (!existsSync(report) || !existsSync(commits)) return []
            const text = readFileSync(report, 'utf8')
            if (text.length < 60) return [] // "no transcripts mention these commits"
            return [{ work: readFileSync(commits, 'utf8').split(/\s+/).filter(Boolean).length, changed: changedIn(text) }]
        })
}
function fit() {
    const runs = pastRuns()
    if (runs.length < 20) return { work: 1, runs: runs.length, note: 'too few past runs to fit: every landed ticket counts as enough' }
    // held out: fit on every other run, then see how the cut does on the rest
    const half = cut(runs.filter((_, i) => i % 2 === 0))
    const rest = runs.filter((_, i) => i % 2 === 1)
    const rate = (xs: Past[]) => (xs.length ? Math.round((100 * xs.filter(r => r.changed).length) / xs.length) : null)
    const work = cut(runs)
    return {
        work,
        runs: runs.length,
        unit: 'commits a run covered; a landed ticket is one commit on main',
        changedAtOrAbove: rate(runs.filter(r => r.work >= work)),
        changedBelow: rate(runs.filter(r => r.work < work)),
        heldOut: { cut: half, changedAtOrAbove: rate(rest.filter(r => r.work >= half)), changedBelow: rate(rest.filter(r => r.work < half)), runs: rest.length },
    }
}
const fitted = (): { work: number } => {
    const f = join(ROOT, 'fit.json')
    if (existsSync(f)) return JSON.parse(readFileSync(f, 'utf8'))
    const made = fit()
    mkdirSync(ROOT, { recursive: true })
    writeFileSync(f, JSON.stringify(made, null, 2) + '\n')
    return made
}

// ---- what landed, per stage
export type StageTime = { stage: string; minutes: number; tokens: number }
/** Minutes a ticket spent in each stage, from its run file's `stage: <epoch> <stage>` lines; a stage ends
 *  where the next begins, the last where the ticket landed. `worked` leaves out time away and waiting for the user. */
export function stagesIn(runFile: string, landedAt: number, worked = (a: number, b: number) => b - a): { stage: string; from: number; to: number; minutes: number }[] {
    const marks = [...runFile.matchAll(/^stage: (\d+) (\w+)$/gm)].map(m => ({ at: Number(m[1]) * 1000, stage: m[2] }))
    return marks.map((m, i) => {
        const to = Math.max(m.at, marks[i + 1]?.at ?? landedAt)
        return { stage: m.stage, from: m.at, to, minutes: Math.round(worked(m.at, to) / MIN) }
    })
}
/** Tukey's fence: a value this far above the others is an outlier (third quartile plus 1.5 times the spread). */
export function fence(xs: number[]): number | null {
    if (xs.length < 4) return null
    const s = [...xs].sort((a, b) => a - b)
    const q = (p: number) => s[Math.min(s.length - 1, Math.floor(p * s.length))]
    return q(0.75) + 1.5 * (q(0.75) - q(0.25))
}

/** `landing`: minutes from the ticket's last finish report to main, null when no report was recorded. It is part of `worked`. */
type Landed = { ticket: string; title: string; mode: string; worked: number; stages: StageTime[]; landing?: number | null; repeats: number; interrupts: number; session: string | null }
async function landedSince(since: number): Promise<{ landed: Landed[]; all: { mode: string; worked: number }[]; repo: string; failed: string[] }> {
    const S = await import('./state.ts')
    const cols = S.readTickets()
    const done = (cols?.flatMap(c => c.tickets) ?? []).filter(t => t.landedAt && t.started)
    // the same count as numbers.ts: a ticket that waited hours for an answer is not a slow one
    const idle = (t: (typeof done)[number]) => merge([...S.idleSpans(t.branch, Date.parse(t.landedAt!), t.session), ...S.awayOf(t)])
    const minutes = (t: (typeof done)[number]) => Math.round(workedIn(Date.parse(t.started!), Date.parse(t.landedAt!), idle(t)) / MIN)
    const landed = done
        .filter(t => Date.parse(t.landedAt!) > since)
        .map(t => {
            const run = t.branch && existsSync(join(S.REPO, '.claude/bust', `${t.branch}.md`)) ? readFileSync(join(S.REPO, '.claude/bust', `${t.branch}.md`), 'utf8') : ''
            const away = idle(t)
            const spans = stagesIn(run, Date.parse(t.landedAt!), (a, b) => workedIn(a, b, away))
            const id = S.sid(t.session) ?? null
            const tokens = spans.map(() => 0)
            let interrupts = 0
            for (const f of id ? S.transcriptsOf(id) : [])
                for (const line of readFileSync(f, 'utf8').split('\n')) {
                    if (line.includes('[Request interrupted by user')) interrupts++
                    const out = line.match(/"output_tokens":(\d+)/)
                    if (!out) continue
                    const at = Date.parse(line.match(/"timestamp":"([^"]+)"/)?.[1] ?? '')
                    const i = spans.findIndex(s => at >= s.from && at < s.to)
                    if (i >= 0) tokens[i] += Number(out[1])
                }
            // one line per stage name: a ticket that went back to review adds to the same line
            const by = new Map<string, StageTime>()
            spans.forEach((s, i) => {
                const had = by.get(s.stage) ?? { stage: s.stage, minutes: 0, tokens: 0 }
                by.set(s.stage, { stage: s.stage, minutes: had.minutes + s.minutes, tokens: had.tokens + tokens[i] })
            })
            const built = t.branch ? S.finishedAt(t.branch) : 0
            const on = Date.parse(t.landedAt!)
            const landing = built > Date.parse(t.started!) && built < on ? Math.round(workedIn(built, on, away) / MIN) : null
            return { ticket: t.ticket, title: t.title, mode: S.bucket(t.mode), worked: minutes(t), stages: [...by.values()], landing, repeats: spans.filter(s => s.stage === 'repeat').length, interrupts, session: id }
        })
    return { landed, all: done.map(t => ({ mode: S.bucket(t.mode), worked: minutes(t) })), repo: S.REPO, failed: S.readMq()?.failed.map(f => f.branch) ?? [] }
}

const lastRun = () => (existsSync(join(ROOT, 'last-run')) ? statSync(join(ROOT, 'last-run')).mtimeMs : 0)
const lines = (f: string) => (existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(l => l.trim()) : [])
const requests = () => lines(join(HOME, 'workflow/engine-requests.md')).filter(l => /^[-*] /.test(l))

/** The reasons to look, each with what shows it. */
export function signalsOf(x: { landed: Landed[]; all: { mode: string; worked: number }[]; failed: string[]; faults: { kind?: string; at?: number }[]; requests: string[] }): string[] {
    const out: string[] = []
    for (const t of x.landed) {
        if (t.interrupts) out.push(`${t.ticket} was interrupted by the user ${t.interrupts} time${t.interrupts > 1 ? 's' : ''}`)
        const f = fence(x.all.filter(a => a.mode === t.mode).map(a => a.worked))
        if (f !== null && t.worked > f) out.push(`${t.ticket} took ${t.worked} min, far above the others in its mode (outlier line ${Math.round(f)} min)`)
        if (t.repeats >= 2) out.push(`${t.ticket} went back from review ${t.repeats} times`)
    }
    for (const b of x.failed) out.push(`${b} failed its gate in the merge queue`)
    const kinds = new Map<string, number>()
    for (const f of x.faults) if (f.kind) kinds.set(f.kind, (kinds.get(f.kind) ?? 0) + 1)
    for (const [k, n] of kinds) if (n >= 2) out.push(`the fault "${k}" happened ${n} times`)
    if (x.requests.length) out.push(`${x.requests.length} engine request${x.requests.length > 1 ? 's' : ''} open`)
    return out
}
const faultsSince = (repo: string, since: number) =>
    lines(join(repo, '.claude/coord/faults.jsonl')).flatMap(l => {
        try {
            const f = JSON.parse(l)
            return !f.at || f.at > since ? [f] : []
        } catch {
            return []
        }
    })

async function due() {
    const since = lastRun()
    const x = await landedSince(since)
    const need = fitted().work
    const signals = signalsOf({ ...x, faults: faultsSince(x.repo, since), requests: requests() })
    return { due: x.landed.length >= need && signals.length > 0, landed: x.landed.length, need, signals, since }
}

// ---- medians and the ledger
export function mediansOf(landed: { mode: string; worked: number; stages: StageTime[]; landing?: number | null }[]): Record<string, number> {
    const out: Record<string, number> = {}
    const put = (k: string, xs: number[]) => {
        const m = median(xs)
        if (m !== null && xs.length >= 3) out[k] = m
    }
    for (const mode of ['default', 'deep']) put(`worked-${mode}`, landed.filter(t => t.mode === mode).map(t => t.worked))
    for (const stage of new Set(landed.flatMap(t => t.stages.map(s => s.stage)))) {
        const of = landed.flatMap(t => t.stages.filter(s => s.stage === stage))
        put(`minutes-${stage}`, of.map(s => s.minutes))
        // a ticket built in the cloud has stage times and no transcript here: its tokens are unknown, not 0
        put(`tokens-${stage}`, of.map(s => s.tokens).filter(n => n > 0))
    }
    put('minutes-landing', landed.flatMap(t => (t.landing == null ? [] : [t.landing])))
    return out
}
export type Entry = { run: string; change: string; files: string[]; metric: string; expect: 'down' | 'up'; before: number; guard?: string }
/** moved, not yet (fewer than two later runs, or no number), or revert. A guard is judged by what it catches: a
 *  median over every ticket cannot show a fault that did not happen. */
export function verdict(e: Entry, now: number | undefined, laterRuns: number): 'moved' | 'wait' | 'revert' | 'guard' {
    if (e.guard) return 'guard'
    if (now !== undefined && (e.expect === 'down' ? now < e.before : now > e.before)) return 'moved'
    return laterRuns >= 2 ? 'revert' : 'wait'
}
const stamp = (run: string) => {
    const m = run.match(/^(\d{4})-(\d\d)-(\d\d)-(\d\d)(\d\d)(\d\d)/)
    return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() : 0
}
const runsAfter = (run: string) => (existsSync(ROOT) ? readdirSync(ROOT).filter(d => /^20\d\d-/.test(d) && d > run).length : 0)
async function ledger(): Promise<string[]> {
    const entries = lines(LEDGER).flatMap(l => {
        try {
            return [JSON.parse(l) as Entry]
        } catch {
            return []
        }
    })
    const out: string[] = []
    for (const e of entries) {
        if (e.guard) {
            out.push(`guard: ${e.change} // stops: ${e.guard}; not judged by a median, say in the report when it caught something (run ${e.run})`)
            continue
        }
        const now = mediansOf((await landedSince(stamp(e.run))).landed)[e.metric]
        const v = verdict(e, now, runsAfter(e.run))
        out.push(`${v === 'revert' ? `revert ${e.files.join(' ')}` : v}: ${e.change} // ${e.metric} ${e.before} -> ${now ?? 'no number yet'} (expected ${e.expect}, run ${e.run})`)
    }
    return out
}
/** Three runs in a row whose default-mode median did not come down. */
export function deepDue(history: number[]): boolean {
    if (history.length < 4) return false
    const last = history.slice(-4)
    return last.slice(1).every((m, i) => m >= last[i])
}
const HISTORY = join(ROOT, 'medians.jsonl')
// a deep run is on the largest model, so an hourly check starts one a week at most
const LAST_DEEP = join(ROOT, 'last-deep')
const DEEP_APART = 7 * 24 * 60 * MIN
const deepIsDue = () => deepDue(history()) && !(existsSync(LAST_DEEP) && Date.now() - statSync(LAST_DEEP).mtimeMs < DEEP_APART)
function launch(repo: string, deep: boolean): string {
    if (deep) writeFileSync(LAST_DEEP, '')
    const r = spawnSync(join(HOME, 'hooks/workflow-retro-on-push.sh'), ['--start', repo], { encoding: 'utf8', env: { ...process.env, ...(deep ? { RETRO_MODEL: 'claude-fable-5-2', RETRO_DEEP: '1' } : {}) } })
    return (r.stderr || r.stdout).replace(/\x1b\[\d+m/g, '').trim()
}
const history = () => lines(HISTORY).flatMap(l => { try { const m = JSON.parse(l).medians?.['worked-default']; return typeof m === 'number' ? [m] : [] } catch { return [] } })

if (import.meta.main) {
    const cmd = process.argv[2]
    const flag = (k: string) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : undefined }
    if (cmd === 'fit') {
        const f = fit()
        mkdirSync(ROOT, { recursive: true })
        writeFileSync(join(ROOT, 'fit.json'), JSON.stringify(f, null, 2) + '\n')
        console.log(JSON.stringify(f, null, 2))
    } else if (cmd === 'due') {
        const d = await due()
        if (process.argv.includes('--json')) console.log(JSON.stringify(d))
        else if (d.due) console.log(`retro: due (${d.landed} tickets landed since the last run, ${d.need} needed; ${d.signals.join('; ')})`)
        else console.log(`retro: not due (${d.landed} tickets landed since the last run, ${d.need} needed; ${d.signals.length ? d.signals.join('; ') : 'no signal'})`)
    } else if (cmd === 'inputs') {
        const since = Number(flag('since') ?? lastRun())
        const x = await landedSince(since)
        const meds = mediansOf(x.landed)
        const out = ['# Retro inputs', '', `Tickets landed since ${new Date(since).toISOString()}: ${x.landed.length}`, '', '## Signals', '']
        const sig = signalsOf({ ...x, faults: faultsSince(x.repo, since), requests: requests() })
        out.push(...(sig.length ? sig.map(s => `- ${s}`) : ['none']), '', '## Per ticket, by stage (minutes worked // output tokens)', '')
        for (const t of x.landed)
            out.push(`- ${t.ticket} ${t.title} (${t.mode}, ${t.worked} min${t.session ? `, session ${t.session}` : ''}): ${t.stages.length ? t.stages.map(s => `${s.stage} ${s.minutes} // ${Math.round(s.tokens / 1000)}k`).join(', ') : 'no stage lines'}${t.landing == null ? '' : `; landing ${t.landing} of them, from its last finish report to main`}`)
        out.push('', '## Medians (the names a ledger line may use)', '', ...(Object.keys(meds).length ? Object.entries(meds).map(([k, v]) => `- ${k}: ${v}`) : ['none: fewer than three tickets with the number']))
        out.push('', '## Earlier changes and whether their number moved', '', ...(await ledger()).map(l => `- ${l}`), '', '## Engine requests', '', ...requests(), '', '## Faults the watcher logged', '')
        out.push(...faultsSince(x.repo, since).map(f => `- ${JSON.stringify(f)}`), '', `Design corrections: ${join(HOME, 'workflow/design-corrections.md')}`)
        console.log(out.join('\n'))
        if (flag('record')) appendFileSync(HISTORY, JSON.stringify({ run: flag('record'), medians: meds }) + '\n')
    } else if (cmd === 'ledger') {
        const l = await ledger()
        console.log(l.length ? l.join('\n') : 'ledger: empty')
    } else if (cmd === 'deep') {
        console.log(deepIsDue() ? 'deep: due (three runs in a row moved no median)' : 'deep: not due')
    } else if (cmd === 'start') {
        const deep = process.argv.includes('--deep')
        const d = await due()
        if (!d.due && !deep && !process.argv.includes('--force')) {
            console.log(`retro: not started (${d.landed} landed, ${d.need} needed; ${d.signals.length ? d.signals.join('; ') : 'no signal'})`)
            process.exit(0)
        }
        const S = await import('./state.ts')
        console.log(launch(S.REPO, deep))
    } else if (cmd === 'hourly') {
        const S = await import('./state.ts')
        const now = Date.now()
        if (!isOn(S.REPO) || !isCheckDue(readCheck(S.REPO), now)) process.exit(0)
        // a run copies its edits back over these folders and commits them: never over someone's half-made edit
        const editing = spawnSync('git', ['-C', HOME, 'status', '--porcelain', '--', 'skills', 'rules', 'hooks', 'agents'], { encoding: 'utf8' }).stdout?.trim()
        const d = await due()
        const deep = deepIsDue()
        if (S.readMq()?.paused) saveCheck(S.REPO, { at: now, why: 'the roadmap is paused' })
        else if (running()) saveCheck(S.REPO, { at: now, why: 'a run was still going' })
        else if (editing) saveCheck(S.REPO, { at: now, why: 'the workflow was being edited' })
        else if (!d.due && !(deep && d.landed)) saveCheck(S.REPO, { at: now, why: `${d.landed} landed, ${d.need} needed; ${d.signals.length ? d.signals.join('; ') : 'no signal'}` })
        else {
            const said = launch(S.REPO, deep)
            const run = said.match(/workflow-retro\/(20[\d-]+)/)?.[1]
            saveCheck(S.REPO, run ? { at: now, run } : { at: now, why: said })
        }
    } else {
        console.error('retro.ts fit | due [--json] | inputs [--since <ms>] | ledger | deep | hourly | start [--deep]')
        process.exit(1)
    }
}
