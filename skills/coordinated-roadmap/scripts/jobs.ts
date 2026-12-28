#!/usr/bin/env bun
// jobs: the project's jobs that repeat by themselves, for the dashboard's Scheduled panel. Read-only.
//   jobs.ts [--project <slug>]     one line per job
//
// Four places hold them: the hourly workflow improver (improver.ts), the roadmap's daily reviews (the notes' `## Daily reviews`), its routines (routines.ts), and
// whatever else the project runs on a clock, which `jobs` in its coordinated.json names: a script in the overlay that
// prints Job[] as JSON. One that fails says so in the panel, so a job never drops out of the list in silence.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { overlayFile, type Project } from '../../roadmap/scripts/project.ts'
import { job as improver } from '../../roadmap/scripts/improver.ts'
import { expected, isRunning, load, readState } from '../../roadmap/scripts/routines.ts'

export type Job = {
    title: string
    does: string
    every: string
    on: boolean
    /** what its last run came to; null when it never ran */
    state: 'running' | 'ok' | 'failed' | null
    last: number | null
    result?: string
    next: number | null
    /** only the day of `next` is known */
    day?: boolean
}

const DAY = 86_400_000
export const often = (days: number) => (days === 1 ? 'daily' : days === 7 ? 'weekly' : days === 14 ? 'every 2 weeks' : `every ${days} days`)
export const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`
/** A day as its noon, so the page's data does not change with the minute. */
export const noon = (t: number) => new Date(t).setHours(12, 0, 0, 0)

/** The reviews the notes list: the first sentence of each bullet, without its "Review" and the "(below)" that points at its steps. */
export function reviewsIn(notes: string): string[] {
    const body = notes.match(/^## Daily reviews\n([\s\S]*?)(?=^## |$(?![\s\S]))/m)?.[1] ?? ''
    return [...body.matchAll(/^- (.+)$/gm)].map(m => m[1].replace(/^review /i, '').replace(/\s*\(below\)/, '').replace(/\.$/, ''))
}

/** Running first, then by when each runs next; the ones that are off last. */
export const inOrder = (jobs: Job[]) =>
    [...jobs].sort((a, b) => Number(b.state === 'running') - Number(a.state === 'running') || Number(b.on) - Number(a.on) || (a.next ?? Infinity) - (b.next ?? Infinity) || a.title.localeCompare(b.title))

export function readJobs(p: Project, now = Date.now()): Job[] {
    const hourly = improver(p.repo, now)
    const jobs: Job[] = hourly ? [hourly] : []
    const reviews = existsSync(p.notes) ? reviewsIn(readFileSync(p.notes, 'utf8')) : []
    if (reviews.length) {
        const file = join(p.repo, '.claude/coord/daily-reviews')
        const last = existsSync(file) ? Math.round(statSync(file).mtimeMs) : null
        jobs.push({ title: 'daily reviews', does: reviews.join(', ').toLowerCase(), every: 'daily', on: true, state: last ? 'ok' : null, last, next: noon(Math.max(now, (last ?? 0) + DAY)), day: true })
    }
    const state = readState(p.repo)
    const routines = load(p)
    const at = expected(routines, state, now)
    for (const r of routines) {
        const past = state[r.name]
        jobs.push({
            title: r.name.replaceAll('-', ' '), does: r.does, every: often(r.days), on: true,
            state: !past ? null : isRunning(past) ? 'running' : past.ok ? 'ok' : 'failed',
            last: past ? Date.parse(past.started) : null, result: past?.ok ? plural(past.findings ?? 0, 'finding') : undefined,
            next: noon(at[r.name]), day: true,
        })
    }
    const config = overlayFile(p.slug, 'coordinated.json')
    const own = existsSync(config) ? (JSON.parse(readFileSync(config, 'utf8')).jobs as string | null | undefined) : null
    if (own) {
        const r = Bun.spawnSync(['bun', overlayFile(p.slug, own)], { timeout: 10_000 })
        try {
            jobs.push(...(JSON.parse(r.stdout.toString()) as Job[]))
        } catch {
            jobs.push({ title: 'other jobs', does: `${own} could not be read, so jobs are missing here`, every: '', on: true, state: 'failed', last: null, next: null })
        }
    }
    return inOrder(jobs)
}

if (import.meta.main) {
    const { PROJECT } = await import('../../roadmap/scripts/state.ts')
    const when = (t: number | null) => (t ? new Date(t).toLocaleString('sv').slice(0, 16) : '-')
    const jobs = readJobs(PROJECT)
    for (const j of jobs) console.log(`${j.title}: ${j.every}${j.on ? '' : ', off'}; last ${when(j.last)} ${j.state ?? 'never ran'}${j.result ? `, ${j.result}` : ''}; next ${j.on ? when(j.next) : '-'}`)
    if (!jobs.length) console.log('no scheduled jobs')
}
