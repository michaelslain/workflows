#!/usr/bin/env bun
// finish: a ticket's branch queued to land in one command, the mechanical half of a ticket's Finish stage:
// the report (branch, worktree, lock, merge dry run, ticket, Roadmap items, what still runs from the
// worktree, its size, untracked files), mq add, and the message for the roadmap session.
//
// usage, from the ticket's worktree, after its last commit:
//   bun finish.ts --name "<this session's name>" [--preview "<url>"] [--not-done "2 3"]
//                 [--dropped "5: <their words>"] [--review "<who read the last fixes>"]
//                 [--verified "<what was tried and what it showed>"]
//                 [--cleanup "<line>"]... [--kept "<line>"] [--priority]
//
// It prints the message to send (`send to:` then the text, between `---` lines) and the ✅ block to
// reply with. Stops with one `stop:` line, having queued nothing, when the worktree has uncommitted
// tracked changes, its tests left processes running, no roadmap session runs, or mq add refuses.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { show, strays } from './strays.ts'

const args = process.argv.slice(2)
const flag = (k: string) => {
    const i = args.indexOf(`--${k}`)
    return i >= 0 ? args[i + 1] : undefined
}
const flags = (k: string) => args.flatMap((a, i) => (a === `--${k}` && args[i + 1] ? [args[i + 1]] : []))
const stop = (what: string): never => {
    console.log(`stop:    ${what}`)
    process.exit(1)
}
type Ran = { ok: boolean; out: string; err: string }
const run = (cmd: string, a: string[], cwd: string = dir): Ran => {
    const r = spawnSync(cmd, a, { cwd, encoding: 'utf8' })
    return { ok: r.status === 0, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() }
}

const dir: string = run('git', ['rev-parse', '--show-toplevel'], process.cwd()).out || stop('not in a git checkout')
const branch = run('git', ['branch', '--show-current']).out || stop('HEAD is detached')
const common = run('git', ['rev-parse', '--path-format=absolute', '--git-common-dir']).out
const main = common.replace(/\/\.git$/, '')
if (dir === main) stop('run it from the ticket worktree, not the main checkout')
const name = flag('name') ?? stop('--name "<this session\'s name>" is required')
const session = process.env.CLAUDE_CODE_SESSION_ID ?? stop('CLAUDE_CODE_SESSION_ID is not set')

// step 0: committed work only
const status = run('git', ['status', '--porcelain'])
if (!status.ok) stop(`git status failed (${status.err}); the tree is UNKNOWN: git worktree repair ${dir}`)
const dirty = status.out.split('\n').filter(l => l && !l.startsWith('??'))
if (dirty.length) stop(`uncommitted tracked changes (${dirty.length}): commit them through the gate first, then run this again`)
const untracked = status.out.split('\n').filter(l => l.startsWith('??')).map(l => l.slice(3))

// what this session's tests started and never stopped would run on for weeks on the user's computer
const left = strays().filter(p => p.session === session)
if (left.length) stop(`the tests run here left ${left.length} processes: ${left.slice(0, 5).map(show).join(' | ')}. A test this branch adds or changes: make it stop what it starts, also when it fails, and commit. Another test: add an item naming it to the plan's "## Roadmap". Then kill ${left.map(p => p.pid).join(' ')} and run this again`)

const sc = (cmd: string, a: string[]) => run('bun', [join(import.meta.dir, cmd), ...a], main)

// the report
const lockLine = (run('git', ['worktree', 'list', '--porcelain']).out.split('\n\n').find(b => b.startsWith(`worktree ${dir}\n`)) ?? '')
    .split('\n')
    .find(l => l.startsWith('locked'))
const lock = lockLine ? `locked (${lockLine.replace(/^locked ?/, '') || 'no reason'})` : 'not locked'
const dry = run('git', ['merge-tree', '--write-tree', '--name-only', 'main', 'HEAD'])
const merge = dry.ok ? 'clean against main' : `conflicts with main in ${dry.out.split('\n').slice(1).filter(l => l && !/^(Auto-merging|CONFLICT)/.test(l)).join(', ')}`
const ahead = run('git', ['rev-list', '--count', 'main..HEAD']).out

type T = { ticket: string; branch?: string; status: string }
const groups = JSON.parse(sc('tk.ts', ['list', '--json']).out || '[]') as { tickets: T[] }[]
const ticket = groups.flatMap(g => g.tickets).find(t => t.status === 'in progress' && t.branch === branch)?.ticket
const notDone = flag('not-done')
const dropped = flag('dropped')
const ticketLine = ticket
    ? [ticket, notDone ? `items ${notDone} not done` : 'all items done', dropped && `item ${dropped.replace(/^(\d+):\s*/, '$1 dropped by the user: "')}"`]
          .filter(Boolean)
          .join(' · ')
          .replace(/^([A-Z]{1,3}\d+) · /, '$1, ')
    : 'none'

// the follow-ups written during the run: the `## Roadmap` items of the worktree's own plans, and of any
// input plan in the main checkout that names this branch under "Where to continue"
const roadmapItems = (text: string) =>
    (text.split(/\n## /).find(s => s.startsWith('Roadmap')) ?? '')
        .split('\n')
        .slice(1)
        .filter(l => l.startsWith('- '))
const plansIn = (folder: string, keep: (f: string, text: string) => boolean) =>
    existsSync(folder)
        ? readdirSync(folder)
              .filter(f => f.endsWith('.md'))
              .flatMap(f => {
                  const t = readFileSync(join(folder, f), 'utf8')
                  return keep(f, t) ? roadmapItems(t) : []
              })
        : []
const named = new RegExp(`\\b${branch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`)
const roadmap = [
    ...new Set([
        ...(dir === main ? [] : plansIn(join(dir, '.claude/plans'), () => true)),
        ...plansIn(join(main, '.claude/plans'), (f, t) => f.endsWith('-input.md') && named.test(t.match(/\*\*Where to continue:\*\*([^\n]*\n?){1,4}/)?.[0] ?? '')),
    ]),
]

// what still runs from the worktree: listening processes whose cwd or command line is inside it
const pids = new Set(
    [
        ...run('pgrep', ['-f', `${dir}/`], main).out.split('\n'),
        ...run('lsof', ['-a', '-d', 'cwd', '-Fpn'], main)
            .out.split('\n')
            .reduce<{ p: string; hits: string[] }>(
                (acc, l) => {
                    if (l.startsWith('p')) acc.p = l.slice(1)
                    else if (l.startsWith('n') && (l.slice(1) === dir || l.slice(1).startsWith(`${dir}/`))) acc.hits.push(acc.p)
                    return acc
                },
                { p: '', hits: [] },
            ).hits,
    ].filter(Boolean),
)
const servers: string[] = []
for (const pid of pids) {
    const cmd = run('ps', ['-o', 'command=', '-p', pid], main).out
    if (!/(^|\/)(node|bun|esbuild|vite)( |$)|Google Chrome/.test(cmd)) continue
    const ports = [...run('lsof', ['-a', '-p', pid, '-iTCP', '-sTCP:LISTEN', '-Fn'], main).out.matchAll(/:(\d+)$/gm)].map(m => m[1])
    const what = /storybook/i.test(cmd) ? 'storybook' : /vite/.test(cmd) ? 'vite' : cmd.split(' ')[0].split('/').pop()
    if (ports.length) servers.push(`${what} on :${[...new Set(ports)].join(', :')} (pid ${pid})`)
}
const size = run('du', ['-sh', dir], main).out.split('\t')[0]
const cleanup = [
    ...servers,
    ...flags('cleanup'),
    ...untracked.map(f => `untracked ${join(dir, f)}`),
    `worktree dir ${dir} (${size})`,
]
const preview = flag('preview') ?? (servers.length ? servers[0] : '<unknown — no dev server running>')

const report = [
    `Branch:   ${branch}`,
    `Worktree: ${dir}`,
    `Lock:     ${lock}`,
    `Merge:    ${merge} (${ahead} commits ahead)`,
    `Preview:  ${preview}`,
    `Ticket:   ${ticketLine}`,
    `Review:   ${flag('review') ?? 'not said'}`,
    `Verified: ${flag('verified') ?? 'not said'}`,
    `Roadmap:  ${roadmap.length ? roadmap.join('\n          ') : 'none'}`,
    `Cleanup:  ${cleanup.join('\n          ')}`,
    ...(flag('kept') ? [`Kept:     ${flag('kept')}`] : []),
].join('\n')

// queue it
const who = sc('mq.ts', ['who'])
const to = who.out.match(/^to:\s+(.+)$/m)?.[1]
const handingOver = /handing over/.test(who.err)
if (!handingOver && (!who.ok || !to)) stop('no roadmap session is running; run /roadmap in the session that should land branches, then run this again')
if (!handingOver && /^warning:/m.test(who.out)) stop(`two sessions are named "${to}"; rename one, then run this again`)
const file = join(main, '.claude/coord', `report-${branch.replace(/\//g, '-')}.md`)
writeFileSync(file, report + '\n')
const priority = args.includes('--priority')
const add = sc('mq.ts', ['add', '--branch', branch, '--worktree', dir, '--from', name, '--session-id', session, '--report-file', file, ...(priority ? ['--priority'] : [])])
if (!add.ok) stop(`could not queue ${branch}: ${(add.err || add.out).split('\n').pop()}`)

if (handingOver) {
    console.log('send:    nothing: a new roadmap thread is starting and lands the queue when it starts')
    console.log('reply:')
    console.log('✅ queued for the new roadmap thread')
    console.log(add.out.split('\n').filter(l => !l.startsWith('basis:')).join('\n'))
    process.exit(0)
}
console.log(`send to: ${to}`)
console.log('---')
console.log(`merge queue: ${branch} is ready to land${priority ? ', priority' : ''} (report below)`)
console.log('Read ~/.claude/skills/roadmap/SKILL.md if /roadmap is not loaded, then run its loop. The branch is queued (mq show ' + branch + ').')
console.log('')
console.log(report)
console.log('---')
console.log('reply:')
console.log('✅ sent to the roadmap session')
console.log(add.out.split('\n').filter(l => !l.startsWith('basis:')).join('\n'))
