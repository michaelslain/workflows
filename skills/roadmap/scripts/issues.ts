#!/usr/bin/env bun
// issues: GitHub issues the Roadmap has fixed. An item that fixes one names it `GitHub issue <n>`; that is the whole link.
//
//   issues.ts due                             each open issue whose fix is on GitHub's main: its commit and what the
//                                             ticket says it does. Changes nothing
//   issues.ts close <n> --says "<one line>"   comments `Fixed in <link to the commit>` with that line under it, from the
//                                             account `gh` is signed in to, and closes the issue. Refused when it is not due
//
// Due: every item that names the issue is ticked or dropped, at least one is ticked, and the commits those tickets landed as
// are on origin/main. Runs only in a project whose config has `closeIssues: true`, since the comment is public.
import { spawnSync } from 'node:child_process'
import type { Ticket } from './state.ts'

type Row = Pick<Ticket, 'ticket' | 'about' | 'title' | 'landed'> & { items?: string }
export type Due = { issue: number; shas: string[]; tickets: string[]; about: string[] }

/** The issues an item names. */
export const named = (item: string): number[] => [...item.matchAll(/\bGitHub issue #?(\d+)\b/gi)].map(m => Number(m[1]))

export function due(rows: Row[], pushed: (sha: string) => boolean): Due[] {
    const by = new Map<number, { open: boolean; from: Row[] }>()
    for (const t of rows)
        for (const [, mark, text] of (t.items ?? '').matchAll(/^\s*- \[(.)\] (.+)$/gm))
            for (const n of named(text)) {
                const i = by.get(n) ?? { open: false, from: [] }
                by.set(n, i)
                if (mark === ' ') i.open = true
                else if (mark === 'x' && !i.from.includes(t)) i.from.push(t)
            }
    return [...by].flatMap(([issue, { open, from }]) =>
        open || !from.length || !from.every(t => t.landed && pushed(t.landed)) ? [] : [{ issue, shas: from.map(t => t.landed!), tickets: from.map(t => t.ticket), about: from.map(t => t.about || t.title) }],
    )
}

/** `owner/name` of a GitHub remote, or null. */
export const repoOf = (remote: string): string | null => remote.trim().match(/github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/)?.[1] ?? null

export const comment = (repo: string, shas: string[], says: string): string =>
    `Fixed in ${shas.map(s => `https://github.com/${repo}/commit/${s}`).join(' and ')}\n\n${says.replace(/\s+/g, ' ').trim()}`

if (import.meta.main) {
    const { PROJECT, REPO, readTickets } = await import('./state.ts')
    const die = (m: string): never => { console.error(`issues: ${m}`); process.exit(1) }
    const run = (cmd: string, ...args: string[]) => spawnSync(cmd, args, { cwd: REPO, encoding: 'utf8', timeout: 60_000 })
    const [cmd, n] = process.argv.slice(2)
    if (cmd !== 'due' && cmd !== 'close') die('commands: due, close <n> --says "<one line>"')
    const repo = repoOf(run('git', 'remote', 'get-url', 'origin').stdout ?? '')
    if (!repo) { console.log('none: origin is not on GitHub'); process.exit(0) }
    const rows = (readTickets() ?? die("can't read the Roadmap")).flatMap(c => c.tickets) as Row[]
    const fixed = due(rows, sha => run('git', 'merge-base', '--is-ancestor', sha, 'origin/main').status === 0)
    // an issue someone closed already needs nothing
    const isOpen = (i: number) => {
        const r = run('gh', 'issue', 'view', String(i), '--repo', repo!, '--json', 'state', '--jq', '.state')
        if (r.status !== 0) die(`gh could not read issue ${i}: ${r.stderr.trim().split('\n').pop()}`)
        return r.stdout.trim() === 'OPEN'
    }
    if (cmd === 'due') {
        const open = fixed.filter(d => isOpen(d.issue))
        if (!open.length) console.log('none: no open issue has its fix on GitHub')
        else if (!PROJECT.closeIssues) console.log(`off: ${open.map(d => `issue ${d.issue}`).join(', ')} fixed, but "closeIssues" is false in this project's config: ask the user whether issues are answered and closed from their account`)
        else for (const d of open) console.log(`due: issue ${d.issue}, ${d.tickets.join(' and ')}, ${d.shas.map(s => s.slice(0, 9)).join(' and ')}: ${d.about.join('; ')}`)
    } else {
        if (!PROJECT.closeIssues) die('"closeIssues" is false in this project\'s config: the user has not said to answer issues from their account')
        const d = fixed.find(d => d.issue === Number(n)) ?? die(`issue ${n} is not due: an item that names it is open, or its fix is not on origin/main`)
        const says = process.argv[process.argv.indexOf('--says') + 1]
        if (!process.argv.includes('--says') || !says?.trim()) die('close needs --says "<one line on what is different now>"')
        if (!isOpen(d.issue)) { console.log(`issue ${n} is closed already: nothing posted`); process.exit(0) }
        const r = run('gh', 'issue', 'close', String(d.issue), '--repo', repo!, '--reason', 'completed', '--comment', comment(repo!, d.shas, says))
        if (r.status !== 0) die(`gh did not close issue ${n}: ${r.stderr.trim().split('\n').pop()}`)
        console.log(`closed: https://github.com/${repo}/issues/${d.issue}`)
    }
}
