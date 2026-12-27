// The Roadmap dashboard in a panel beside the session that runs the Roadmap in the Claude app. It draws
// `dash.ts --once`, the terminal dashboard's own frame, so the two never disagree, and sends the same
// facts to the project's live pages (the dashboard, and the agent tree). It stays silent in
// every other session, and in a terminal, where the user runs dash.ts in a split of their own.
import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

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

type Engine = Parameters<Parameters<Parameters<Register>[0]>[1]>[0]

let isOn = false
let busySince = 0
// a call that hangs under load must not stop every later refresh
const CALL_MS = 60000
const within = <T,>(p: Promise<T>, what: string): Promise<T> =>
    Promise.race([p, new Promise<T>((_, no) => setTimeout(() => no(new Error(`${what} took over ${CALL_MS / 1000}s`)), CALL_MS))])

const refresh = async ($: Engine) => {
    // a run stuck past every timeout is given up on, not waited for
    if (busySince && Date.now() - busySince < 3 * CALL_MS) return
    busySince = Date.now()
    try {
        // stdout is not a terminal here, so dash.ts prints one uncoloured frame
        const r = await within($.process.run(['/bin/zsh', '-lc', `bun "${DASH}" --once`]), 'dash.ts')
        const ok = r.exitCode === 0
        await update($, frame, () => ({ text: ok ? r.stdout : r.stderr || 'dash.ts failed', failed: !ok }))
    } catch (err) {
        await update($, frame, () => ({ text: String(err), failed: true }))
    }
    try {
        await logUsage($)
    } catch {}
    // the page is a second copy: the panel goes on without it
    try {
        await publish($)
    } catch {
    } finally {
        busySince = 0
    }
}

let usageLogged = ''
let usageAt = 0

// the weekly limit as the session's last response reported it, logged for capacity.ts to pace tickets by
const logUsage = async ($: Engine) => {
    const week = (await within($.session.usage(), 'usage')).rateLimits.find(l => l.kind === 'seven_day')
    if (!week?.resetsAt) return
    const key = `${week.percentUsed} ${week.resetsAt}`
    if (key === usageLogged && Date.now() - usageAt < USAGE_EVERY_MS) return
    const r = await within($.process.run(['/bin/zsh', '-lc', `bun "${USAGE}" log ${week.percentUsed} ${week.resetsAt}`]), 'usage.ts')
    if (r.exitCode !== 0) return
    usageLogged = key
    usageAt = Date.now()
}

type Page = { page: string | null; data: unknown; doc?: string }
const sent = new Map<string, { text: string; at: number }>()

// writes one page's data when it changed or its heartbeat is due; true when the page is current
const send = async ($: Engine, { page, data, doc = DOC }: { page: string; data: unknown; doc?: string }) => {
    const text = JSON.stringify(data)
    const id = `${page} ${doc}`
    const last = sent.get(id)
    if (last?.text === text && Date.now() - last.at < HEARTBEAT_MS) return true
    const at = Date.now()
    const now = await within($.mcp.call('claude-artifacts', 'db_get', { slug: page, path: doc }), 'db_get')
    const version = JSON.stringify(now.content).match(/\\?"version\\?":\s*(\d+)/)?.[1]
    const op = { op: 'set', path: doc, data: { at, data }, ...(version ? { ifVersion: Number(version) } : {}) }
    const wrote = await within($.mcp.call('claude-artifacts', 'db_write', { slug: page, ops: [op] }), 'db_write')
    if (wrote.isError) return false
    sent.set(id, { text, at })
    return true
}

// keeps the project's live pages current: each one's database holds the latest snapshot
const publish = async ($: Engine) => {
    const r = await within($.process.run(['/bin/zsh', '-lc', `bun "${SNAPSHOT}"`]), 'snapshot.ts')
    if (r.exitCode !== 0) return
    const { page, data, more = [] } = JSON.parse(r.stdout) as Page & { more?: Page[] }
    // audit.ts reads this file's age: an old one means the page stopped getting new data
    if (page && (await send($, { page, data })))
        await $.process.run(['/bin/sh', '-c', 'touch "$(git rev-parse --show-toplevel)/.claude/coord/dashboard-sent"'])
    for (const m of more) if (m.page) await send($, { page: m.page, data: m.data, doc: m.doc })
}

let lastTick = 0
let stopTimer = () => {}
// a timer that missed this many turns is dead, or the computer slept through them: it is started again
const isTicking = () => isOn && Date.now() - lastTick < 6 * REFRESH_MS
const start = ($: Engine) => {
    if (isTicking()) return
    stopTimer()
    isOn = true
    lastTick = Date.now()
    void refresh($)
    stopTimer = $.clock.every(REFRESH_MS, () => {
        lastTick = Date.now()
        void refresh($)
    })
}

const show = async ($: Engine) => {
    start($)
    return $.ui.open({ id: PANE, title: TITLE })
}

// `mq claim` records which session is the roadmap session
const isRoadmapSession = async ($: Engine) => {
    const r = await $.process.run(
        ['/bin/sh', '-c', 'grep -q "\\"$CLAUDE_CODE_SESSION_ID\\"" .claude/coord/roadmap-session.json 2>/dev/null'],
        { env: await $.process.hookEnv() },
    )
    return r.exitCode === 0
}

const showIfRoadmap = async ($: Engine) => {
    hasLooked = true
    if ((await $.session.surfaces()).includes('terminal')) return
    if (await isRoadmapSession($)) await show($)
}

// The engine can replace this module's copy in the middle of a session: the timer and every variable here
// are gone, and session.start does not come again. So each turn starts the publishing when it is not
// running. A session that is not the roadmap's is asked once per copy. The panel is not opened again: the
// user may have closed it.
let hasLooked = false
const keepAlive = async ($: Engine) => {
    if (isOn ? isTicking() : hasLooked) return
    hasLooked = true
    try {
        if ((await $.session.surfaces()).includes('terminal')) return
        if (await isRoadmapSession($)) start($)
    } catch {
        hasLooked = false
    }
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
        await keepAlive($)
        return next(e)
    })

    on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
        const ran = await next(e)
        if (/mq\.ts claim\b/.test(e.command)) await showIfRoadmap($)
        return ran
    })

    on('command.run', { command: 'roadmap-dash' }, async $ => {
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
