#!/usr/bin/env bun
// land: one queued branch onto main in one command, the whole landing chain: mq start, the merge, the project's merge gate, its verdict
// from the log's last line, the collapse to one commit, the worktree's removal, mq done.
//
// The merge and its gate run in the landing folder, `.claude/worktrees/landing`: a locked worktree with HEAD detached, made on the
// first landing and kept. The main checkout stays on main and clean throughout, since other programs read it (an installed app that
// updates from the repo, a dev server); it moves once, by fast-forward to the finished commit.
//
// usage, from the main checkout (run it in the background: the gate takes minutes):
//   bun land.ts <branch> [--subject "<line>"]     merge, gate, collapse, clean up, mq done
//   bun land.ts <branch> --resume                 after a conflict resolved by hand: HEAD is the merge M
//   bun land.ts <branch> --resume --gate-ok "<why>"  after a red gate whose failing file passed alone
//
// Every stop leaves the state reference/landing.md describes, and prints one `stop:` line saying what is left:
//   conflict  the merge is open in the landing folder; resolve it there (reference/landing.md, Conflicts), then --resume
//   red       the landing folder is at M, main untouched; the roadmap SKILL's "Gate red" path takes it
//   refused   nothing changed
// A landing ends with the `landed:` and `ticket:` lines of mq done, then `tell:` with the message to send.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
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

// 1. the merge M
let M: string
mkdirSync(coord, { recursive: true })
if (flag('resume') !== undefined) {
    if (!isWorktree() || inLanding('symbolic-ref', '-q', 'HEAD').ok) stop('refused', `--resume needs ${landing} with HEAD detached at the merge`)
    if (inLanding('rev-parse', '-q', '--verify', 'MERGE_HEAD').ok) stop('conflict', 'the merge is still open: finish it with commit-tree (reference/landing.md, Conflicts), then --resume')
    M = mustLand('rev-parse', 'HEAD')
    if (!git('rev-parse', '-q', '--verify', `${M}^2`).ok) stop('refused', `${landing} is not at a merge commit`)
} else {
    if (git('symbolic-ref', '-q', '--short', 'HEAD').out !== 'main') stop('refused', 'the main checkout is not on main')
    if (git('status', '--porcelain', '-uno').out) stop('refused', 'the main checkout has uncommitted changes')
    if (!git('rev-parse', '-q', '--verify', `refs/heads/${branch}`).ok) stop('refused', `no branch ${branch}`)
    makeLanding()
    const started = mq('start', branch!)
    if (!started.ok) stop('refused', started.out.split('\n').pop()!)
    resetLanding()
    const merged = inLanding('merge', '--no-ff', '--no-edit', '-m', `merge ${branch}`, `refs/heads/${branch}`)
    if (!merged.ok) {
        const files = inLanding('diff', '--name-only', '--diff-filter=U').out.split('\n').filter(Boolean)
        if (files.length) stop('conflict', `${files.join(', ')}: resolve them in ${landing}, finish with commit-tree, then land.ts ${branch} --resume`)
        stop('refused', merged.err || merged.out)
    }
    M = mustLand('rev-parse', 'HEAD')
}
console.log(`merge:   ${branch} as M=${M.slice(0, 10)} on main ${must('rev-parse', '--short', `${M}^1`)}`)

// 2. checks on M
if (!git('merge-base', '--is-ancestor', `refs/heads/${branch}`, M).ok) stop('red', `${branch} has commits M lacks (it moved): mq requeue ${branch} --front`)
if (git('diff', '--check', `${M}^1`, M).out) stop('red', 'conflict markers or whitespace errors in the merge (git diff --check)')
if (!inCi && (existsSync(depsStamp) ? readFileSync(depsStamp, 'utf8') : '') !== deps(M)) {
    console.log('install: the packages changed since the last landing')
    if (!install(landing)) stop('red', `the install failed in ${landing}: the lockfile and the package files do not agree, or the network is down`)
    writeFileSync(depsStamp, deps(M))
}

// 3. the gate, unless a red one was cleared by hand
const cleared = flag('gate-ok')
let log = ''
if (cleared !== undefined) {
    console.log(`gate:    not rerun (${cleared || 'cleared by hand'})`)
} else {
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
    spawnSync('sh', ['-c', `${cmd} > '${log}' 2>&1`], { cwd: landing, stdio: 'ignore' })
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
if (
    must('rev-parse', `${NEW}^{tree}`) !== must('rev-parse', `${M}^{tree}`) ||
    must('cat-file', '-p', NEW).split('\n').filter(l => l.startsWith('parent ')).join() !== `parent ${parent}`
)
    stop('red', `the collapsed commit ${NEW} does not match M=${M}; main untouched`)
const moved = git('symbolic-ref', '-q', '--short', 'HEAD').out === 'main' ? git('merge', '-q', '--ff-only', NEW) : { ok: false, out: 'it is not on main', err: '' }
if (!moved.ok)
    stop('red', `the gate passed but the main checkout could not move to the landed commit (${(moved.err || moved.out).split('\n')[0]}); main untouched. Its own edits in the way: clear them, then land.ts ${branch} --resume --gate-ok "gate passed". Main got another commit: mq requeue ${branch} --front`)
if (deps(parent) !== deps(NEW)) {
    console.log('install: the packages changed, installing in the main checkout')
    if (!install(repo)) console.log('install: left for you: it failed in the main checkout; main has landed regardless')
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
