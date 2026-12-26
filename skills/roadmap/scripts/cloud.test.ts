import { expect, test } from 'bun:test'
import { briefOf, claimOf, followUps, openItems, remoteBranch, slugOf } from './cloud.ts'
import { cloudBlockers, type Project } from './project.ts'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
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
