import { expect, test } from 'bun:test'
import { briefOf, claimOf, designIn, thereOf, followUps, localFiles, named, notOnGitHub, notRunProblem, openItems, ownTranscript, remoteBranch, reviewProblem, slugOf, stagesLine, stagesOf, unnamed, unpublished, withinBrief } from './cloud.ts'
import { cloudBlockers, type Project } from './project.ts'
import { unread } from './uiChange.ts'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'

test('a claim names its thread, and only a thread id is taken', () => {
    expect(claimOf('cmsg_01Ab')).toBe('cloud [cmsg_01Ab]')
    expect(() => claimOf('local_123')).toThrow()
    expect(() => claimOf('cmsg_1] x')).toThrow()
})

test('the branch here comes from the number and the title', () => {
    expect(slugOf('D12', 'Louder, bigger greeting for everyone')).toBe('d12-louder-bigger-greeting')
    expect(slugOf('D1', '日本')).toBe('d1')
})

test('main, an option and a path trick are not a ticket branch', () => {
    expect(remoteBranch('claude/project-thread-x1')).toBe('claude/project-thread-x1')
    for (const bad of [undefined, '', 'main', 'master', '--upload-pack=x', 'a..b', 'a b', 'x:refs/heads/main']) expect(() => remoteBranch(bad)).toThrow()
})

test('a brief holds the open items and the notes, not the finished ones', () => {
    const items = '- [x] done thing\n- [ ] open thing\n- [-] dropped thing'
    expect(openItems(items)).toEqual(['- [ ] open thing'])
    const p = { name: 'Demo', prefix: 'D', repo: '/r', design: null } as Project
    const b = briefOf(p, { ticket: 'D1', title: 't', status: 'queued', items }, '# Notes\n\nrun make', '# Links', 'abc1234', 'cmsg_r')
    expect(b).toContain('open thing')
    expect(b).not.toContain('dropped thing')
    expect(b).toContain('run make')
    expect(b).toContain('Roadmap thread: cmsg_r')
})

test('what the notes and items name on this machine travels along', () => {
    expect(named('see `~/.claude/roadmap-projects/demo/goals.md` and roadmap-projects/demo/project.md, roadmap-projects/other/x.md', 'demo')).toEqual(['goals.md'])
    expect(localFiles('- [ ] a (from: `~/Documents/a b.pdf`), `core/src/x.ts`')).toEqual(['~/Documents/a b.pdf'])
})

test('a private file is named by where the brief holds it, not by a path the cloud lacks', () => {
    const at = 'under "# goals.md")'
    for (const path of ['~/.claude', `${homedir()}/.claude`]) expect(withinBrief(`read \`${path}/roadmap-projects/demo/goals.md\` first`, 'demo', ['goals.md'])).toBe(`read \`goals.md (whole in this brief, ${at}\` first`)
    expect(withinBrief('~/.claude/roadmap-projects/demo/panel.html', 'demo', ['goals.md'])).toBe('~/.claude/roadmap-projects/demo/panel.html')
})

test('follow-ups are read from the plans of the clone', () => {
    const d = mkdtempSync(join(tmpdir(), 'cloud-'))
    expect(followUps(d)).toEqual([])
    mkdirSync(join(d, '.claude/plans'), { recursive: true })
    writeFileSync(join(d, '.claude/plans/a.md'), '# a\n\n## Roadmap\n\n- one\n\n## State\n\n- not this\n')
    expect(followUps(d)).toEqual(['- one'])
})

test('a project without a remote or a checked environment stays local', () => {
    const repo = mkdtempSync(join(tmpdir(), 'cloud-'))
    spawnSync('git', ['-C', repo, 'init', '-q', '-b', 'main'])
    const p = { repo, cloudEnvironment: null } as Project
    expect(cloudBlockers(p)).toHaveLength(2)
    spawnSync('git', ['-C', repo, 'remote', 'add', 'origin', 'git@github.com:someone/thing.git'])
    expect(cloudBlockers({ ...p, cloudEnvironment: 'workflow' })).toEqual([])
})

test('the design files in a brief are paths a cloud thread can open, and read back', () => {
    const design = { ui: ['app/**/*.tsx', 'app/**/*.css'], read: ['/r/DESIGN.md', `${homedir()}/.claude/skills/design-system/SKILL.md`], check: 'node gate.mjs --root .' }
    const b = briefOf({ name: 'Demo', prefix: 'D', repo: '/r', design } as Project, { ticket: 'D1', title: 't', status: 'queued', items: '- [ ] a' }, 'n', 'c', 'abc1234', 'cmsg_r')
    expect(b).not.toContain(homedir())
    expect(designIn(b)).toEqual({ ui: design.ui, read: ['DESIGN.md', '/tmp/workflows/skills/design-system/SKILL.md'], check: design.check })
    expect(designIn('- No design files')).toBeNull()
    expect(thereOf('none', '/r')).toBe('none')
})

test('a design file counts as read only when its text came back from a tool', () => {
    const f = join(mkdtempSync(join(tmpdir(), 'cloud-')), 'DESIGN.md')
    writeFileSync(f, '# The look\n\nrules\n')
    expect(unread([f], JSON.stringify({ type: 'user', message: `read ${f} first` }))).toEqual([f])
    expect(unread([f], JSON.stringify({ type: 'user', message: '# The look\n\nrules' }))).toEqual([])
})

test('with no transcript, every design file has to be named', () => {
    const read = ['DESIGN.md', 'design/catalogue.md', '/tmp/workflows/skills/design-system/SKILL.md']
    expect(unnamed(read, '')).toEqual(read)
    expect(unnamed(read, 'DESIGN.md, design/catalogue.md')).toEqual([read[2]])
    expect(unnamed(read, read.join(', '))).toEqual([])
})

test('a report says who read the last fixes, and one left unread needs its reason', () => {
    for (const none of [undefined, '', '--verified']) expect(reviewProblem(none, undefined)).toContain('--review')
    for (const read of ['every fix read by a reviewer', 'one full review; a second reviewer checked the fixes and found nothing']) expect(reviewProblem(read, undefined)).toBeNull()
    const unreadFixes = ['last fixes not read: core/src/files.ts, where a move lands', 'the last 15 lines only I read', 'that fix has not been read', 'every fix read by a reviewer, except the last line', 'two files unread']
    for (const u of unreadFixes) {
        expect(reviewProblem(u, undefined)).toContain('--unread-ok')
        expect(reviewProblem(u, '--verified')).toContain('--unread-ok')
        expect(reviewProblem(u, 'a comment only')).toBeNull()
    }
})

test('a report names the test files that did not run in the container, or says none', () => {
    for (const vague of [undefined, '', '--findings', 'all pass', 'not run here: macOS and Windows', 'not run here: Mac-only tests', 'Not run: macOS, a real agent', 'not run here: 1 test in core/test/mods that skips itself', 'not run here: as in the first report', 'not run here: none of the Mac ones']) expect(notRunProblem(vague)).toContain('not run here: <test files>')
    for (const said of ['all pass; not run here: none', 'not run here: none.', 'ok. Not run here: core/test/shell.test.ts (15 sandbox tests), no real agent', 'not run here: tests/test_paths.py', 'not run here: pkg/files_test.go']) expect(notRunProblem(said)).toBeNull()
})

test('stage times travel in the report as the lines a run file holds', () => {
    const kept = 'stage: 1798590000 plan\nstage: 1798591000 build\n'
    expect(stagesLine('')).toEqual([])
    expect(stagesOf(['cloud D1: built', ...stagesLine(kept), 'Roadmap:none'].join('\n'))).toEqual(kept.trim().split('\n'))
    expect(stagesOf('cloud D1: built\nRoadmap:none')).toEqual([])
    expect(stagesOf('Stages:   1798590000 plan, $(rm x), 12 build')).toEqual(['stage: 1798590000 plan'])
})

test('a workflow file changed here and not published is named, on the machine that publishes', () => {
    const [claude, shared] = ['claude-', 'shared-'].map(n => mkdtempSync(join(tmpdir(), n))) as [string, string]
    for (const root of [claude, shared]) for (const d of ['skills/ticket', 'skills/roadmap', 'skills/design-system', 'agents']) mkdirSync(join(root, d), { recursive: true })
    spawnSync('git', ['-C', shared, 'init', '-q', '-b', 'main'])
    writeFileSync(join(claude, 'skills/roadmap/a.ts'), 'new')
    writeFileSync(join(shared, 'skills/roadmap/a.ts'), 'old')
    writeFileSync(join(claude, 'agents/b.md'), 'only here')
    expect(unpublished(claude, shared)).toEqual([])
    mkdirSync(join(claude, 'skills/update-workflows'))
    expect(unpublished(claude, shared)).toEqual(['skills/roadmap/a.ts', 'agents/b.md'])
    writeFileSync(join(shared, 'skills/roadmap/a.ts'), 'new')
    writeFileSync(join(shared, 'agents/b.md'), 'only here')
    expect(unpublished(claude, shared)).toEqual([])
    writeFileSync(join(claude, 'skills/roadmap/a.ts.new'), 'a draft beside the live script')
    expect(unpublished(claude, shared)).toEqual([])
    expect(unpublished(claude, join(shared, 'none'))).toEqual([])
})

test('only its own transcript counts for a session, not one a test run left', () => {
    const projects = mkdtempSync(join(tmpdir(), 'projects-'))
    const keep = (folder: string, id: string, text: string) => (mkdirSync(join(projects, folder), { recursive: true }), writeFileSync(join(projects, folder, `${id}.jsonl`), text))
    const own = (id: string | undefined, cwd = '/home/user/my.app') => ownTranscript(projects, id, cwd)
    keep('-home-user-my-app', 'other', 'theirs')
    expect(own('mine')).toBe('')
    expect(own(undefined)).toBe('')
    expect(ownTranscript(join(projects, 'none'), 'mine', '/home/user/my.app')).toBe('')
    // a program the session started, in a folder of its own, under the session's id
    keep('-tmp-try-vault', 'mine', 'a daemon')
    keep('-home-user-my-app-vault', 'mine', 'a daemon')
    expect(own('mine')).toBe('')
    keep('-home-user', 'mine', 'mine')
    expect(own('mine')).toBe('mine')
    expect(own('mine', '/home/user')).toBe('mine')
})

test('a look is asked for only once the branch, as it stands, is on GitHub', () => {
    const root = mkdtempSync(join(tmpdir(), 'pushed-'))
    const [origin, repo] = [join(root, 'origin.git'), join(root, 'repo')]
    const git = (...a: string[]) => spawnSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a])
    spawnSync('git', ['init', '-q', '--bare', origin])
    spawnSync('git', ['init', '-q', '-b', 'main', repo])
    git('remote', 'add', 'origin', origin)
    writeFileSync(join(repo, 'a'), 'one')
    git('add', '-A')
    git('commit', '-qm', ':sunrise:')
    expect(notOnGitHub(repo)).toContain('not on a branch of its own')
    git('switch', '-qc', 'look')
    expect(notOnGitHub(repo)).toContain('no branch look')
    git('push', '-q', 'origin', 'look')
    expect(notOnGitHub(repo)).toBeNull()
    writeFileSync(join(repo, 'a'), 'two')
    expect(notOnGitHub(repo)).toContain('uncommitted')
    git('commit', '-qam', 'two')
    expect(notOnGitHub(repo)).toContain('an older look')
})
