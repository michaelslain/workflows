#!/usr/bin/env bun
// cigate: the project's gate run by the repo's CI, for a project in cloud mode. The merge to test is
// pushed to a branch under `gate/`; the CI workflow the project keeps for that prefix runs the gate on
// it, and this reads the verdict from the check the project names (`cloud.check` in project.json).
// No model watches the run: a session calls this and reads one line.
//
//   cigate.ts <commit> --name <branch> [--log <file>] [--timeout <minutes>]
//                    push <commit> to gate/<branch>, wait for the check, print one line and exit:
//                      gate: green <url>            exit 0
//                      gate: red <url>              exit 2, the failing job's log in --log
//                      gate: none <why>             exit 3: no check appeared, or the wait ran out
//   cigate.ts <commit> --read      the verdict as it stands, nothing pushed, no wait (pending: exit 4)
//
// A job GitHub cancels before it starts (no machine was free) is not a verdict: it is run again.
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { findProject, type Project } from './project.ts'

type Run = { id: number; name: string; status: string; conclusion: string | null; html_url: string; started_at: string | null }
export type Verdict = { kind: 'green' | 'red' | 'pending' | 'none'; url: string; job?: number; why?: string }

const sleep = (s: number) => Bun.sleepSync(s * 1000)

function api(repo: string, path: string, method = 'GET'): { ok: boolean; json: any; err: string } {
    const r = spawnSync('gh', ['api', '-X', method, `repos/{owner}/{repo}/${path}`], { cwd: repo, encoding: 'utf8' })
    let json: any = null
    try {
        json = JSON.parse(r.stdout || 'null')
    } catch {}
    return { ok: r.status === 0, json, err: (r.stderr ?? '').trim() }
}

/** The check's state on one commit. A job cancelled with no step run never started: it is started again. */
export function read(p: Project, sha: string): Verdict {
    const check = p.cloud!.check
    const r = api(p.repo, `commits/${sha}/check-runs?per_page=100`)
    if (!r.ok) return { kind: 'none', url: '', why: r.err.split('\n')[0] || 'cannot read the checks' }
    const runs = ((r.json?.check_runs ?? []) as Run[]).filter(c => c.name === check || c.name.startsWith(`${check} (`))
    if (!runs.length) return { kind: 'pending', url: '', why: `no check named ${check} yet` }
    for (const c of runs) {
        if (c.status === 'completed' && c.conclusion === 'cancelled') {
            const job = api(p.repo, `actions/jobs/${c.id}`)
            const ran = ((job.json?.steps ?? []) as { conclusion: string | null }[]).some(s => s.conclusion === 'success' || s.conclusion === 'failure')
            if (!ran && api(p.repo, `actions/jobs/${c.id}/rerun`, 'POST').ok) return { kind: 'pending', url: c.html_url, why: 'cancelled before it started; started again' }
        }
    }
    const open = runs.find(c => c.status !== 'completed')
    if (open) return { kind: 'pending', url: open.html_url, why: open.status }
    const bad = runs.find(c => c.conclusion !== 'success' && c.conclusion !== 'skipped')
    return bad ? { kind: 'red', url: bad.html_url, job: bad.id, why: bad.conclusion ?? '' } : { kind: 'green', url: runs[0].html_url }
}

/** Push the commit to gate/<name>, wait for the check, and return its verdict. */
export function run(p: Project, sha: string, name: string, opts: { log?: string; minutes?: number } = {}): Verdict {
    const ref = `refs/heads/gate/${name.replace(/[^A-Za-z0-9._/-]/g, '-')}`
    const push = spawnSync('git', ['-C', p.repo, 'push', '--force', 'origin', `${sha}:${ref}`], { encoding: 'utf8' })
    if (push.status !== 0) return { kind: 'none', url: '', why: `git push to ${ref}: ${(push.stderr ?? '').trim().split('\n').pop()}` }
    const end = Date.now() + (opts.minutes ?? 60) * 60_000
    let v: Verdict = { kind: 'pending', url: '' }
    let seen = false
    while (Date.now() < end) {
        sleep(seen ? 30 : 10)
        v = read(p, sha)
        if (v.kind === 'none') break
        if (v.url) seen = true
        // a workflow that never starts leaves no check: stop after five minutes of nothing
        if (!seen && Date.now() > end - (opts.minutes ?? 60) * 60_000 + 5 * 60_000) return { kind: 'none', url: '', why: `no check named ${p.cloud!.check} appeared for ${ref}; the repo needs a workflow that runs on pushes to gate/**` }
        if (v.kind !== 'pending') break
    }
    if (v.kind === 'pending') v = { kind: 'none', url: v.url, why: `still ${v.why ?? 'running'} after ${opts.minutes ?? 60} minutes` }
    if (v.kind === 'red' && opts.log && v.job) {
        // the failed steps' lines; the whole job's log when that comes back empty
        const get = (...a: string[]) => spawnSync('gh', a, { cwd: p.repo, encoding: 'utf8', maxBuffer: 1 << 28 }).stdout
        const log = get('run', 'view', '--job', String(v.job), '--log-failed') || get('api', `repos/{owner}/{repo}/actions/jobs/${v.job}/logs`)
        writeFileSync(opts.log, log || `the job's log could not be read: ${v.url}\n`)
    }
    return v
}

export const line = (v: Verdict): string => `gate: ${v.kind} ${[v.url, v.why].filter(Boolean).join(' ')}`.trim()
export const code = (v: Verdict): number => ({ green: 0, red: 2, none: 3, pending: 4 })[v.kind]

if (import.meta.main) {
    const args = process.argv.slice(2)
    const flag = (k: string) => (args.includes(`--${k}`) ? args[args.indexOf(`--${k}`) + 1] : undefined)
    const p = findProject()
    const sha = args[0]
    if (!p?.cloud || !sha || sha.startsWith('--')) {
        console.error(p && !p.cloud ? `cigate: ${p.slug} has no "cloud" in its project.json` : 'usage: cigate.ts <commit> --name <branch> [--log <file>] [--timeout <minutes>] | <commit> --read')
        process.exit(1)
    }
    const full = spawnSync('git', ['-C', p!.repo, 'rev-parse', sha], { encoding: 'utf8' }).stdout.trim() || sha
    const v = args.includes('--read') ? read(p!, full) : run(p!, full, flag('name') ?? full.slice(0, 10), { log: flag('log'), minutes: Number(flag('timeout')) || undefined })
    console.log(line(v))
    process.exit(code(v))
}
