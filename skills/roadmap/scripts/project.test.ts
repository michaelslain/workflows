// A project made from the blank template, in a scratch folder: what stands in for another machine.
import { expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const SCRIPT = join(import.meta.dir, 'project.ts')
const TEMPLATE = join(import.meta.dir, '..', 'template')

function scratch() {
    const root = mkdtempSync(join(tmpdir(), 'project-test-'))
    const repo = join(root, 'repo')
    const projects = join(root, 'projects')
    const engine = join(root, 'engine')
    mkdirSync(join(projects, 'blank'), { recursive: true })
    mkdirSync(join(engine, 'workflow'), { recursive: true })
    mkdirSync(join(engine, 'skills/demo'), { recursive: true })
    mkdirSync(repo)
    spawnSync('git', ['-C', repo, 'init', '-q', '-b', 'main'])
    writeFileSync(join(engine, 'workflow/engine.json'), JSON.stringify({ paths: ['skills'], skip: [] }))
    // the least a project may hold: the four required keys and nothing else
    writeFileSync(
        join(projects, 'blank/project.json'),
        JSON.stringify({ name: 'Blank', repo, vault: root, base: 'projects/Blank/Roadmap.base.jsonl' }),
    )
    const run = (...args: string[]) =>
        spawnSync('bun', [SCRIPT, ...args], {
            encoding: 'utf8',
            cwd: repo,
            env: { ...process.env, TK_PROJECTS: projects, TK_ENGINE: engine, TK_PROJECT: 'blank', TK_REPO: '', TK_VAULT: '' },
        })
    return { root, repo, projects, engine, run }
}

test('sync fills a bare overlay from the template, then has nothing to add', () => {
    const s = scratch()
    const first = s.run('sync')
    expect(first.status).toBe(0)
    expect(first.stdout).toContain('project.md (new, from the template)')
    const config = JSON.parse(readFileSync(join(s.projects, 'blank/project.json'), 'utf8'))
    expect(config.push).toBe(true)
    expect(config.own).toEqual([])
    const notes = readFileSync(join(s.projects, 'blank/project.md'), 'utf8')
    for (const h of readFileSync(join(TEMPLATE, 'project.md'), 'utf8').matchAll(/^## .+$/gm)) expect(notes).toContain(h[0])
    expect(notes).toContain('## Only here')
    const again = s.run('sync').stdout
    expect(again).toContain('blank matches the template')
    expect(again).toContain('machine rules: none')
    writeFileSync(join(s.engine, 'machine.md'), '# This machine\n')
    expect(s.run('sync').stdout).toContain(`machine rules: read ${join(s.engine, 'machine.md')}`)
})

test('sync adds a section the template gained and keeps what the notes hold', () => {
    const s = scratch()
    writeFileSync(join(s.projects, 'blank/project.md'), '# Blank\n\n## Gates\n\nrun make test\n')
    const r = s.run('sync')
    expect(r.stdout).toContain('project.md "## Only here"')
    const notes = readFileSync(join(s.projects, 'blank/project.md'), 'utf8')
    expect(notes).toContain('run make test')
    expect(notes).toMatch(/## Only here\n\nnone\n/)
})

test('leaks fails on an engine line that names the project, and passes without one', () => {
    const s = scratch()
    const config = join(s.projects, 'blank/project.json')
    writeFileSync(config, JSON.stringify({ ...JSON.parse(readFileSync(config, 'utf8')), own: ['BLANK_SKIP'] }))
    writeFileSync(join(s.engine, 'skills/demo/SKILL.md'), 'run the gate\n')
    expect(s.run('leaks').status).toBe(0)
    writeFileSync(join(s.engine, 'skills/demo/SKILL.md'), `run the gate\nnever set BLANK_SKIP\ncd ${s.repo}\n`)
    const r = s.run('leaks')
    expect(r.status).toBe(1)
    expect(r.stdout).toContain('skills/demo/SKILL.md:2: "BLANK_SKIP" belongs to blank')
    expect(r.stdout).toContain('skills/demo/SKILL.md:3:')
})

test('the template itself names no real project', () => {
    cpSync(TEMPLATE, join(scratch().root, 'copy'), { recursive: true })
    for (const f of ['project.md', 'coordinated.md', 'project.json'])
        expect(readFileSync(join(TEMPLATE, f), 'utf8')).not.toMatch(/Documents\/dev|library of/)
})

test('a project numbers its tickets with its own prefix, and ids of any prefix are read', async () => {
    const { isTicketId, ticketIdsIn, ticketNum } = await import('./project.ts')
    expect(isTicketId('T12')).toBe(true)
    expect(isTicketId('WEB3')).toBe(true)
    expect(isTicketId('t12')).toBe(false)
    expect(isTicketId('TOOLONG1')).toBe(false)
    expect(ticketNum('WEB31')).toBe(31)
    expect(ticketIdsIn('W3 and W4 land, not T9 or W3', 'W')).toEqual(['W3', 'W4'])
    const s = scratch()
    const file = join(s.projects, 'blank/project.json')
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), prefix: 'web' }))
    expect(s.run('check').stderr + s.run('check').stdout).toContain('"prefix" is one to three capital letters')
})

test('next names the set up, the update, or nothing, and changes no file', () => {
    const s = scratch()
    writeFileSync(join(s.repo, 'draft.txt'), 'x')
    const bare = join(s.root, 'bare')
    mkdirSync(bare)
    spawnSync('git', ['-C', bare, 'init', '-q', '-b', 'main'])
    writeFileSync(join(bare, 'draft.txt'), 'x')
    const fresh = s.run('next', bare).stdout
    expect(fresh).toContain('is not set up')
    expect(fresh).toContain('1 uncommitted file(s)')
    expect(fresh).toContain('do: /roadmap-init in')
    const old = s.run('next').stdout
    expect(old).toContain('is set up as "blank"')
    expect(old).toContain('behind: its files lack')
    expect(old).toContain('project.ts sync')
    expect(existsSync(join(s.projects, 'blank/project.md'))).toBe(false)
    s.run('sync')
    expect(s.run('next').stdout).not.toContain('behind:')
    expect(s.run('next', s.root).stdout).toContain('is not in a git repo')
})

test('next counts how far this machine is behind the shared workflow', () => {
    const s = scratch()
    const src = join(s.root, 'shared')
    const git = (dir: string, ...a: string[]) =>
        spawnSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8' }).stdout.trim()
    mkdirSync(src)
    git(src, 'init', '-q', '-b', 'main')
    git(src, 'commit', '-q', '--allow-empty', '-m', 'one')
    const clone = join(s.root, 'clone')
    git(s.root, 'clone', '-q', src, clone)
    writeFileSync(join(s.engine, 'workflow/source'), clone)
    writeFileSync(join(s.engine, 'workflow/installed-from'), git(clone, 'rev-parse', '--short', 'HEAD'))
    expect(s.run('next').stdout).toContain('workflow: the newest')
    git(src, 'commit', '-q', '--allow-empty', '-m', 'two')
    const out = s.run('next').stdout
    expect(out).toContain('workflow: 1 change(s) behind')
    expect(out).toContain('bash install.sh')
})
