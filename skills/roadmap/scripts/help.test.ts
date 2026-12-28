import { expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { headerOf } from './help.ts'

test('the help is the comment a script starts with, and nothing under it', () => {
    expect(headerOf('#!/usr/bin/env bun\n// a: one\n//\n//   two\nimport x\n// not this')).toBe('a: one\n\n  two')
    expect(headerOf('// only\n// this')).toBe('only\nthis')
})

test('--help on a command that changes something prints the help and runs nothing', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'help-'))
    for (const [script, start, ...args] of [
        ['land.ts', 'land:', 'a-branch', '--resume'],
        ['mq.ts', 'mq:', 'pause'],
        ['tk.ts', 'tk ', 'drop', 'T1'],
    ]) {
        // outside any repo, where each of these commands would fail if it ran
        const r = spawnSync('bun', [join(import.meta.dir, script!), ...args, '--help'], { cwd, encoding: 'utf8' })
        expect(r.status).toBe(0)
        expect(r.stdout.startsWith(start!)).toBe(true)
        expect(r.stdout).not.toContain('import {')
    }
})
