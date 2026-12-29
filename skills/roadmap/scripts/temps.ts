#!/usr/bin/env bun
// temps: empty folders old test runs left in the machine's temp folder. A quarter of a million of them made macOS read
// the whole folder on calls that are otherwise instant, and a test run stood still while it held the lock.
//
//   temps.ts [--seconds <n>]    removes them for this project, for at most n seconds (15)
//
// Only by rmdir, so a folder with anything in it stays. Only names that start with one of the `testTemp` prefixes of
// project.json, not touched for a week, and that no running process names. The watcher runs it once an hour, detached.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, opendirSync, readFileSync, rmdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { processes } from './strays.ts'

const WEEK = 7 * 86_400_000
const HOUR = 3_600_000

/** Removes for at most `ms`; the next call goes on where the folder is then. */
export function tidy(dir: string, prefixes: string[], { ms = 5000, now = Date.now(), used = new Set<string>() } = {}): number {
    if (!prefixes.length) return 0
    const until = Date.now() + ms
    const all = opendirSync(dir, { bufferSize: 1024 })
    let gone = 0
    try {
        for (let e = all.readSync(); e && Date.now() < until; e = all.readSync()) {
            if (!e.isDirectory() || !prefixes.some(p => e!.name.startsWith(p))) continue
            const path = join(dir, e.name)
            try {
                if (now - lstatSync(path).mtimeMs < WEEK || used.has(e.name)) continue
                rmdirSync(path)
                gone++
            } catch {} // not empty, or gone already
        }
    } finally {
        all.closeSync()
    }
    return gone
}

/** Starts a pass when the last one is an hour old. */
export function tidyHourly(repo: string, prefixes: unknown, now = Date.now()): boolean {
    const file = join(repo, '.claude/coord/temps.json')
    const last = existsSync(file) ? Number(JSON.parse(readFileSync(file, 'utf8')).at) : 0
    if (!Array.isArray(prefixes) || !prefixes.length || now - last < HOUR) return false
    mkdirSync(join(repo, '.claude/coord'), { recursive: true })
    writeFileSync(file, JSON.stringify({ at: now }) + '\n')
    spawn('nice', ['-n', '19', 'bun', import.meta.path], { cwd: repo, detached: true, stdio: 'ignore' }).unref()
    return true
}

if (import.meta.main) {
    const { PROJECT, REPO } = await import('./state.ts')
    const dir = process.platform === 'darwin' ? spawnSync('getconf', ['DARWIN_USER_TEMP_DIR'], { encoding: 'utf8' }).stdout.trim() || tmpdir() : tmpdir()
    const at = process.argv.indexOf('--seconds')
    const gone = tidy(dir, PROJECT.testTemp ?? [], { ms: 1000 * (at > 0 ? Number(process.argv[at + 1]) : 15), used: new Set(processes().flatMap(p => `${p.cmd} ${p.env}`.split(/[\s/:="']+/))) })
    if (gone) writeFileSync(join(REPO, '.claude/coord/temps.json'), JSON.stringify({ at: Date.now(), gone }) + '\n')
    console.log(`${gone} empty test folders removed from ${dir}`)
}
