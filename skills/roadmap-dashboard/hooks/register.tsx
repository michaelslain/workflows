// The Roadmap dashboard in a panel beside the session that runs the Roadmap in the Claude app. It draws
// `dash.ts --once`, the terminal dashboard's own frame, so the two never disagree, and sends the same
// facts to the project's live pages (the dashboard, and the agent tree). The app pauses an idle session, the
// Roadmap's too, so any other session of the project sends the pages itself while that one does not. It
// stays silent in a terminal, where the user runs dash.ts in a split of their own.
import { atom, read, update } from 'claude-code'
import type { EngineInterface as Engine, Register, Timer } from 'claude-code'

import type { Frame } from '../types'

const PANE = 'roadmap'
const TITLE = 'Roadmap'
const DASH = '$HOME/.claude/skills/roadmap/scripts/dash.ts'
const SNAPSHOT = '$HOME/.claude/skills/coordinated-roadmap/scripts/snapshot.ts'
const DOC = 'dashboard/now'
const USAGE = '$HOME/.claude/skills/coordinated-roadmap/scripts/usage.ts'
// a reading is logged when the weekly figure moves, and at least this often so idle hours count too
const USAGE_EVERY_MS = 15 * 60000
const REFRESH_MS = 20000
// the page calls its data old after 12 minutes, so an unchanged Roadmap is still sent this often
const HEARTBEAT_MS = 5 * 60000
const empty: Frame = { text: 'loading the roadmap…', failed: false }
const frame = atom({ plugin: 'roadmap-dashboard', key: 'frame' } as const, empty, { shape: 'frame-1' })

// the engine has it at run time and its types leave it out
declare function setTimeout(fn: () => void, ms: number): unknown

let isOn = false
let busySince = 0
// a call that hangs under load must not stop every later refresh
const CALL_MS = 60000
const within = <T,>(p: Promise<T>, what: string): Promise<T> =>
    Promise.race([p, new Promise<T>((_, no) => setTimeout(() => no(new Error(`${what} took over ${CALL_MS / 1000}s`)), CALL_MS))])

// `mq claim` records which session is the roadmap session, in the repo's main checkout. This prints that
// checkout when it is this one, and nothing otherwise. It is found from the session's own root: a shell that
// moved to a worktree or a scratch folder would look for the record where there is none.
const HELD = `g=$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null) && d=$(dirname "$g") &&
grep -q "\\"$CLAUDE_CODE_SESSION_ID\\"" "$d/.claude/coord/roadmap-session.json" 2>/dev/null && printf %s "$d"; exit 0`
const heldRepo = async ($: Engine) => {
    const init = { cwd: await $.session.root(), env: await $.process.hookEnv() }
    return (await within($.process.run(['/bin/sh', '-c', HELD], init), 'the role check')).stdout.trim()
}

// the main checkout whose Roadmap this session runs, '' when it runs none
let repo = ''
// /roadmap-dash was typed: the panel is drawn whether or not this session runs the Roadmap
let isAsked = false

const refresh = async ($: Engine) => {
    // a run stuck past every timeout is given up on, not waited for
    if (busySince && Date.now() - busySince < 3 * CALL_MS) return
    busySince = Date.now()
    try {
        // the role can pass to another session, and only the one that holds it writes the pages
        try {
            repo = await heldRepo($)
        } catch {}
        if (!repo && !isAsked) return stop()
        try {
            await draw($)
        } catch {}
        if (repo) await sendAll($)
    } finally {
        busySince = 0
    }
}

const draw = async ($: Engine) => {
    try {
        // stdout is not a terminal here, so dash.ts prints one uncoloured frame
        const r = await within($.process.run(['/bin/zsh', '-lc', `bun "${DASH}" --once`], { cwd: repo || (await $.session.root()) }), 'dash.ts')
        const ok = r.exitCode === 0
        await update($, frame, () => ({ text: ok ? r.stdout : r.stderr || 'dash.ts failed', failed: !ok }))
    } catch (err) {
        await update($, frame, () => ({ text: String(err), failed: true }))
    }
}

let lastFault: string | null = null
// the page is a second copy: the panel goes on without it, and audit.ts says why the page is old
const sendAll = async ($: Engine) => {
    try {
        await logUsage($)
    } catch {}
    let fault = ''
    try {
        await publish($)
    } catch (err) {
        fault = String(err).slice(0, 300)
    }
    if (fault === lastFault) return
    try {
        await $.process.run(['/bin/sh', '-c', 'printf "%s\\n" "$1" > .claude/coord/dashboard-fault', 'sh', fault], { cwd: repo })
        lastFault = fault
    } catch {}
}

let usageLogged = ''
let usageAt = 0

// the weekly limit as the session's last response reported it, logged for capacity.ts to pace tickets by
const logUsage = async ($: Engine) => {
    const week = (await within($.session.usage(), 'usage')).rateLimits.find(l => l.kind === 'seven_day')
    if (!week?.resetsAt) return
    const key = `${week.percentUsed} ${week.resetsAt}`
    if (key === usageLogged && Date.now() - usageAt < USAGE_EVERY_MS) return
    const r = await within($.process.run(['/bin/zsh', '-lc', `bun "${USAGE}" log ${week.percentUsed} ${week.resetsAt}`], { cwd: repo }), 'usage.ts')
    if (r.exitCode !== 0) return
    usageLogged = key
    usageAt = Date.now()
}

type Page = { page: string | null; data: unknown; doc?: string }
const sent = new Map<string, { text: string; at: number }>()

// writes one page's data when it changed or its heartbeat is due
const send = async ($: Engine, { page, data, doc = DOC }: { page: string; data: unknown; doc?: string }) => {
    const text = JSON.stringify(data)
    const id = `${page} ${doc}`
    const last = sent.get(id)
    if (last?.text === text && Date.now() - last.at < HEARTBEAT_MS) return
    const at = Date.now()
    const now = await within($.mcp.call('claude-artifacts', 'db_get', { slug: page, path: doc }), 'db_get')
    const version = JSON.stringify(now.content).match(/\\?"version\\?":\s*(\d+)/)?.[1]
    const op = { op: 'set', path: doc, data: { at, data }, ...(version ? { ifVersion: Number(version) } : {}) }
    const wrote = await within($.mcp.call('claude-artifacts', 'db_write', { slug: page, ops: [op] }), 'db_write')
    if (wrote.isError) throw new Error(`db_write refused: ${JSON.stringify(wrote.content)}`)
    sent.set(id, { text, at })
}

// keeps the project's live pages current: each one's database holds the latest snapshot
const publish = async ($: Engine, cwd = repo, isSender = true) => {
    const r = await within($.process.run(['/bin/zsh', '-lc', `bun "${SNAPSHOT}"`], { cwd }), 'snapshot.ts')
    if (r.exitCode !== 0) throw new Error(`snapshot.ts failed: ${r.stderr}`)
    const { page, data, more = [] } = JSON.parse(r.stdout) as Page & { more?: Page[] }
    // this file's age says whether the roadmap session still sends, to audit.ts and to every other session
    if (page) {
        await send($, { page, data })
        if (isSender) await $.process.run(['/usr/bin/touch', '.claude/coord/dashboard-sent'], { cwd })
    }
    for (const m of more) if (m.page) await send($, { page: m.page, data: m.data, doc: m.doc })
}

// a command that changes what the pages show
const MARKS = /\b(tk|mq|asks|finish|cloud)\.ts\b/
// prints the main checkout when it has pages and the roadmap session has stopped sending them; it touches
// `dashboard-sent` on every tick. $1 is `now`, or empty for a turn of work, which sends only when no session did lately
const UNSENT = `g=$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null) && c="$(dirname "$g")/.claude/coord" &&
[ -n "$(find "$c/dashboard-sent" -mmin +1 2>/dev/null)" ] && { [ "$1" = now ] || [ -z "$(find "$c/dashboard-filled" -mmin -5 2>/dev/null)" ]; } &&
dirname "$(dirname "$c")"; exit 0`
let isFilling = false
let isFillDue = false
let looked = 0
// a mark made just after the roadmap session's last tick is looked at again once that tick is old
const AGAIN_MS = 150000
let isAgain = false

// sends the pages once from a session that does not run the Roadmap
const fillIn = async ($: Engine, isMark: boolean, isLast = false): Promise<void> => {
    if (isTicking() || (!isMark && Date.now() - looked < HEARTBEAT_MS)) return
    // a mark made while a send is running is sent after it
    if (isFilling) {
        isFillDue ||= isMark
        return
    }
    isFilling = true
    looked = Date.now()
    try {
        if ((await $.session.surfaces()).includes('terminal')) return
        const init = { cwd: await $.session.root(), env: await $.process.hookEnv() }
        const main = (await within($.process.run(['/bin/sh', '-c', UNSENT, 'sh', isMark ? 'now' : ''], init), 'the page check')).stdout.trim()
        if (!main) {
            if (isMark && !isLast && !isAgain) {
                isAgain = true
                setTimeout(() => {
                    isAgain = false
                    void fillIn($, true, true)
                }, AGAIN_MS)
            }
            return
        }
        // another session may have written the pages since this one did
        sent.clear()
        try {
            await publish($, main, false)
        } catch {
            // two sessions sent at once: the later one reads the page again
            await publish($, main, false)
        }
        // only a send that worked keeps the others quiet: a session started outside the app cannot reach the pages
        await $.process.run(['/usr/bin/touch', '.claude/coord/dashboard-filled'], { cwd: main })
    } catch {
        // the next mark or turn tries again
    } finally {
        isFilling = false
    }
    if (!isFillDue) return
    isFillDue = false
    return fillIn($, true)
}

let lastTick = 0
let timer: Timer | undefined
// a timer that missed this many turns is dead, or the computer slept through them: it is started again
const isTicking = () => isOn && Date.now() - lastTick < 6 * REFRESH_MS
const stop = () => {
    timer?.cancel()
    isOn = false
}
const start = ($: Engine) => {
    if (isTicking()) return
    timer?.cancel()
    isOn = true
    lastTick = Date.now()
    void refresh($)
    timer = $.clock.every(REFRESH_MS, () => {
        lastTick = Date.now()
        void refresh($)
    })
}

const show = async ($: Engine) => {
    start($)
    return $.ui.open({ id: PANE, title: TITLE })
}

const showIfRoadmap = async ($: Engine) => {
    try {
        if ((await $.session.surfaces()).includes('terminal')) return
        repo = await heldRepo($)
    } catch {
        // the next turn looks again
        return
    }
    if (repo) await show($)
}

// The engine can replace this module's copy in the middle of a session: the timer and every variable here
// are gone, and session.start does not come again. So each turn of the main loop starts the publishing when
// it is not running. A "no" is never kept: the session can claim the role later, and one look made at a bad
// moment must not end the publishing. The panel is not opened again: the user may have closed it.
const keepAlive = async ($: Engine) => {
    if (isTicking()) return
    try {
        if ((await $.session.surfaces()).includes('terminal')) return
        repo = await heldRepo($)
        if (repo) start($)
    } catch {}
}

export const register: Register = on => {
    on('session.start', async ($, e, next) => {
        await $.command.register({ name: 'roadmap-dash', description: 'Show the Roadmap dashboard beside the chat' })
        const started = await next(e)
        await showIfRoadmap($)
        return started
    })

    // the app opened this session: a panel asked for while nothing was showing it is asked for again
    on('session.attach', async ($, e, next) => {
        const attached = await next(e)
        await showIfRoadmap($)
        return attached
    })

    on('turn.start', async ($, e, next) => {
        if (e.agentId === undefined) {
            await keepAlive($)
            void fillIn($, false)
        }
        return next(e)
    })

    on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
        const ran = await next(e)
        if (/mq\.ts claim\b/.test(e.command)) await showIfRoadmap($)
        void fillIn($, MARKS.test(e.command))
        return ran
    })

    on('command.run', { command: 'roadmap-dash' }, async $ => {
        isAsked = true
        const o = await show($)
        return { text: o.isPlaced ? 'Roadmap panel opened.' : `No panel here: ${o.reason}` }
    })

    on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
        const { Box, Text } = $.ui.resolve(e)
        const f = await read($, frame)
        return (
            <Box flexDirection="column">
                {f.text.split('\n').map((line, i) => (
                    <Text key={String(i)} color={f.failed ? 'error' : undefined}>
                        {line || ' '}
                    </Text>
                ))}
            </Box>
        )
    })
}
