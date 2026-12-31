#!/usr/bin/env bun
// land: a queued branch, or a few together, onto main in one command, the whole landing chain: mq start, the merge, the project's merge gate, its verdict
// from the log's last line, the collapse to one commit, the worktree's removal, mq done.
//
// The merge and its gate run in the landing folder, `.claude/worktrees/landing`: a locked worktree with HEAD detached, made on the
// first landing and kept. The main checkout stays on main and clean throughout, since other programs read it (an installed app that
// updates from the repo, a dev server); it moves once, by fast-forward to the finished commit.
//
// usage, from the main checkout (run it in the background: the gate takes minutes):
//   bun land.ts <branch> [--subject "<line>"]     merge, gate, collapse, clean up, mq done
//   bun land.ts <branch> <branch> …               a group: merged one on top of the other, one gate for all, one commit each on main.
//                                                 A branch that does not merge cleanly on the ones before it is left in the queue.
//                                                 --subject, repeated, names them in order
//   bun land.ts <branch> --resume                 after a conflict resolved by hand: HEAD is the merge M
//   bun land.ts <branch> --resume --gate-ok "<why>"  after a red gate whose failing file passed alone; <why> names
//                                                     every file its log says failed, or it is refused
//
// Every stop leaves the state reference/landing.md describes, and prints one `stop:` line saying what is left:
//   conflict  the merge is open in the landing folder; resolve it there (reference/landing.md, Conflicts), then --resume
//             A group's M holds every branch; --resume names its first one, or `mq requeue <first> --front` splits it up
//   red       the landing folder is at M, main untouched; the roadmap SKILL's "Gate red" path takes it. A red gate the
//             computer slept through is run again by itself, once
//   refused   nothing changed
// A landing ends with the `landed:` and `ticket:` lines of mq done, then `tell:` with the message to send.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { awakeMs } from './away.ts'
import { code, line, run as ciGate } from './cigate.ts'
import { failedLine, failedTests, notNamed } from './gatefail.ts'
import { holdLanding } from './heavy.ts'
import { helpIfAsked } from './help.ts'
import { findProject } from './project.ts'
import { MARK, marked, stopAll } from './strays.ts'
import { watcherRuns } from './watcher.ts'

helpIfAsked(import.meta.path)
const args = process.argv.slice(2)
const named = args.filter((a, i) => !a.startsWith('--') && !['--subject', '--gate-ok'].includes(args[i - 1]))
const branch = named[0]
const flag = (k: string) => {
    const i = args.indexOf(`--${k}`)
    return i >= 0 ? (args[i + 1] ?? '') : undefined
}
const subjectsGiven = args.flatMap((a, i) => (a === '--subject' ? [args[i + 1] ?? ''] : []))

const stop = (kind: string, what: string): never => {
    console.log(`stop:    ${kind}: ${what}`)
    process.exit(kind === 'refused' ? 1 : 2)
}

const project = findProject()
if (!project) stop('refused', 'no roadmap project here')
const repo = project!.repo
const gate = project!.mergeGate
const inCi = project!.mode === 'cloud'
if (!gate && !inCi) stop('refused', `${project!.slug} has no "mergeGate" in its config; land it by hand with reference/landing.md`)
if (!branch) stop('refused', 'usage: land.ts <branch> [--resume] [--gate-ok "<why>"] [--subject "<line>"]')

const gitAt = (dir: string, a: string[]) => {
    const r = spawnSync('git', ['-C', dir, ...a], { encoding: 'utf8', maxBuffer: 1 << 28 })
    return { ok: r.status === 0, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() }
}
const mustAt = (dir: string, a: string[]) => {
    const r = gitAt(dir, a)
    if (!r.ok) stop('refused', `git ${a.join(' ')}: ${r.err || r.out}`)
    return r.out
}
// git and must act on the main checkout, inLanding and mustLand on the landing folder
const landing = join(repo, '.claude/worktrees/landing')
const git = (...a: string[]) => gitAt(repo, a)
const must = (...a: string[]) => mustAt(repo, a)
const inLanding = (...a: string[]) => gitAt(landing, a)
const mustLand = (...a: string[]) => mustAt(landing, a)
const mq = (...a: string[]) => {
    const r = spawnSync('bun', [join(import.meta.dir, 'mq.ts'), ...a], { cwd: repo, encoding: 'utf8' })
    return { ok: r.status === 0, out: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim() }
}
const coord = join(repo, '.claude/coord')
const hhmmss = () => new Date().toTimeString().slice(0, 8).replace(/:/g, '')

/** The landing folder is a worktree of its own. A folder git does not know answers for the main checkout, which a reset here would hit. */
const isWorktree = () => {
    const top = existsSync(landing) && inLanding('rev-parse', '--show-toplevel')
    return !!top && top.ok && realpathSync(top.out) === realpathSync(landing)
}
/** Makes the landing folder on the first landing. */
function makeLanding() {
    if (!existsSync(landing)) {
        console.log(`folder:  making ${landing}`)
        const r = spawnSync(join(import.meta.dir, 'mk-worktree'), ['landing', 'main'], { cwd: repo, encoding: 'utf8' })
        if (r.status !== 0) stop('refused', `the landing folder could not be made: ${(r.stderr ?? '').trim()}`)
        mustLand('switch', '-q', '--detach', 'main')
        must('branch', '-q', '-D', 'landing')
        writeFileSync(depsStamp, deps('main'))
    }
    if (!isWorktree()) stop('refused', `${landing} is not a worktree of this repo; look at what it holds, then remove it (git worktree prune) and land again`)
}
/** Puts it at main with nothing left over from the last landing. Only once mq start says no other landing is using it. */
function resetLanding() {
    mustLand('reset', '-q', '--hard')
    mustLand('clean', '-fdq')
    mustLand('switch', '-q', '--detach', 'main')
}
// what an install depends on, as git's own hashes: the manifests, the lockfile and the patches
const DEPS = /(^|\/)(package\.json|bun\.lockb?|pnpm-lock\.yaml|yarn\.lock|package-lock\.json)$|^patches\//
const depsStamp = join(coord, 'landing-deps')
const deps = (rev: string) => must('ls-tree', '-r', rev).split('\n').filter(l => DEPS.test(l.split('\t')[1] ?? '')).join('\n')
function install(dir: string): boolean {
    const cmd = [
        ['bun.lock', 'bun install --frozen-lockfile'],
        ['bun.lockb', 'bun install --frozen-lockfile'],
        ['pnpm-lock.yaml', 'pnpm install --frozen-lockfile'],
        ['yarn.lock', 'yarn install --frozen-lockfile'],
        ['package-lock.json', 'npm ci'],
    ].find(([f]) => existsSync(join(dir, f)))?.[1]
    return !cmd || spawnSync('sh', ['-c', cmd], { cwd: dir, stdio: 'inherit' }).status === 0
}

// 1. the merge M. A group's M has main as its first parent and, as its second, the last of a chain of merges, one a branch
type Part = { branch: string; m: string; subject?: string }
const GROUP = 'landing group: '
/** The branches after the first that merge cleanly on top of it, as a chain of merge commits made without a folder; the first alone when it conflicts. */
function chain(branches: string[]): Part[] {
    const parts: Part[] = []
    let on = must('rev-parse', 'main')
    for (const [i, b] of branches.entries()) {
        const tip = git('rev-parse', '-q', '--verify', `refs/heads/${b}`)
        const skip = (why: string) => console.log(`group:   ${b} left in the queue: ${why}`)
        if (!tip.ok) stop('refused', `no branch ${b}`)
        const tree = git('merge-tree', '--write-tree', on, tip.out)
        const m = tree.ok ? must('commit-tree', tree.out.split('\n')[0], '-p', on, '-p', tip.out, '-m', `merge ${b}`) : ''
        if (!m || git('diff', '--check', on, m).out) {
            // the first one's own trouble is shown by landing it alone
            if (i === 0) return []
            skip(m ? 'conflict markers or whitespace errors' : 'it does not merge cleanly on the ones before it')
            continue
        }
        parts.push({ branch: b, m, subject: subjectsGiven[i] })
        on = m
    }
    return parts
}
/** The group a merge commit holds, from its message; null for one branch's merge. */
function groupOf(rev: string): Part[] | null {
    const body = must('log', '-1', '--format=%B', rev)
    return body.startsWith(GROUP) ? (JSON.parse(body.slice(GROUP.length)) as Part[]) : null
}
let M: string
let parts: Part[] | null = null
mkdirSync(coord, { recursive: true })
if (flag('resume') !== undefined) {
    if (!isWorktree() || inLanding('symbolic-ref', '-q', 'HEAD').ok) stop('refused', `--resume needs ${landing} with HEAD detached at the merge`)
    if (inLanding('rev-parse', '-q', '--verify', 'MERGE_HEAD').ok) stop('conflict', 'the merge is still open: finish it with commit-tree (reference/landing.md, Conflicts), then --resume')
    M = mustLand('rev-parse', 'HEAD')
    if (!git('rev-parse', '-q', '--verify', `${M}^2`).ok) stop('refused', `${landing} is not at a merge commit`)
    parts = groupOf(M)
    if (parts && parts[0].branch !== branch) stop('refused', `${landing} holds the group ${parts.map(p => p.branch).join(', ')}: --resume names ${parts[0].branch}`)
} else {
    if (git('symbolic-ref', '-q', '--short', 'HEAD').out !== 'main') stop('refused', 'the main checkout is not on main')
    if (git('status', '--porcelain', '-uno').out) stop('refused', 'the main checkout has uncommitted changes')
    if (!git('rev-parse', '-q', '--verify', `refs/heads/${branch}`).ok) stop('refused', `no branch ${branch}`)
    makeLanding()
    if (new Set(named).size !== named.length) stop('refused', 'the same branch is named twice')
    const group = named.length > 1 ? chain(named) : []
    const started = mq('start', branch!, ...(group.length > 1 ? ['--with', group.slice(1).map(p => p.branch).join(',')] : []))
    if (!started.ok) stop('refused', started.out.split('\n').pop()!)
    resetLanding()
    if (group.length > 1) {
        parts = group
        const top = group[group.length - 1].m
        mustLand('reset', '-q', '--hard', must('commit-tree', `${top}^{tree}`, '-p', 'main', '-p', top, '-m', GROUP + JSON.stringify(group)))
    }
    const merged = parts ? { ok: true, out: '', err: '' } : inLanding('merge', '--no-ff', '--no-edit', '-m', `merge ${branch}`, `refs/heads/${branch}`)
    if (!merged.ok) {
        const files = inLanding('diff', '--name-only', '--diff-filter=U').out.split('\n').filter(Boolean)
        if (files.length) stop('conflict', `${files.join(', ')}: resolve them in ${landing}, finish with commit-tree, then land.ts ${branch} --resume`)
        stop('refused', merged.err || merged.out)
    }
    M = mustLand('rev-parse', 'HEAD')
}
parts ??= [{ branch: branch!, m: M, subject: flag('subject') }]
const names = parts.map(p => p.branch).join(' + ')
console.log(`merge:   ${names} as M=${M.slice(0, 10)} on main ${must('rev-parse', '--short', `${M}^1`)}`)

// 2. checks on M
for (const p of parts)
    if (!git('merge-base', '--is-ancestor', `refs/heads/${p.branch}`, p.m).ok) stop('red', `${p.branch} has commits M lacks (it moved): mq requeue ${branch} --front`)
if (git('diff', '--check', `${M}^1`, M).out) stop('red', 'conflict markers or whitespace errors in the merge (git diff --check)')
if (!inCi && (existsSync(depsStamp) ? readFileSync(depsStamp, 'utf8') : '') !== deps(M)) {
    console.log('install: the packages changed since the last landing')
    if (!install(landing)) stop('red', `the install failed in ${landing}: the lockfile and the package files do not agree, or the network is down`)
    writeFileSync(depsStamp, deps(M))
}

// 3. the gate, unless a red one was cleared by hand
const cleared = flag('gate-ok')
const split = parts.length > 1 ? `; still red → mq requeue ${branch} --front, then land ${names.replaceAll(' + ', ', ')} one at a time to find the one that breaks` : ''
let log = ''
if (cleared !== undefined) {
    // the newest gate of this landing, when it is the one being cleared
    const prefix = `gate-${branch!.replace(/\//g, '-')}-`
    const gates = existsSync(coord) ? readdirSync(coord).filter(f => f.startsWith(prefix) && /^\d+\.log$/.test(f.slice(prefix.length))) : []
    const newest = gates.map(f => join(coord, f)).sort((a, b) => statSync(a).mtimeMs - statSync(b).mtimeMs).pop()
    const text = newest ? readFileSync(newest, 'utf8') : ''
    const missed = gate && [gate.pass].flat().some(p => (text.trimEnd().split('\n').pop() ?? '').includes(p)) ? [] : notNamed(failedTests(text), cleared)
    if (missed.length) stop('red', `--gate-ok does not name ${missed.join(' or ')}, which failed in ${newest}. Rerun each failed file alone: all green → land.ts ${branch} --resume --gate-ok "${missed.join(' + ')} passed alone"${split}`)
    console.log(`gate:    not rerun (${cleared || 'cleared by hand'})`)
} else {
    log = join(coord, `gate-${branch!.replace(/\//g, '-')}-${hhmmss()}.log`)
    mq('note', branch!, '--m', M, '--log', log)
    if (inCi) {
        // cloud mode: the repo's CI runs the gate on M; nothing is tested on this machine
        console.log(`gate:    in CI, check "${project!.cloud!.check}" on gate/${branch}`)
        const v = ciGate(project!, M, branch!, { log })
        if (code(v) !== 0) stop('red', `${line(v)} (log ${log}); a red check is fixed on the branch and requeued, "none" is rerun: land.ts ${branch} --resume${split}`)
        console.log(`gate:    ${line(v).slice(6)}`)
    } else {
    const cmd = gate!.cmd.replaceAll('$M', M)
    const passes = (l: string) => [gate!.pass].flat().some(p => l.includes(p))
    let last = ''
    let slept = false
    for (const again of [false, true]) {
    if (again) {
        console.log(`gate:    void, the computer slept while it ran (log ${log}); it runs again once the computer is awake`)
        while (awakeMs() < 30_000) Bun.sleepSync(5000)
        log = join(coord, `gate-${branch!.replace(/\//g, '-')}-${hhmmss()}.log`)
        mq('note', branch!, '--m', M, '--log', log)
    }
    console.log(`gate:    ${cmd} > ${log}`)
    const began = Date.now()
    const run = crypto.randomUUID()
    const giveBack = holdLanding(`the landing gate of ${names}`)
    spawnSync('nice', ['-n', '10', 'sh', '-c', `${cmd} > '${log}' 2>&1`], { cwd: landing, stdio: 'ignore', env: { ...process.env, [MARK]: run } })
    giveBack()
    // what the tests started and never stopped; one still there two seconds later is not just on its way out
    if (marked(run).length) Bun.sleepSync(2000)
    const left = marked(run)
    if (left.length) {
        stopAll(left)
        console.log(`strays:  the tests left ${left.length} processes running, stopped now: ${[...new Set(left.map(p => p.cmd.slice(0, 160)))].slice(0, 5).join(' | ')} // do: find the test that starts it (git grep the folder's name) and add one Roadmap item, unless one is there: that test stops what it starts`)
    }
    // colour codes stripped; a cached green ("tree … already passed") counts like a fresh one
    last = (readFileSync(log, 'utf8').trimEnd().split('\n').pop() ?? '').replace(/\x1b\[[0-9;]*m/g, '')
    // red, and the last full wake is later than the start: tests time out across a sleep, so it says nothing
    slept = !passes(last) && awakeMs() < Date.now() - began
    if (!slept) break
    }
    if (!passes(last)) {
        if (slept) stop('red', `void: the computer slept during both runs (log ${log}). No test to rerun: once it stays open, land.ts ${branch} --resume`)
        const failed = failedTests(readFileSync(log, 'utf8'))
        const said = failed.length ? `failed: ${failedLine(failed)}` : 'no failed test is named in the log'
        stop('red', `the gate's last line is "${last.slice(0, 200)}" (log ${log}); ${said}; rerun only the failing file once: green → land.ts ${branch} --resume --gate-ok "<file> passed alone"${split}`)
    }
    console.log(`gate:    ${last}`)
    }
}
mq('note', branch!, '--m', M)

// 4. collapse to one commit a branch, main's only move
const parent = must('rev-parse', `${M}^1`)
const commits: (Part & { sha: string; subject: string })[] = []
for (const p of parts) {
    const on = commits.at(-1)?.sha ?? parent
    const subjects = git('log', '--reverse', '--no-merges', '--format=%s', `${p.m}^1..${p.m}^2`).out.split('\n').filter(Boolean)
    const subject = p.subject || (subjects.length === 1 ? subjects[0] : ticketTitle(p.branch) ?? p.branch.replace(/[-_/]+/g, ' ')).toLowerCase()
    const msg = join(coord, `land-msg-${hhmmss()}.txt`)
    writeFileSync(msg, `${subject}\n\nsquashed from ${p.branch} (${subjects.length} commits)\n\n${subjects.map(s => `- ${s}`).join('\n')}\n`)
    const sha = must('commit-tree', `${p.m}^{tree}`, '-p', on, '-F', msg)
    if (must('cat-file', '-p', sha).split('\n').filter(l => l.startsWith('parent ')).join() !== `parent ${on}`) stop('red', `the collapsed commit ${sha} does not sit on ${on}; main untouched`)
    commits.push({ ...p, sha, subject })
}
const NEW = commits[commits.length - 1].sha
if (must('rev-parse', `${NEW}^{tree}`) !== must('rev-parse', `${M}^{tree}`)) stop('red', `the collapsed commit ${NEW} does not match M=${M}; main untouched`)
const moved = git('symbolic-ref', '-q', '--short', 'HEAD').out === 'main' ? git('merge', '-q', '--ff-only', NEW) : { ok: false, out: 'it is not on main', err: '' }
if (!moved.ok)
    stop('red', `the gate passed but the main checkout could not move to the landed commit (${(moved.err || moved.out).split('\n')[0]}); main untouched. Its own edits in the way: clear them, then land.ts ${branch} --resume --gate-ok "gate passed". Main got another commit: mq requeue ${branch} --front`)
if (deps(parent) !== deps(NEW)) {
    console.log('install: the packages changed, installing in the main checkout')
    if (!install(repo)) console.log('install: left for you: it failed in the main checkout; main has landed regardless')
}
for (const c of commits) console.log(`main:    ${c.sha.slice(0, 10)} ${c.subject}`)

// 5. clean up, a branch at a time: rm-worktree stops what still runs from the worktree, then removes it and the branch
for (const c of commits) {
    const wt = (git('worktree', 'list', '--porcelain').out.split('\n\n').find(b => b.includes(`branch refs/heads/${c.branch}`)) ?? '')
        .match(/^worktree (.+)$/m)?.[1]
    const inWorktrees = wt && wt.startsWith(join(repo, '.claude/worktrees') + '/')
    if (wt && inWorktrees) {
        const r = spawnSync(join(process.env.HOME!, '.claude/skills/roadmap/scripts/rm-worktree'), [wt.split('/').pop()!, c.m], {
            cwd: repo,
            encoding: 'utf8',
        })
        console.log(`clean:   ${`${r.stdout}${r.stderr}`.trim().split('\n').join('\n         ')}`)
        if (r.status !== 0) console.log('clean:   left for you: the removal above refused; main has landed regardless')
    } else if (wt) {
        console.log(`clean:   left for you: worktree ${wt} is outside .claude/worktrees`)
    } else if (!git('merge-base', '--is-ancestor', `refs/heads/${c.branch}`, c.m).ok) {
        console.log(`clean:   branch ${c.branch} kept: it has commits that did not land; mq requeue ${c.branch} --front`)
    } else {
        if (git('branch', '-D', c.branch).ok) console.log(`clean:   no worktree; branch ${c.branch} deleted`)
    }
    git('worktree', 'prune')
    const report = mq('show', c.branch).out
    const owed = report.split(/\n## /).find(s => s.startsWith('Cleanup owed'))
    if (owed && /\b(port|pid|scratch|\/tmp|\/private)\b/i.test(owed))
        console.log(`clean:   the report's Cleanup owed, for anything outside the worktree:\n${owed.split('\n').slice(1).map(l => `         ${l}`).join('\n')}`)

    // 6. record it
    const done = mq('done', c.branch, '--sha', c.sha)
    console.log(done.out)
}
// without one nobody is told of a fault, a free place or a page that stopped getting data
if (!watcherRuns(repo)) console.log('watch:   no watcher runs for this project // do: start watch.ts again in the background, as at the start of the run')

function ticketTitle(b: string): string | null {
    const r = spawnSync('bun', [join(import.meta.dir, 'tk.ts'), 'list'], { cwd: repo, encoding: 'utf8' })
    const line = (r.stdout ?? '').split('\n').find(l => l.includes(b))
    return line?.match(/\b[A-Z]{1,3}\d+\s+(.+?)\s{2,}/)?.[1] ?? null
}
