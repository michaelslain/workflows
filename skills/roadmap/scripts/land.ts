#!/usr/bin/env bun
// land: one queued branch onto main in one command, the whole landing chain: mq start, merge on a detached main, the project's merge gate, its verdict
// from the log's last line, the collapse to one commit, the worktree's removal, mq done.
//
// usage, from the main checkout (run it in the background: the gate takes minutes):
//   bun land.ts <branch> [--subject "<line>"]     merge, gate, collapse, clean up, mq done
//   bun land.ts <branch> --resume                 after a conflict resolved by hand: HEAD is the merge M
//   bun land.ts <branch> --resume --gate-ok "<why>"  after a red gate whose failing file passed alone
//
// Every stop leaves the state reference/landing.md describes, and prints one `stop:` line saying what is left:
//   conflict  the merge is open on a detached HEAD; resolve it (reference/landing.md, Conflicts), then --resume
//   red       HEAD is detached at M, main untouched; the roadmap SKILL's "Gate red" path takes it
//   refused   nothing changed
// A landing ends with the `landed:` and `ticket:` lines of mq done, then `tell:` with the message to send.
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { code, line, run as ciGate } from './cigate.ts'
import { findProject } from './project.ts'

const args = process.argv.slice(2)
const branch = args.find(a => !a.startsWith('--') && !isValue(a))
const flag = (k: string) => {
    const i = args.indexOf(`--${k}`)
    return i >= 0 ? (args[i + 1] ?? '') : undefined
}
function isValue(a: string) {
    const i = args.indexOf(a)
    return i > 0 && ['--subject', '--gate-ok'].includes(args[i - 1])
}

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

const git = (...a: string[]) => {
    const r = spawnSync('git', ['-C', repo, ...a], { encoding: 'utf8' })
    return { ok: r.status === 0, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() }
}
const must = (...a: string[]) => {
    const r = git(...a)
    if (!r.ok) stop('refused', `git ${a.join(' ')}: ${r.err || r.out}`)
    return r.out
}
const mq = (...a: string[]) => {
    const r = spawnSync('bun', [join(import.meta.dir, 'mq.ts'), ...a], { cwd: repo, encoding: 'utf8' })
    return { ok: r.status === 0, out: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim() }
}
const coord = join(repo, '.claude/coord')
const hhmmss = () => new Date().toTimeString().slice(0, 8).replace(/:/g, '')

// 1. the merge M
let M: string
if (flag('resume') !== undefined) {
    if (git('symbolic-ref', '-q', 'HEAD').ok) stop('refused', '--resume needs HEAD detached at the merge')
    if (git('rev-parse', '-q', '--verify', 'MERGE_HEAD').ok) stop('conflict', 'the merge is still open: finish it with commit-tree (reference/landing.md, Conflicts), then --resume')
    M = must('rev-parse', 'HEAD')
    if (!git('rev-parse', '-q', '--verify', `${M}^2`).ok) stop('refused', 'HEAD is not a merge commit')
} else {
    if (git('status', '--porcelain', '-uno').out) stop('refused', 'the main checkout has uncommitted changes')
    if (!git('rev-parse', '-q', '--verify', `refs/heads/${branch}`).ok) stop('refused', `no branch ${branch}`)
    const started = mq('start', branch!)
    if (!started.ok) stop('refused', started.out.split('\n').pop()!)
    must('switch', '-q', '--detach', 'main')
    const merged = git('merge', '--no-ff', '--no-edit', '-m', `merge ${branch}`, `refs/heads/${branch}`)
    if (!merged.ok) {
        const files = git('diff', '--name-only', '--diff-filter=U').out.split('\n').filter(Boolean)
        if (files.length) stop('conflict', `${files.join(', ')}: resolve them, finish with commit-tree, then land.ts ${branch} --resume`)
        stop('refused', merged.err || merged.out)
    }
    M = must('rev-parse', 'HEAD')
}
console.log(`merge:   ${branch} as M=${M.slice(0, 10)} on main ${must('rev-parse', '--short', `${M}^1`)}`)

// 2. checks on M
if (!git('merge-base', '--is-ancestor', `refs/heads/${branch}`, M).ok) stop('red', `${branch} has commits M lacks (it moved): git switch main, then mq requeue ${branch} --front`)
if (git('diff', '--check', `${M}^1`, M).out) stop('red', 'conflict markers or whitespace errors in the merge (git diff --check)')
const changed = git('diff', '--name-only', `${M}^1`, M).out.split('\n').filter(Boolean)
if (changed.some(f => /(^|\/)(package\.json|bun\.lockb?)$/.test(f))) {
    console.log('install: a package file changed, bun install')
    spawnSync('bun', ['install'], { cwd: repo, stdio: 'inherit' })
}

// 3. the gate, unless a red one was cleared by hand
const cleared = flag('gate-ok')
let log = ''
if (cleared !== undefined) {
    console.log(`gate:    not rerun (${cleared || 'cleared by hand'})`)
} else {
    mkdirSync(coord, { recursive: true })
    log = join(coord, `gate-${branch!.replace(/\//g, '-')}-${hhmmss()}.log`)
    mq('note', branch!, '--m', M, '--log', log)
    if (inCi) {
        // cloud mode: the repo's CI runs the gate on M; nothing is tested on this machine
        console.log(`gate:    in CI, check "${project!.cloud!.check}" on gate/${branch}`)
        const v = ciGate(project!, M, branch!, { log })
        if (code(v) !== 0) stop('red', `${line(v)} (log ${log}); a red check is fixed on the branch and requeued, "none" is rerun: land.ts ${branch} --resume`)
        console.log(`gate:    ${line(v).slice(6)}`)
    } else {
    const cmd = gate!.cmd.replaceAll('$M', M)
    console.log(`gate:    ${cmd} > ${log}`)
    spawnSync('sh', ['-c', `${cmd} > '${log}' 2>&1`], { cwd: repo, stdio: 'ignore' })
    // colour codes stripped; a cached green ("tree … already passed") counts like a fresh one
    const last = (readFileSync(log, 'utf8').trimEnd().split('\n').pop() ?? '').replace(/\x1b\[[0-9;]*m/g, '')
    if (![gate!.pass].flat().some(p => last.includes(p))) stop('red', `the gate's last line is "${last.slice(0, 200)}" (log ${log}); rerun only the failing file once: green → land.ts ${branch} --resume --gate-ok "<file> passed alone"`)
    console.log(`gate:    ${last}`)
    }
}
mq('note', branch!, '--m', M)

// 4. collapse to one commit, main's only move
const subjects = git('log', '--reverse', '--no-merges', '--format=%s', `${M}^1..${M}^2`).out.split('\n').filter(Boolean)
const subject = flag('subject') || (subjects.length === 1 ? subjects[0] : ticketTitle(branch!) ?? branch!.replace(/[-_/]+/g, ' ')).toLowerCase()
const msg = join(coord, `land-msg-${hhmmss()}.txt`)
writeFileSync(msg, `${subject}\n\nsquashed from ${branch} (${subjects.length} commits)\n\n${subjects.map(s => `- ${s}`).join('\n')}\n`)
const NEW = must('commit-tree', `${M}^{tree}`, '-p', `${M}^1`, '-F', msg)
const parent = must('rev-parse', `${M}^1`)
must('update-ref', '-m', `land: collapse ${M}`, 'refs/heads/main', NEW, parent)
must('switch', '-q', 'main')
const bad =
    must('rev-parse', 'HEAD^{tree}') !== must('rev-parse', `${M}^{tree}`) ||
    must('rev-parse', 'HEAD^1') !== parent ||
    must('cat-file', '-p', 'HEAD').split('\n').filter(l => l.startsWith('parent ')).length !== 1 ||
    git('status', '--porcelain', '-uno').out !== ''
if (bad) {
    must('update-ref', 'refs/heads/main', parent)
    stop('red', `the collapsed commit does not match M; main put back to ${parent.slice(0, 10)}, M=${M}`)
}
console.log(`main:    ${NEW.slice(0, 10)} ${subject}`)

// 5. clean up: rm-worktree stops what still runs from the worktree, then removes it and the branch
const wt = (git('worktree', 'list', '--porcelain').out.split('\n\n').find(b => b.includes(`branch refs/heads/${branch}`)) ?? '')
    .match(/^worktree (.+)$/m)?.[1]
const inWorktrees = wt && wt.startsWith(join(repo, '.claude/worktrees') + '/')
if (wt && inWorktrees) {
    const r = spawnSync(join(process.env.HOME!, '.claude/skills/roadmap/scripts/rm-worktree'), [wt.split('/').pop()!, M], {
        cwd: repo,
        encoding: 'utf8',
    })
    console.log(`clean:   ${`${r.stdout}${r.stderr}`.trim().split('\n').join('\n         ')}`)
    if (r.status !== 0) console.log('clean:   left for you: the removal above refused; main has landed regardless')
} else if (wt) {
    console.log(`clean:   left for you: worktree ${wt} is outside .claude/worktrees`)
} else {
    if (git('branch', '-D', branch!).ok) console.log(`clean:   no worktree; branch ${branch} deleted`)
}
git('worktree', 'prune')
const report = mq('show', branch!).out
const owed = report.split(/\n## /).find(s => s.startsWith('Cleanup owed'))
if (owed && /\b(port|pid|scratch|\/tmp|\/private)\b/i.test(owed))
    console.log(`clean:   the report's Cleanup owed, for anything outside the worktree:\n${owed.split('\n').slice(1).map(l => `         ${l}`).join('\n')}`)

// 6. record it
const done = mq('done', branch!, '--sha', NEW)
console.log(done.out)

function ticketTitle(b: string): string | null {
    const r = spawnSync('bun', [join(import.meta.dir, 'tk.ts'), 'list'], { cwd: repo, encoding: 'utf8' })
    const line = (r.stdout ?? '').split('\n').find(l => l.includes(b))
    return line?.match(/\b[A-Z]{1,3}\d+\s+(.+?)\s{2,}/)?.[1] ?? null
}
