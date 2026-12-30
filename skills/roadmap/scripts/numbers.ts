#!/usr/bin/env bun
// numbers: what each ticket landed since a moment cost, as markdown, for the workflow retro. Read-only.
//   numbers.ts [--project <slug>] --since <epoch ms>
// Per landed ticket: its mode, the minutes worked from claim to land (time away and time waiting for
// the user left out), the minutes it waited for the user, its runs in the repo's test lock (held and
// waited), its code-review runs and reviewer agents, and the tokens its session and subagents used. Then medians per
// mode and the test lock's totals. Prints nothing for a repo with no Roadmap. A ticket released and claimed
// again (a session lost in a sleep, a parked ticket) also counts the claims before (.claude/coord/released.jsonl).
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { awaySpans, merge, workedIn } from './away.ts'
import { efficiency, efficiencyNow, readReadings } from '../../coordinated-roadmap/scripts/usage.ts'
import { PROJECT, REPO, awayOf, bucket, lessWork, median, readTickets, sid, turnSpans, waitsIn, type Ticket } from './state.ts'

const MIN = 60_000
const at = process.argv.indexOf('--since')
const since = at > 0 ? Number(process.argv[at + 1]) : Date.now() - 24 * 60 * MIN
const cols = readTickets()
if (!cols) process.exit(0)
const landed = cols
    .flatMap(c => c.tickets)
    .filter(t => t.landedAt && t.started && Date.parse(t.landedAt) > since)
    .sort((a, b) => Date.parse(a.landedAt!) - Date.parse(b.landedAt!))

const runFile = (t: Ticket) => {
    try {
        return readFileSync(join(REPO, '.claude/bust', `${t.branch}.md`), 'utf8')
    } catch {
        return ''
    }
}

/** The session's transcript and its subagents' transcripts. */
function transcripts(id: string): string[] {
    const root = join(homedir(), '.claude/projects')
    const slug = REPO.replace(/[/.]/g, '-')
    for (const d of readdirSync(root).filter(x => x.startsWith(slug))) {
        const f = join(root, d, `${id}.jsonl`)
        if (!existsSync(f)) continue
        const sub = join(root, d, id, 'subagents')
        return [f, ...(existsSync(sub) ? readdirSync(sub).filter(x => x.endsWith('.jsonl')).map(x => join(sub, x)) : [])]
    }
    return []
}

/** Tokens a set of transcripts used (each reply counted once), and the full code reviews they ran. */
function usage(files: string[]) {
    const seen = new Set<string>()
    let fresh = 0, cached = 0, out = 0, reviews = 0, reviewers = 0
    const calls = new Set<string>()
    for (const f of files)
        for (const line of readFileSync(f, 'utf8').split('\n')) {
            if (!line.includes('"usage"') && !line.includes('code-review') && !line.includes('reviewer')) continue
            let e: any
            try {
                e = JSON.parse(line)
            } catch {
                continue
            }
            const m = e.message
            if (m?.usage && m.id && !seen.has(m.id)) {
                seen.add(m.id)
                fresh += (m.usage.input_tokens ?? 0) + (m.usage.cache_creation_input_tokens ?? 0)
                cached += m.usage.cache_read_input_tokens ?? 0
                out += m.usage.output_tokens ?? 0
            }
            for (const b of Array.isArray(m?.content) ? m.content : [])
                if (b?.type === 'tool_use' && b.name === 'Skill' && b.input?.skill === 'code-review' && !calls.has(b.id)) {
                    calls.add(b.id)
                    if (!/^\s*low\b/.test(b.input?.args ?? '')) reviews++
                } else if (b?.type === 'tool_use' && b.name === 'Agent' && /reviewer/i.test(b.input?.subagent_type ?? '') && !calls.has(b.id)) {
                    calls.add(b.id)
                    reviewers++
                }
        }
    return { fresh, cached, out, reviews, reviewers }
}

type Lock = { label: string; cwd: string; heldMs: number; waitedMs: number; acquiredAt: number }
const lockFile = join(REPO, '.claude/coord/test-lock-history.jsonl')
const locks: Lock[] = existsSync(lockFile)
    ? readFileSync(lockFile, 'utf8').split('\n').flatMap(l => {
          try {
              const r = JSON.parse(l) as Lock
              return r.acquiredAt > since - 24 * 60 * MIN ? [r] : []
          } catch {
              return []
          }
      })
    : []
const lockOf = (branch?: string) => {
    const mine = locks.filter(r => branch && (basename(r.cwd) === branch || basename(r.cwd).startsWith(branch + '-')))
    return { runs: mine.length, held: mine.reduce((s, r) => s + r.heldMs, 0) / MIN, waited: mine.reduce((s, r) => s + r.waitedMs, 0) / MIN }
}

// claims tk release ended: { ticket, session, started, released }, one per line
type Released = { ticket: string; session: string | null; started: string | null; released: string }
const releasedFile = join(REPO, '.claude/coord/released.jsonl')
const released: Released[] = existsSync(releasedFile)
    ? readFileSync(releasedFile, 'utf8').split('\n').flatMap(l => {
          try {
              return [JSON.parse(l) as Released]
          } catch {
              return []
          }
      })
    : []

const k = (n: number) => `${Math.round(n / 1000)}k`
const rows = landed.map(t => {
    const from = Date.parse(t.started!), to = Date.parse(t.landedAt!)
    const away = awayOf(t)
    const wid = sid(t.session)
    const waits = merge(wid ? lessWork(waitsIn(runFile(t), to), turnSpans(wid)) : waitsIn(runFile(t), to))
    // the claims before the one that landed: a dead session's time ends at its transcript's last write
    const before = released
        .filter(r => r.ticket === t.ticket && r.started && Date.parse(r.started) < from && Date.parse(r.released) <= from)
        .map(r => {
            const rid = sid(r.session ?? undefined)
            const files = rid ? transcripts(rid) : []
            const start = Date.parse(r.started!)
            const end = Math.min(Date.parse(r.released), files.length ? statSync(files[0]).mtimeMs : Infinity)
            return { files, worked: end > start ? workedIn(start, end, merge([...away, ...waits])) / MIN : 0 }
        })
    const worked = workedIn(from, to, merge([...away, ...waits])) / MIN + before.reduce((s, b) => s + b.worked, 0)
    const waited = (workedIn(from, to, away) - workedIn(from, to, merge([...away, ...waits]))) / MIN
    const id = sid(t.session)
    const u = usage([...(id ? transcripts(id) : []), ...before.flatMap(b => b.files)])
    return { t, worked, waited, lock: lockOf(t.branch), u, sessions: 1 + before.length }
})
if (!rows.length) process.exit(0)

// how much the usage bought: this period's when it used enough to tell, and the last seven days beside the seven before
const landedAt = cols.flatMap(c => c.tickets).flatMap(t => (t.landedAt ? [Date.parse(t.landedAt)] : []))
const readings = readReadings()
const period = efficiency(landedAt, readings, since, Date.now())
const week = efficiencyNow(landedAt, readings, Date.now())
const usageLine =
    [
        period && `${period.perPoint} in this period (${period.landed} on ${period.points}%)`,
        week && `${week.perPoint} over the last 7 days${week.before === null ? '' : `, ${week.before} over the 7 before`}`,
    ].filter(Boolean).join('; ')

const hoursOn = workedIn(since, Date.now(), awaySpans()) / 3_600_000
const out = [
    `## ${PROJECT.name}: ${rows.length} tickets landed since ${new Date(since).toISOString().slice(0, 16)}Z${usageLine ? '' : `, ${(rows.length / Math.max(hoursOn, 0.1)).toFixed(1)} an hour the computer was on`}`,
    '',
    ...(usageLine ? [`**Tickets landed per 1% of the week's usage: ${usageLine}.** The usage is everything the user does with Claude, not this Roadmap alone.`, ''] : []),
    'Minutes leave out time away and time waiting for the user. Tokens: new input (cache writes included) / cache reads / output.',
    '',
    '| ticket | mode | worked min | waited for user min | test runs | held min | waited in line min | code reviews | reviewer agents | tokens |',
    '|---|---|---|---|---|---|---|---|---|---|',
    ...rows.map(
        r =>
            `| ${r.t.ticket} ${r.t.title}${r.sessions > 1 ? ` (${r.sessions} sessions)` : ''} | ${r.t.mode ?? 'default'} | ${Math.round(r.worked)} | ${Math.round(r.waited)} | ${r.lock.runs} | ${Math.round(r.lock.held)} | ${Math.round(r.lock.waited)} | ${r.u.reviews} | ${r.u.reviewers} | ${k(r.u.fresh)} / ${k(r.u.cached)} / ${k(r.u.out)} |`,
    ),
    '',
]
for (const mode of ['default', 'deep']) {
    const of = rows.filter(r => bucket(r.t.mode) === mode)
    if (!of.length) continue
    const med = (f: (r: (typeof rows)[number]) => number) => Math.round(median(of.map(f)))
    out.push(`- ${mode}, ${of.length} landed, medians: ${med(r => r.worked)} min worked, ${med(r => r.lock.runs)} test runs, ${med(r => r.lock.waited)} min waiting in the test line, ${med(r => r.u.reviews)} code reviews, ${med(r => r.u.reviewers)} reviewer agents, ${k(med(r => r.u.fresh))} new input tokens`)
}
const window = locks.filter(r => r.acquiredAt > since)
if (window.length)
    out.push(`- test lock: ${window.length} runs, ${Math.round(window.reduce((s, r) => s + r.heldMs, 0) / MIN)} min held, ${Math.round(window.reduce((s, r) => s + r.waitedMs, 0) / MIN)} min waited`)
console.log(out.join('\n'))
