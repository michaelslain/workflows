#!/usr/bin/env bun
// look: shoot stories on a branch's Storybook and on main's, and say which frames changed.
// The session that made the change reads the changed frames; nothing here judges a design.
//
//   bun look.ts --head <storybook url> [--base <storybook url>]
//               (--changed [--ref main] [--repo <dir>] | --stories <id,id,…> | --all)
//               [--out <dir>] [--size 1280x900] [--wide 1920x1080] [--concurrency <n>] [--timeout <s>]
//
// --head       the Storybook of the checkout that holds the change (a worktree's own port)
// --base       a Storybook of main; without one there is no "before" and every frame is `new`
// --changed    the stories of the files that differ from --ref (default main): a changed story file,
//              or the story beside a changed component or its stylesheet. A file with no story is
//              printed as `unseen`; a stylesheet that is no component's module is printed as `wide`,
//              because it can reach every story: pass --all, or the project's own list as --stories.
// --wide       a changed or new story is shot a second time at this size, a full window on a common
//              screen: a line that stops short or a column that drifts often shows only there
// --out        default <repo>/.claude/design/look
// It prints one line per story as it lands:
//   same <id>
//   changed <id>: <n> px in <w>x<h> at <x>,<y> // read <before crop> <after crop> <after, whole and wide>
//   new <id> // read <after frame> <the same, wide>
//   failed <id>: <why>
// and ends with the counts. Exit 1 when a story failed to shoot: a failed frame is not a pass.
// Frames are 1x. A changed region under 300 px a side also gets a 3x copy (…x3.png) for hairlines.
// One headless Chrome for the sweep, one tab per frame, never a window.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { cpus, freemem, loadavg, setPriority } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { deflateSync, inflateSync } from 'node:zlib'

export type Image = { w: number; h: number; px: Uint8Array } // RGBA

// ---- png: just enough to read Chrome's screenshots and write crops ------------------------------
export function decodePng(buf: Uint8Array): Image {
    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
    let at = 8
    let w = 0, h = 0, type = 6
    const parts: Uint8Array[] = []
    while (at < buf.length) {
        const len = view.getUint32(at)
        const kind = String.fromCharCode(...buf.subarray(at + 4, at + 8))
        const data = buf.subarray(at + 8, at + 8 + len)
        if (kind === 'IHDR') {
            w = view.getUint32(at + 8)
            h = view.getUint32(at + 12)
            type = data[9]
            if (data[8] !== 8 || (type !== 6 && type !== 2) || data[12] !== 0) throw new Error(`png: only 8-bit RGB or RGBA, not interlaced (depth ${data[8]}, type ${type})`)
        } else if (kind === 'IDAT') parts.push(data)
        else if (kind === 'IEND') break
        at += 12 + len
    }
    const raw = inflateSync(Buffer.concat(parts))
    const n = type === 6 ? 4 : 3
    const stride = w * n
    const px = new Uint8Array(w * h * 4)
    const line = new Uint8Array(stride)
    const prev = new Uint8Array(stride)
    for (let y = 0; y < h; y++) {
        const filter = raw[y * (stride + 1)]
        const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
        for (let i = 0; i < stride; i++) {
            const a = i >= n ? line[i - n] : 0
            const b = prev[i]
            const c = i >= n ? prev[i - n] : 0
            let v = src[i]
            if (filter === 1) v += a
            else if (filter === 2) v += b
            else if (filter === 3) v += (a + b) >> 1
            else if (filter === 4) {
                const p = a + b - c
                const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c)
                v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
            }
            line[i] = v & 255
        }
        for (let x = 0; x < w; x++) {
            const o = (y * w + x) * 4
            px[o] = line[x * n]
            px[o + 1] = line[x * n + 1]
            px[o + 2] = line[x * n + 2]
            px[o + 3] = n === 4 ? line[x * n + 3] : 255
        }
        prev.set(line)
    }
    return { w, h, px }
}

const CRC = (() => {
    const t = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
        let c = n
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
        t[n] = c >>> 0
    }
    return t
})()

function chunk(kind: string, data: Uint8Array): Uint8Array {
    const out = new Uint8Array(12 + data.length)
    const view = new DataView(out.buffer)
    view.setUint32(0, data.length)
    for (let i = 0; i < 4; i++) out[4 + i] = kind.charCodeAt(i)
    out.set(data, 8)
    let c = 0xffffffff
    for (let i = 4; i < 8 + data.length; i++) c = CRC[(c ^ out[i]) & 255] ^ (c >>> 8)
    view.setUint32(8 + data.length, (c ^ 0xffffffff) >>> 0)
    return out
}

export function encodePng(img: Image): Uint8Array {
    const head = new Uint8Array(13)
    const view = new DataView(head.buffer)
    view.setUint32(0, img.w)
    view.setUint32(4, img.h)
    head.set([8, 6, 0, 0, 0], 8)
    const raw = new Uint8Array(img.h * (img.w * 4 + 1))
    for (let y = 0; y < img.h; y++) raw.set(img.px.subarray(y * img.w * 4, (y + 1) * img.w * 4), y * (img.w * 4 + 1) + 1)
    return Buffer.concat([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array(0))])
}

// ---- compare ----------------------------------------------------------------------------------
export type Box = { x: number; y: number; w: number; h: number }

/** The pixels that differ and the box around them, or null when the frames are the same. Frames of
 *  different sizes differ over the whole of the larger one. */
/** Pixels that differ between two frames of one build: a caret, a spinner, a clock. */
export function unsteady(a: Image, b: Image): Uint8Array | null {
    if (a.w !== b.w || a.h !== b.h) return null
    const mask = new Uint8Array(a.w * a.h)
    let any = false
    for (let i = 0; i < mask.length; i++) {
        const o = i * 4
        if (a.px[o] !== b.px[o] || a.px[o + 1] !== b.px[o + 1] || a.px[o + 2] !== b.px[o + 2] || a.px[o + 3] !== b.px[o + 3]) any = !!(mask[i] = 1)
    }
    return any ? mask : null
}

/** Where two frames differ; pixels set in a `skip` mask are not compared. */
export function diff(a: Image, b: Image, skip: (Uint8Array | null)[] = []): { count: number; box: Box } | null {
    if (a.w !== b.w || a.h !== b.h) return { count: Math.max(a.w * a.h, b.w * b.h), box: { x: 0, y: 0, w: Math.max(a.w, b.w), h: Math.max(a.h, b.h) } }
    let count = 0
    let x0 = a.w, y0 = a.h, x1 = -1, y1 = -1
    for (let y = 0; y < a.h; y++)
        for (let x = 0; x < a.w; x++) {
            const o = (y * a.w + x) * 4
            if (skip.some(m => m?.[y * a.w + x])) continue
            if (a.px[o] === b.px[o] && a.px[o + 1] === b.px[o + 1] && a.px[o + 2] === b.px[o + 2] && a.px[o + 3] === b.px[o + 3]) continue
            count++
            if (x < x0) x0 = x
            if (x > x1) x1 = x
            if (y < y0) y0 = y
            if (y > y1) y1 = y
        }
    return count ? { count, box: { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 } } : null
}

/** `box` grown by `pad` and cut to the image, at `scale` (whole pixels repeated, never smoothed). */
export function crop(img: Image, box: Box, pad = 24, scale = 1): Image {
    const x0 = Math.max(0, box.x - pad), y0 = Math.max(0, box.y - pad)
    const x1 = Math.min(img.w, box.x + box.w + pad), y1 = Math.min(img.h, box.y + box.h + pad)
    const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0)
    const out = new Uint8Array(w * scale * h * scale * 4)
    for (let y = 0; y < h * scale; y++)
        for (let x = 0; x < w * scale; x++) {
            const from = ((y0 + Math.floor(y / scale)) * img.w + x0 + Math.floor(x / scale)) * 4
            out.set(img.px.subarray(from, from + 4), (y * w * scale + x) * 4)
        }
    return { w: w * scale, h: h * scale, px: out }
}

// ---- which stories ----------------------------------------------------------------------------
export type Story = { id: string; importPath: string }

/** Stories a set of changed files can show: the story file itself, or the story beside a component
 *  or its stylesheet. `unseen` are source files with no story; `wide` are stylesheets that belong to
 *  no one component. */
export function storiesOf(changed: string[], stories: Story[]): { ids: string[]; unseen: string[]; wide: string[] } {
    const ids = new Set<string>()
    const unseen: string[] = []
    const wide: string[] = []
    const stem = (f: string) => basename(f).replace(/\.\w+$/, '').replace(/\.(stories|module)$/, '')
    for (const f of changed) {
        if (!/\.(tsx|jsx|ts|js|vue|svelte|astro|css|scss)$/.test(f) || /\.(test|spec)\./.test(f)) continue
        const hit = stories.filter(s => {
            // a story's path is relative to its Storybook's folder, a changed file's to the repo
            const p = s.importPath.replace(/^\.\//, '')
            return f.endsWith(p) || (dirname(f).endsWith(dirname(p)) && stem(p) === stem(f))
        })
        if (hit.length) for (const s of hit) ids.add(s.id)
        else if (/\.s?css$/.test(f) && !/\.module\.s?css$/.test(f)) wide.push(f)
        else if (/\.(tsx|jsx|vue|svelte|astro)$/.test(f) || /\.module\.s?css$/.test(f)) unseen.push(f)
    }
    return { ids: [...ids].sort(), unseen, wide }
}

// ---- shoot ------------------------------------------------------------------------------------
function chromePath(): string {
    const found = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(p => p && existsSync(p))
    if (!found) throw new Error('look: no Chrome found; set CHROME to its binary')
    return found
}

type Browser = { port: number; stop: () => void; newTab: () => Promise<string>; gone?: boolean }
/** One headless Chrome for the whole sweep; every frame is a tab of it. */
async function openBrowser(chrome: string, dir: string): Promise<Browser> {
    const profile = join(dir, '.look-profile')
    rmSync(profile, { recursive: true, force: true })
    const p = spawn(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--force-device-scale-factor=1', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' })
    const stop = () => {
        p.kill('SIGKILL')
        rmSync(profile, { recursive: true, force: true })
    }
    for (let i = 0; i < 150; i++) {
        await new Promise(r => setTimeout(r, 100))
        try {
            const port = Number(readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0])
            if (port > 0) {
                // each frame gets a window of its own: a tab behind another reports itself hidden, and a page
                // that pauses while hidden draws nothing
                const ws = new WebSocket(((await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()) as { webSocketDebuggerUrl: string }).webSocketDebuggerUrl)
                await new Promise((ok, no) => ((ws.onopen = ok), (ws.onerror = no)))
                let n = 0
                const wait = new Map<number, (id: string) => void>()
                ws.onmessage = e => {
                    const m = JSON.parse(String(e.data))
                    if (m.id && wait.has(m.id)) {
                        wait.get(m.id)!(m.result?.targetId ?? '')
                        wait.delete(m.id)
                    }
                }
                const newTab = () =>
                    new Promise<string>(r => {
                        wait.set(++n, r)
                        ws.send(JSON.stringify({ id: n, method: 'Target.createTarget', params: { url: 'about:blank', newWindow: true } }))
                    })
                return { port, stop, newTab }
            }
        } catch {}
    }
    stop()
    throw new Error('look: Chrome did not start')
}

/** What `p` gives, or null when it has given nothing after `ms`. */
export function within<T>(p: Promise<T>, ms: number): Promise<T | null> {
    let timer: ReturnType<typeof setTimeout> | undefined
    return Promise.race([p, new Promise<null>(r => (timer = setTimeout(() => r(null), ms)))]).finally(() => clearTimeout(timer))
}

/** One frame of a page, in a tab of its own, taken once two pictures in a row are the same. Every wait on
 *  Chrome has a limit: one that stopped answering (the computer slept) would hold the sweep, and the
 *  machine room it runs in, for good. */
async function shoot(b: Browser, url: string, file: string, size: [number, number], timeoutMs: number): Promise<string | null> {
    if (b.gone) return 'chrome stopped answering; shoot this one again'
    let tab: string | null = null
    let ws: WebSocket | undefined
    try {
        tab = await within(b.newTab(), timeoutMs)
        if (tab === null) {
            b.gone = true
            return `chrome stopped answering: no tab after ${timeoutMs / 1000}s; shoot this one again`
        }
        if (!tab) return 'chrome opened no tab'
        const sock = (ws = new WebSocket(`ws://127.0.0.1:${b.port}/devtools/page/${tab}`))
        const open = new Promise<true>((ok, no) => ((sock.onopen = () => ok(true)), (sock.onerror = () => no(new Error('its tab refused a connection')))))
        if (!(await within(open, timeoutMs))) return `no connection to its tab after ${timeoutMs / 1000}s`
        let n = 0
        const wait = new Map<number, (v: { data?: string }) => void>()
        let loaded = () => {}
        const load = new Promise<void>(r => (loaded = r))
        sock.onmessage = e => {
            const m = JSON.parse(String(e.data))
            if (m.method === 'Page.loadEventFired') loaded()
            if (m.id && wait.has(m.id)) {
                wait.get(m.id)!(m.result ?? {})
                wait.delete(m.id)
            }
        }
        const send = (method: string, params: Record<string, unknown> = {}) =>
            new Promise<{ data?: string }>(r => {
                wait.set(++n, r)
                sock.send(JSON.stringify({ id: n, method, params }))
            })
        const frame = (async () => {
            await send('Page.enable')
            await send('Emulation.setDeviceMetricsOverride', { width: size[0], height: size[1], deviceScaleFactor: 1, mobile: false })
            await send('Page.navigate', { url })
            await load
            // Storybook marks the body once the story is drawn (or its error is); a spinner is not a frame
            for (let i = 0; i < 400; i++) {
                const shown = (await send('Runtime.evaluate', { expression: "/sb-show-(main|errordisplay|nopreview)/.test(document.body.className)", returnByValue: true })) as { result?: { value?: boolean } }
                if (shown.result?.value) break
                await new Promise(r => setTimeout(r, 250))
            }
            // settled: the same picture twice, half a second apart; a page that never rests gives its last one
            let last: string | undefined
            for (let i = 0; i < 12; i++) {
                await new Promise(r => setTimeout(r, 500))
                const now = (await send('Page.captureScreenshot', { format: 'png' })).data
                if (now && now === last && i >= 2) return now
                last = now
            }
            return last
        })()
        const data = await within(frame, timeoutMs)
        if (!data) return `no frame after ${timeoutMs / 1000}s`
        writeFileSync(file, Buffer.from(data, 'base64'))
        return null
    } catch (e) {
        return `chrome gave no frame: ${(e as Error).message}`
    } finally {
        ws?.close()
        if (tab) await fetch(`http://127.0.0.1:${b.port}/json/close/${tab}`, { signal: AbortSignal.timeout(5000) }).catch(() => {})
    }
}

async function main() {
    const argv = process.argv.slice(2)
    const arg = (n: string) => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : undefined)
    if (argv.includes('--help') || !arg('head')) {
        console.log('bun look.ts --head <storybook url> [--base <storybook url>] (--changed [--ref main] | --stories <ids> | --all) [--out <dir>] [--size 1280x900] [--wide 1920x1080] [--concurrency <n>] [--timeout <s>]')
        process.exit(arg('head') ? 0 : 2)
    }
    const head = arg('head')!.replace(/\/$/, '')
    const base = arg('base')?.replace(/\/$/, '')
    const repo = resolve(arg('repo') ?? '.')
    const out = resolve(arg('out') ?? join(repo, '.claude', 'design', 'look'))
    const size = (arg('size') ?? '1280x900').split('x').map(Number) as [number, number]
    const wideSize = (arg('wide') ?? '1920x1080').split('x').map(Number) as [number, number]
    const timeoutMs = Number(arg('timeout') ?? 45) * 1000

    const index = await fetch(`${head}/index.json`).then(r => r.json()).catch(() => null)
    if (!index?.entries) {
        console.error(`look: no Storybook answers at ${head} (index.json)`)
        process.exit(2)
    }
    const all: Story[] = Object.values(index.entries as Record<string, { id: string; importPath: string; type: string }>).filter(e => e.type === 'story')
    let ids: string[]
    if (arg('stories')) ids = arg('stories')!.split(',').map(s => s.trim()).filter(Boolean)
    else if (argv.includes('--all')) ids = all.map(s => s.id)
    else if (argv.includes('--changed')) {
        const ref = arg('ref') ?? 'main'
        const from = spawnSync('git', ['-C', repo, 'merge-base', ref, 'HEAD'], { encoding: 'utf8' }).stdout.trim() || ref
        const changed = spawnSync('git', ['-C', repo, 'diff', '--name-only', from], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean)
        const found = storiesOf(changed, all)
        for (const f of found.unseen) console.log(`unseen ${f}: no story shows it`)
        for (const f of found.wide) console.log(`wide ${f}: it can reach every story // shoot --all, or the project's own list as --stories`)
        ids = found.ids
    } else {
        console.error('look: say which stories: --changed, --stories <ids> or --all')
        process.exit(2)
    }
    const known = new Set(all.map(s => s.id))
    const baseIds = base ? new Set(Object.keys((await fetch(`${base}/index.json`).then(r => r.json()).catch(() => ({ entries: {} }))).entries ?? {})) : new Set<string>()
    if (base && !baseIds.size) console.log(`look: no Storybook answers at ${base}; every frame is new`)
    mkdirSync(out, { recursive: true })

    // the lowest priority, which every Chrome started here inherits: a sweep takes the cores nobody else
    // wants, and the person at the computer keeps theirs
    try {
        setPriority(0, 19)
    } catch {}
    // a tab per frame: about one core and 100 MB each while it loads
    const room = Math.min(Math.floor(cpus().length - loadavg()[0]), Math.floor(freemem() / 100e6))
    const pool = Math.max(1, Math.min(Number(arg('concurrency') ?? room), ids.length))
    const browser = await openBrowser(chromePath(), out)
    process.on('exit', browser.stop)
    for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(sig, () => process.exit(130))
    const counts = { same: 0, changed: 0, new: 0, failed: 0, unsteady: 0 }
    const results: Record<string, unknown>[] = []
    const url = (root: string, id: string) => `${root}/iframe.html?id=${encodeURIComponent(id)}&viewMode=story`

    const one = async (id: string) => {
        const after = join(out, `${id}.after.png`)
        const before = join(out, `${id}.before.png`)
        const wide = join(out, `${id}.wide.png`)
        for (const f of [after, before, wide]) rmSync(f, { force: true })
        if (!known.has(id)) return { id, state: 'failed', why: `no story "${id}" on ${head}` }
        const failed = await shoot(browser, url(head, id), after, size, timeoutMs)
        if (failed) return { id, state: 'failed', why: failed }
        // only a story that has to be read is shot wide, so an unchanged one costs nothing more
        const shootWide = () => shoot(browser, url(head, id), wide, wideSize, timeoutMs)
        if (!baseIds.has(id)) {
            const failedWide = await shootWide()
            return failedWide ? { id, state: 'failed', why: `wide: ${failedWide}` } : { id, state: 'new', read: [after, wide] }
        }
        const failedBase = await shoot(browser, url(base!, id), before, size, timeoutMs)
        if (failedBase) return { id, state: 'failed', why: `before: ${failedBase}` }
        const a = decodePng(readFileSync(before)), b = decodePng(readFileSync(after))
        if (!diff(a, b)) return { id, state: 'same' }
        // a second frame of each side: what moves between two frames of one build is not a change
        const again = [join(out, `${id}.before.2.png`), join(out, `${id}.after.2.png`)]
        const failedAgain = (await shoot(browser, url(base!, id), again[0], size, timeoutMs)) ?? (await shoot(browser, url(head, id), again[1], size, timeoutMs))
        if (failedAgain) return { id, state: 'failed', why: `second frame: ${failedAgain}` }
        const moving = [unsteady(a, decodePng(readFileSync(again[0]))), unsteady(b, decodePng(readFileSync(again[1])))]
        for (const f of again) rmSync(f, { force: true })
        const d = diff(a, b, moving)
        if (!d) return { id, state: 'unsteady' }
        const failedWide = await shootWide()
        if (failedWide) return { id, state: 'failed', why: `wide: ${failedWide}` }
        const small = d.box.w <= 300 && d.box.h <= 300
        const read: string[] = []
        for (const [name, img] of [['before', a], ['after', b]] as const) {
            const f = join(out, `${id}.crop.${name}.png`)
            writeFileSync(f, encodePng(crop(img, d.box)))
            read.push(f)
            if (small) writeFileSync(join(out, `${id}.crop.${name}.x3.png`), encodePng(crop(img, d.box, 24, 3)))
        }
        read.push(wide)
        return { id, state: 'changed', count: d.count, box: d.box, read, x3: small, moving: moving.some(Boolean) }
    }
    const queue = [...ids]
    await Promise.all(Array.from({ length: pool }, async () => {
        for (let id = queue.shift(); id; id = queue.shift()) {
            const r = await one(id).catch(e => ({ id, state: 'failed', why: (e as Error).message }))
            results.push(r)
            counts[r.state as keyof typeof counts]++
            if (r.state === 'same') console.log(`same ${id}`)
            else if (r.state === 'unsteady') console.log(`unsteady ${id}: it differs only where two frames of one build differ (a caret, an animation)`)
            else if (r.state === 'failed') console.log(`failed ${id}: ${(r as { why: string }).why}`)
            else if (r.state === 'new') console.log(`new ${id} // read ${(r as { read: string[] }).read.join(' ')}`)
            else {
                const c = r as { count: number; box: Box; read: string[]; x3: boolean }
                console.log(`changed ${id}: ${c.count} px in ${c.box.w}x${c.box.h} at ${c.box.x},${c.box.y} // read ${c.read.join(' ')}${c.x3 ? ' (and the .x3.png of each crop)' : ''}`)
            }
        }
    }))
    writeFileSync(join(out, 'look.json'), JSON.stringify({ head, base: base ?? null, size, wide: wideSize, results }, null, 2) + '\n')
    console.log(`look: ${counts.changed} changed, ${counts.new} new, ${counts.same} same, ${counts.unsteady} unsteady, ${counts.failed} failed${ids.length ? '' : ' (no story to shoot)'}; frames in ${out}`)
    process.exit(counts.failed ? 1 : 0)
}

if (import.meta.main) await main()
