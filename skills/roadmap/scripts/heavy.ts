#!/usr/bin/env bun
// heavy: one budget of cores and memory for the heavy steps of every ticket on this machine. A step that
// takes several cores or gigabytes (a sweep over many stories, an app build, a local language model) runs
// through here, so two of them never start into the same free room.
//
//   bun heavy.ts run --cores <n> --gib <n> [--what "<words>"] -- <command …>
//                         waits until the machine has that much free beside the steps already admitted,
//                         runs the command under nice, gives the room back when it ends, exits with its code
//   bun heavy.ts hold --pid <pid> --cores <n> --gib <n> [--what "<words>"]
//                         the same room for a process started another way (a model server): held until it ends
//   --alone on either    nothing else heavy runs beside it (a local language model): it waits for the others
//                         to end, and the others wait for it
//   bun heavy.ts status   what holds room now, and what is free
//
// A landing's gate (land.ts) holds room too, and never waits for it: a step that asks while one runs starts
// after it, since every finished ticket waits for the landing. A gate that starts later does not hold it back
// again, so a busy queue never starves a step. While a person uses the machine or it is on its battery, heavy steps
// run one at a time, and wait the same way for a test run that holds the project's test lock.
// The first step is admitted unless it asks for more memory than is free while macOS reports memory pressure. The room is read from the machine (cores
// idle over half a second, memory macOS can hand out, its own memory-pressure level), not from a chosen cap.
// Every run is appended to log.jsonl with what it asked for, how long it waited and ran, so the figures a
// step asks for can be set from what such steps took.
import { spawn, spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, rmdirSync, writeFileSync } from 'node:fs'
import { cpus, homedir } from 'node:os'
import { join } from 'node:path'
import { alive } from './lock.ts'
import { freeMemory, personHere } from './machine.ts'
import { findProject } from './project.ts'

export type Hold = { pid: number; cores: number; gib: number; what: string; at: number; alone?: boolean; landing?: boolean }
export type Reading = { freeCores: number; freeGib: number; pressure: number; person?: boolean; testsSince?: number | null }

const DIR = process.env.HEAVY_DIR || join(homedir(), '.cache/roadmap-heavy')
/** A step shows in the machine's readings only once it is running: until then its claim is taken off what is free. */
const SETTLE_MS = 60_000
const KEPT_FREE = 0.25

/** Whether a step asking for `want` may start beside `holds`, given what the machine has free now. `asked` is when it asked. */
export function room(want: { cores: number; gib: number; alone?: boolean }, holds: Hold[], r: Reading, now: number, asked = now): { ok: boolean; why: string } {
    if (holds.some(h => h.landing && h.at <= asked)) return { ok: false, why: "a landing's gate is running, a few minutes: every finished ticket waits for it" }
    if (r.person && r.testsSince && r.testsSince <= asked) return { ok: false, why: 'someone is using the machine and a test run is going' }
    if (r.person && holds.length) return { ok: false, why: 'someone is using the machine: one heavy step at a time' }
    if (!holds.length && r.pressure >= 2 && want.gib > r.freeGib) return { ok: false, why: `memory pressure is high and ${r.freeGib.toFixed(1)} GiB is free, ${want.gib} wanted` }
    if (!holds.length) return { ok: true, why: 'nothing else holds room' }
    const solo = holds.find(h => h.alone)
    if (solo) return { ok: false, why: `${solo.what} runs alone` }
    if (want.alone) return { ok: false, why: 'it runs alone, after the steps holding room now' }
    if (r.pressure >= 2) return { ok: false, why: `memory pressure is ${r.pressure >= 4 ? 'critical' : 'high'}: one heavy step at a time` }
    const young = holds.filter(h => now - h.at < SETTLE_MS)
    // a quarter of the cores stay free for the person at the machine: chosen, not measured
    const cores = r.freeCores - cpus().length * KEPT_FREE - young.reduce((s, h) => s + h.cores, 0)
    const gib = r.freeGib - young.reduce((s, h) => s + h.gib, 0)
    if (want.cores > cores) return { ok: false, why: `${Math.max(0, cores).toFixed(1)} cores free, ${want.cores} wanted` }
    if (want.gib > gib) return { ok: false, why: `${Math.max(0, gib).toFixed(1)} GiB free, ${want.gib} wanted` }
    return { ok: true, why: `${cores.toFixed(1)} cores and ${gib.toFixed(1)} GiB free` }
}

/** Every hold whose process still runs; the files of ended ones are removed. */
export function holds(dir = DIR): Hold[] {
    if (!existsSync(dir)) return []
    return readdirSync(dir)
        .filter(f => /^\d+\.json$/.test(f))
        .flatMap(f => {
            try {
                const h = JSON.parse(readFileSync(join(dir, f), 'utf8')) as Hold
                if (alive(h.pid)) return [h]
            } catch {}
            rmSync(join(dir, f), { force: true })
            return []
        })
}

/** Room for a landing's gate, taken at once and held by this process; the function returned gives it back. */
export function holdLanding(what: string, dir = DIR): () => void {
    const file = join(dir, `${process.pid}.json`)
    mkdirSync(dir, { recursive: true })
    // what a test run at full width takes: half the cores, about a gigabyte a worker
    const n = Math.floor(cpus().length / 2)
    writeFileSync(file, JSON.stringify({ pid: process.pid, cores: n, gib: n, what, at: Date.now(), landing: true } satisfies Hold))
    return () => rmSync(file, { force: true })
}

/** When the test run holding this project's lock took it (epoch ms); null when none does. */
function testsSince(): number | null {
    try {
        const owner = readFileSync(join(findProject()!.repo, '.claude/coord/test.lock/owner'), 'utf8')
        return alive(Number(owner.match(/\bpid=(\d+)/)?.[1])) ? Number(owner.match(/\bat=(\d+)/)?.[1]) || null : null
    } catch {
        return null
    }
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
async function reading(): Promise<Reading> {
    const t = () => cpus().reduce((s, c) => ({ idle: s.idle + c.times.idle, all: s.all + c.times.idle + c.times.user + c.times.sys + c.times.nice + c.times.irq }), { idle: 0, all: 0 })
    const a = t()
    await sleep(500)
    const b = t()
    const pressure = Number(spawnSync('sysctl', ['-n', 'kern.memorystatus_vm_pressure_level'], { encoding: 'utf8' }).stdout) || 1
    return { person: personHere(), testsSince: testsSince(), freeCores: b.all > a.all ? ((b.idle - a.idle) / (b.all - a.all)) * cpus().length : 0, freeGib: freeMemory() / 1024 ** 3, pressure }
}

/** One admission at a time, so two waiting steps never take the same room. */
async function gate<T>(fn: () => Promise<T>): Promise<T> {
    const lock = join(DIR, 'admit.lock')
    for (let i = 0; ; i++) {
        try {
            mkdirSync(lock)
            break
        } catch {
            if (i > 60) rmSync(lock, { recursive: true, force: true }) // its holder died mid-admission
            await sleep(500)
        }
    }
    try {
        return await fn()
    } finally {
        try {
            rmdirSync(lock)
        } catch {}
    }
}

if (import.meta.main) {
    const args = process.argv.slice(2)
    const cut = args.indexOf('--')
    const own = cut >= 0 ? args.slice(0, cut) : args
    const flag = (k: string) => (own.includes(`--${k}`) ? own[own.indexOf(`--${k}`) + 1] : undefined)
    const stop = (m: string): never => {
        console.error(`stop: ${m}`)
        process.exit(2)
    }
    mkdirSync(DIR, { recursive: true })
    const cmd = own[0]
    if (cmd === 'status') {
        const r = await reading()
        const hs = holds()
        console.log(`heavy: ${hs.length} holding; ${r.freeCores.toFixed(1)} of ${cpus().length} cores and ${r.freeGib.toFixed(1)} GiB free${r.pressure >= 2 ? ', memory pressure high' : ''}`)
        for (const h of hs) console.log(`  pid ${h.pid}: ${h.what} // ${h.cores} cores, ${h.gib} GiB // ${Math.round((Date.now() - h.at) / 60_000)}m`)
        process.exit(0)
    }
    const want = { cores: Number(flag('cores')), gib: Number(flag('gib')), ...(own.includes('--alone') ? { alone: true } : {}) }
    if (!(want.cores > 0) || !(want.gib > 0)) stop('--cores <n> and --gib <n> say what the step takes at its peak')
    const what = flag('what') ?? (cut >= 0 ? args.slice(cut + 1, cut + 3).join(' ') : 'a process')
    const asked = Date.now()
    let said = 0
    const admit = async (pid: number) => {
        for (;;) {
            const got = await gate(async () => {
                const v = room(want, holds(), await reading(), Date.now(), asked)
                if (v.ok) writeFileSync(join(DIR, `${pid}.json`), JSON.stringify({ pid, ...want, what, at: Date.now() } satisfies Hold))
                return v
            })
            if (got.ok) return
            if (Date.now() - said > 60_000) {
                console.error(`heavy: waiting for room (${got.why}); held by ${holds().map(h => h.what).join(', ') || 'nothing'}`)
                said = Date.now()
            }
            await sleep(5000)
        }
    }
    if (cmd === 'hold') {
        const pid = Number(flag('pid'))
        if (!(pid > 0) || !alive(pid)) stop('--pid <pid> names a running process')
        await admit(pid)
        console.log(`heavy: holding ${want.cores} cores and ${want.gib} GiB for pid ${pid} until it ends`)
        process.exit(0)
    }
    if (cmd !== 'run' || cut < 0 || !args[cut + 1]) stop('usage: heavy.ts run --cores <n> --gib <n> [--what "<words>"] -- <command …>')
    await admit(process.pid)
    const began = Date.now()
    const child = spawn('nice', ['-n', '19', ...args.slice(cut + 1)], { stdio: 'inherit' })
    // the room belongs to the command, not to this wrapper: a wrapper that is killed leaves the command running
    const mine = join(DIR, `${child.pid ?? process.pid}.json`)
    if (child.pid) {
        writeFileSync(mine, JSON.stringify({ pid: child.pid, ...want, what, at: began } satisfies Hold))
        rmSync(join(DIR, `${process.pid}.json`), { force: true })
    }
    for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(s, () => child.kill(s))
    child.on('exit', (code, signal) => {
        rmSync(mine, { force: true })
        try {
            appendFileSync(join(DIR, 'log.jsonl'), JSON.stringify({ at: began, what, ...want, waitedMs: began - asked, ranMs: Date.now() - began, code }) + '\n')
        } catch {}
        process.exit(code ?? (signal ? 1 : 0))
    })
}
