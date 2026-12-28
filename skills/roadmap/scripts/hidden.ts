#!/usr/bin/env bun
// hidden: starts a test copy of a desktop app and watches that the user never sees it. The moment a window of it
// is on a screen, it takes a Dock icon or it comes to the front, it is killed, and that build does not start again
// here until it is rebuilt: a loop over it shows one blink at most, never a row of windows. A hook refuses a
// project's `testApp` commands (project.json) that do not run through here.
//
//   bun hidden.ts run -- <binary> [args …]                  exits with the app's code, or 3 when it was seen
//   bun hidden.ts run --user-said "<their words>" -- …      a check they agreed to see: starts it, watches nothing
//
// SIGTERM or SIGINT to this process ends the app, so a script saves this pid as it would the app's own.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const DIR = process.env.HIDDEN_DIR || join(homedir(), '.cache/roadmap-hidden')
export type Box = { x: number; y: number; w: number; h: number }

/** Whether any part of a window lies on a screen. */
export const onScreen = (win: Box, screens: Box[]) =>
    win.w > 0 && win.h > 0 && screens.some(s => win.x < s.x + s.w && win.x + win.w > s.x && win.y < s.y + s.h && win.y + win.h > s.y)

/** This build of the binary: a rebuilt one is another. */
export function buildOf(argv: string[]): string | null {
    const file = argv.find(a => a.includes('/') && !a.includes('=') && existsSync(a) && statSync(a).isFile())
    if (!file) return null
    const s = statSync(file)
    return `${realpathSync(file)}-${s.size}-${Math.round(s.mtimeMs)}`.replace(/[^\w.-]+/g, '_').slice(-180)
}

// Reads the app's pid from a file once it is there, then looks every 40 ms and prints what shows. It also ends the
// app when this process is gone (a `kill -9` skips the handler below).
const WATCH = `
ObjC.import('AppKit'); ObjC.import('CoreGraphics'); ObjC.import('unistd'); ObjC.import('signal')
function run([file]) {
    const say = s => $.NSFileHandle.fileHandleWithStandardOutput.writeData($(s + '\\n').dataUsingEncoding(4))
    const wait = s => $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(s))
    const screens = () => { const a = $.NSScreen.screens, out = []; let top = 0
        for (let i = 0; i < a.count; i++) { const f = a.objectAtIndex(i).frame; if (!i) top = f.size.height
            out.push({ x: f.origin.x, y: top - f.origin.y - f.size.height, w: f.size.width, h: f.size.height }) }
        return out }
    say('ready')
    let pid = 0
    while (!pid) { const t = $.NSString.stringWithContentsOfFileEncodingError(file, 4, null); pid = t.isNil() ? 0 : Number(t.js); if (!pid) { if ($.getppid() === 1) return; wait(.01) } }
    for (;;) {
        if ($.getppid() === 1) { $.kill(-pid, 9); return }
        const wins = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(1, 0))) || []
        const mine = wins.filter(w => $.getpgid(w.kCGWindowOwnerPID) === pid && w.kCGWindowAlpha > 0).map(w => ({ x: w.kCGWindowBounds.X, y: w.kCGWindowBounds.Y, w: w.kCGWindowBounds.Width, h: w.kCGWindowBounds.Height }))
        const app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(pid)
        say(JSON.stringify({ wins: mine, screens: mine.length ? screens() : [], dock: !app.isNil() && app.activationPolicy === 0, front: !app.isNil() && !!app.active }))
        wait(.04)
    }
}`

async function run(argv: string[], said?: string): Promise<number> {
    const build = buildOf(argv)
    const mark = build && join(DIR, build)
    const watched = process.platform === 'darwin' && !said
    if (watched && mark && existsSync(mark)) {
        console.error(`hidden: not started. This build was seen on the user's screen ${readFileSync(mark, 'utf8').trim()}. Make its window hidden, rebuild, and start it once.`)
        return 3
    }
    mkdirSync(DIR, { recursive: true })
    const pidFile = join(DIR, `pid-${process.pid}`)
    writeFileSync(pidFile, '')
    const eye = watched ? spawn('osascript', ['-l', 'JavaScript', '-e', WATCH, pidFile], { stdio: ['ignore', 'pipe', 'inherit'] }) : null
    let seen = ''
    let app: ReturnType<typeof spawn> | null = null
    const end = (sig: NodeJS.Signals) => {
        try {
            if (app?.pid) process.kill(-app.pid, sig)
        } catch {}
    }
    const start = () => {
        app = spawn(argv[0], argv.slice(1), { stdio: 'inherit', detached: true })
        writeFileSync(pidFile, String(app.pid ?? ''))
        return new Promise<number>(done => {
            app!.on('error', e => (console.error(`hidden: ${e.message}`), done(127)))
            app!.on('exit', (code, sig) => done(code ?? (sig === 'SIGTERM' || sig === 'SIGINT' ? 0 : 1)))
        })
    }
    for (const s of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) process.on(s, () => end(s))
    let ended: Promise<number>
    if (!eye) ended = start()
    else {
        let rest = ''
        let ready!: () => void
        const isReady = new Promise<void>((ok, no) => {
            ready = ok
            eye.on('exit', () => no(new Error('the watcher ended')))
        })
        eye.stdout!.on('data', d => {
            const parts = (rest + d).split('\n')
            rest = parts.pop()!
            for (const l of parts) {
                if (l === 'ready') ready()
                if (!l.startsWith('{') || seen) continue
                const x = JSON.parse(l) as { wins: Box[]; screens: Box[]; dock: boolean; front: boolean }
                const win = x.wins.find(w => onScreen(w, x.screens))
                if (!win && !x.dock && !x.front) continue
                seen = win ? `a ${win.w}x${win.h} window at ${win.x},${win.y}` : x.dock ? 'an icon in the Dock' : 'in front'
                end('SIGKILL')
            }
        })
        try {
            await isReady
        } catch {
            console.error('hidden: not started, the watcher did not come up')
            return 3
        }
        // the watcher gone means nobody looks: the app goes with it
        eye.on('exit', () => !seen && end('SIGTERM'))
        ended = start()
    }
    const code = await ended
    eye?.removeAllListeners('exit')
    eye?.kill()
    await Bun.file(pidFile).delete().catch(() => {})
    if (!seen) return code
    if (mark) writeFileSync(mark, `at ${new Date().toLocaleTimeString()}: ${seen}\n`)
    console.error(`hidden: killed, it could be seen: ${seen}. This build does not start here again until it is rebuilt with its window hidden.`)
    return 3
}

if (import.meta.main) {
    const at = process.argv.indexOf('--')
    const flags = process.argv.slice(2, at)
    const said = flags.includes('--user-said') ? flags[flags.indexOf('--user-said') + 1] : undefined
    if (flags[0] !== 'run' || at < 0 || !process.argv[at + 1] || (flags.includes('--user-said') && !said)) {
        console.error('hidden.ts run [--user-said "<their words>"] -- <binary> [args …]')
        process.exit(1)
    }
    process.exit(await run(process.argv.slice(at + 1), said))
}
