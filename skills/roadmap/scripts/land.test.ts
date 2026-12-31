// Landings in a scratch repo: the main checkout stays on main and clean while a merge is tested, and moves once.
import { expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const DIR = import.meta.dir

/** A repo with one commit on main, and a gate that records what the main checkout looks like while it runs. */
function scratch(verdict = 'exit 0') {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'land-test-')))
    const repo = join(root, 'repo')
    mkdirSync(repo)
    mkdirSync(join(root, 'projects/blank'), { recursive: true })
    const env: Record<string, string | undefined> = {
        ...process.env,
        TK_PROJECTS: join(root, 'projects'),
        TK_PROJECT: 'blank',
        TK_REPO: '',
        TK_VAULT: '',
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_AUTHOR_NAME: 't',
        GIT_AUTHOR_EMAIL: 't@example.com',
        GIT_COMMITTER_NAME: 't',
        GIT_COMMITTER_EMAIL: 't@example.com',
    }
    const git = (...a: string[]) => spawnSync('git', ['-C', repo, ...a], { encoding: 'utf8', env }).stdout.trim()
    const seen = join(root, 'seen')
    writeFileSync(
        join(root, 'projects/blank/project.json'),
        JSON.stringify({
            name: 'Blank',
            repo,
            vault: root,
            base: 'Roadmap.base.jsonl',
            mergeGate: {
                cmd: `(git -C '${repo}' symbolic-ref --short HEAD; git -C '${repo}' status --porcelain; git -C '${repo}' rev-parse HEAD; pwd; cat a.txt) > '${seen}'; echo "${verdict}"`,
                pass: ['exit 0'],
            },
        }),
    )
    git('init', '-q', '-b', 'main')
    writeFileSync(join(repo, '.gitignore'), '.claude/\n')
    writeFileSync(join(repo, 'a.txt'), 'one\n')
    git('add', '-A')
    git('commit', '-qm', ':sunrise:')
    const branch = (name: string, text: string, file = 'a.txt') => {
        git('switch', '-qc', name)
        writeFileSync(join(repo, file), text)
        git('add', file)
        git('commit', '-qm', `write ${name}`)
        git('switch', '-q', 'main')
        const report = join(root, `${name}.md`)
        writeFileSync(report, 'done')
        const r = spawnSync('bun', [join(DIR, 'mq.ts'), 'add', '--branch', name, '--worktree', repo, '--from', 'x', '--session-id', 'x', '--report-file', report], { cwd: repo, encoding: 'utf8', env })
        expect(`${r.status} ${r.stderr}`).toBe('0 ')
    }
    const land = (...a: string[]) => spawnSync('bun', [join(DIR, 'land.ts'), ...a], { cwd: repo, encoding: 'utf8', env })
    return { repo, landing: join(repo, '.claude/worktrees/landing'), git, seen, branch, land, env }
}
const clean = (s: ReturnType<typeof scratch>) => {
    expect(s.git('symbolic-ref', '--short', 'HEAD')).toBe('main')
    expect(s.git('status', '--porcelain')).toBe('')
}

test('a landing tests the merge in its own folder and moves main once, to one commit', () => {
    const s = scratch()
    const before = s.git('rev-parse', 'main')
    s.branch('first', 'two\n')
    const r = s.land('first')
    expect(`${r.status} ${r.stdout}${r.stderr}`).toStartWith('0 ')
    expect(readFileSync(s.seen, 'utf8')).toBe(`main\n${before}\n${s.landing}\ntwo\n`)
    clean(s)
    expect(s.git('rev-list', '--count', `${before}..main`)).toBe('1')
    expect(readFileSync(join(s.repo, 'a.txt'), 'utf8')).toBe('two\n')
    expect(s.git('branch', '--format=%(refname:short)').split('\n')).toEqual(['main'])
    // the next one reuses the folder, whatever a test left in it
    writeFileSync(join(s.landing, 'left.txt'), 'x')
    writeFileSync(join(s.landing, 'a.txt'), 'edited by a test\n')
    s.branch('second', 'three\n')
    expect(s.land('second').status).toBe(0)
    expect(existsSync(join(s.landing, 'left.txt'))).toBe(false)
    expect(readFileSync(join(s.repo, 'a.txt'), 'utf8')).toBe('three\n')
}, 60_000)

test('a red gate leaves the main checkout as it was, and --resume lands it once cleared', () => {
    const s = scratch('exit 1')
    const before = s.git('rev-parse', 'main')
    s.branch('red', 'two\n')
    const r = s.land('red')
    expect(r.status).toBe(2)
    expect(r.stdout).toContain('stop:    red')
    clean(s)
    expect(s.git('rev-parse', 'main')).toBe(before)
    expect(s.land('red', '--resume', '--gate-ok', 'a.test.ts passed alone').status).toBe(0)
    clean(s)
    expect(readFileSync(join(s.repo, 'a.txt'), 'utf8')).toBe('two\n')
}, 60_000)

test('a red gate the computer slept through is run again by itself, and lands when that is green', () => {
    // red the first time, green after; the kernel says "asleep since the last wake" once, right after the first run
    const s = scratch('$(if [ -e ../ran ]; then echo exit 0; else touch ../ran; echo exit 1; fi)')
    const ran = join(s.repo, '.claude/worktrees/ran')
    const bin = mkdtempSync(join(tmpdir(), 'land-bin-'))
    const kernel = (sleep: number, wake: number) => `echo '{ sec = ${sleep}, usec = 0 }'; echo '{ sec = ${wake}, usec = 0 }'`
    writeFileSync(
        join(bin, 'sysctl'),
        `#!/bin/sh\ncase "$*" in *kern.sleeptime*) ;; *) exec /usr/sbin/sysctl "$@" ;; esac\nif [ -e '${ran}' ] && [ ! -e '${ran}-told' ]; then touch '${ran}-told'; ${kernel(2, 1)}; else ${kernel(1, 2)}; fi\n`,
        { mode: 0o755 },
    )
    s.env.PATH = `${bin}:${process.env.PATH}`
    s.branch('first', 'two\n')
    const r = s.land('first')
    expect(`${r.status} ${r.stdout}${r.stderr}`).toStartWith('0 ')
    expect(r.stdout).toContain('gate:    void, the computer slept')
    clean(s)
    expect(readFileSync(join(s.repo, 'a.txt'), 'utf8')).toBe('two\n')
}, 60_000)

test('a red gate names the test that failed, and is cleared only for that file', () => {
    const s = scratch('src/a.test.ts:\nsome error\nsrc/b.test.ts:\n(fail) b keeps its order [3.10ms]\nsrc/c.test.ts:\n 1 fail\nred')
    s.branch('red', 'two\n')
    expect(s.land('red').stdout).toContain('failed: src/b.test.ts (b keeps its order)')
    const wrong = s.land('red', '--resume', '--gate-ok', 'a.test.ts passed alone')
    expect(wrong.status).toBe(2)
    expect(wrong.stdout).toContain('does not name src/b.test.ts')
    expect(readFileSync(join(s.repo, 'a.txt'), 'utf8')).toBe('one\n')
    expect(s.land('red', '--resume', '--gate-ok', 'b.test.ts passed alone').status).toBe(0)
    expect(readFileSync(join(s.repo, 'a.txt'), 'utf8')).toBe('two\n')
}, 60_000)

test('a conflict is open in the landing folder only, and lands after it is resolved there', () => {
    const s = scratch()
    s.branch('ours', 'ours\n')
    s.branch('theirs', 'theirs\n')
    expect(s.land('ours').status).toBe(0)
    const r = s.land('theirs')
    expect(r.status).toBe(2)
    expect(r.stdout).toContain('stop:    conflict: a.txt')
    clean(s)
    writeFileSync(join(s.landing, 'a.txt'), 'both\n')
    const sh = spawnSync('sh', ['-c', 'git add a.txt && M=$(git commit-tree "$(git write-tree)" -p HEAD -p theirs -m "merge theirs") && git reset -q --hard "$M"'], { cwd: s.landing, encoding: 'utf8', env: s.env })
    expect(`${sh.status} ${sh.stderr}`).toBe('0 ')
    expect(s.land('theirs', '--resume').status).toBe(0)
    clean(s)
    expect(readFileSync(join(s.repo, 'a.txt'), 'utf8')).toBe('both\n')
}, 60_000)

test('a landing is refused while the main checkout has edits, and when the folder is not a worktree', () => {
    const s = scratch()
    s.branch('late', 'two\n')
    writeFileSync(join(s.repo, 'a.txt'), 'mine\n')
    expect(s.land('late').stdout).toContain('uncommitted changes')
    expect(readFileSync(join(s.repo, 'a.txt'), 'utf8')).toBe('mine\n')
    s.git('checkout', '-q', 'a.txt')
    mkdirSync(s.landing, { recursive: true })
    writeFileSync(join(s.repo, 'untracked.txt'), 'keep\n')
    const r = s.land('late')
    expect(r.status).toBe(1)
    expect(r.stdout).toContain('is not a worktree')
    expect(existsSync(join(s.repo, 'untracked.txt'))).toBe(true)
}, 60_000)

const gates = (s: ReturnType<typeof scratch>) => readdirSync(join(s.repo, '.claude/coord')).filter(f => f.startsWith('gate-')).length
const states = (s: ReturnType<typeof scratch>) =>
    Object.fromEntries((JSON.parse(readFileSync(join(s.repo, '.claude/coord/merge-queue.json'), 'utf8')).entries as { branch: string; state: string }[]).map(e => [e.branch, e.state]))

test('a group is tested once and lands as one commit a branch, without the one that conflicts', () => {
    const s = scratch()
    const before = s.git('rev-parse', 'main')
    s.branch('one', 'two\n')
    s.branch('clash', 'other\n')
    s.branch('two', 'b\n', 'b.txt')
    const r = s.land('one', 'clash', 'two', '--subject', 'the first', '--subject', 'the clash', '--subject', 'the second')
    expect(`${r.status} ${r.stdout}${r.stderr}`).toStartWith('0 ')
    expect(r.stdout).toContain('clash left in the queue')
    clean(s)
    expect(s.git('log', '--reverse', '--format=%s', `${before}..main`)).toBe('the first\nthe second')
    expect(s.git('show', '--name-only', '--format=', 'main')).toBe('b.txt')
    expect(gates(s)).toBe(1)
    expect(states(s)).toEqual({ one: 'landed', two: 'landed', clash: 'queued' })
    expect(s.git('branch', '--format=%(refname:short)').split('\n')).toEqual(['clash', 'main'])
}, 60_000)

test('a red group leaves main as it was, and is landed once cleared or split up again', () => {
    const s = scratch('exit 1')
    const before = s.git('rev-parse', 'main')
    s.branch('one', 'two\n')
    s.branch('two', 'b\n', 'b.txt')
    const r = s.land('one', 'two')
    expect(r.status).toBe(2)
    expect(r.stdout).toContain('mq requeue one --front, then land one, two one at a time')
    expect(s.git('rev-parse', 'main')).toBe(before)
    expect(s.land('two', '--resume').stdout).toContain('--resume names one')
    expect(s.land('one', '--resume', '--gate-ok', 'a.test.ts passed alone').status).toBe(0)
    clean(s)
    expect(s.git('log', '--reverse', '--format=%s', `${before}..main`)).toBe('write one\nwrite two')
    expect(states(s)).toEqual({ one: 'landed', two: 'landed' })
}, 60_000)

test('a group is stopped when one of its branches got new commits', () => {
    const s = scratch('exit 1')
    s.branch('one', 'two\n')
    s.branch('two', 'b\n', 'b.txt')
    s.land('one', 'two')
    s.git('switch', '-q', 'two')
    writeFileSync(join(s.repo, 'b.txt'), 'c\n')
    s.git('commit', '-qam', 'more')
    s.git('switch', '-q', 'main')
    const r = s.land('one', '--resume', '--gate-ok', 'cleared')
    expect(r.stdout).toContain('two has commits M lacks')
    clean(s)
}, 60_000)

test('a process the tests of a gate leave running is stopped and named, and the landing goes on', () => {
    const s = scratch(`"; ("${process.execPath}" -e "setTimeout(() => {}, 298765)" >/dev/null 2>&1 &); echo "exit 0`)
    s.branch('first', 'two\n')
    const r = s.land('first')
    expect(`${r.status} ${r.stdout}${r.stderr}`).toStartWith('0 ')
    expect(r.stdout).toMatch(/strays: +the tests left 1 processes running, stopped now: .*298765/)
    expect(spawnSync('ps', ['-xo', 'command='], { encoding: 'utf8' }).stdout.split('\n').filter(l => l.startsWith(process.execPath) && l.includes('298765'))).toEqual([])
}, 30_000)
