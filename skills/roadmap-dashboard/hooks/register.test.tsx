import { expect, test } from 'claude-code/testing'

type On = Parameters<Parameters<typeof test>[1]>[1]

// `roadmap`: whether the session-id check finds this session; returns what the mod opened
function engine(on: On, roadmap: boolean, surfaces: string[]) {
    const opened: string[] = []
    const ran: string[] = []
    const cwds: string[] = []
    const now = { roadmap, unsent: false }
    on('session.root', () => ({ value: '/repo/.claude/worktrees/t1' }))
    on('turn.start', (_, e) => ({ turnId: e.turnId }))
    on('command.register', () => ({ value: { command: 'roadmap-dash' } }))
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.surfaces', () => ({ value: surfaces as never }))
    on('process.hookEnv', () => ({ value: {} }))
    on('process.run', (_, e) => {
        const line = e.argv.join(' ')
        ran.push(line)
        cwds.push(`${e.init?.cwd}`)
        // the role check prints the main checkout of the session that runs the Roadmap
        const stdout = line.includes('grep') ? (now.roadmap ? '/repo' : '') : line.includes('dashboard-filled') ? (now.unsent ? '/repo' : '') : 'the roadmap'
        if (now.unsent && line.includes('snapshot.ts')) return { value: { exitCode: 0, stdout: '{"page":"p1","data":{}}', stderr: '' } as never }
        return { value: { exitCode: line.includes('snapshot.ts') ? 1 : 0, stdout, stderr: 'no vault' } as never }
    })
    on('state.get', () => ({ value: { value: undefined, version: 0 } as never }))
    on('state.set', () => ({ value: { version: 1 } as never }))
    on('clock.every', () => ({ value: undefined as never }))
    on('ui.open', (_, e) => {
        opened.push(e.id)
        return { value: { isPlaced: true } }
    })
    return Object.assign(opened, { ran, cwds, now })
}
// the publishing runs on after the hook that started it
const settled = async (done: () => boolean) => {
    for (let i = 0; i < 200 && !done(); i++) await new Promise(r => setTimeout(r, 5))
}

test('it opens in the roadmap session', async ($, on) => {
    const opened = engine(on, true, ['desktop'])
    await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
    expect(opened).toEqual(['roadmap'])
})

test('it stays closed in any other session', async ($, on) => {
    const opened = engine(on, false, ['desktop'])
    await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
    expect(opened).toEqual([])
})

test('it stays closed in a terminal, where dash.ts has a split of its own', async ($, on) => {
    const opened = engine(on, true, ['terminal'])
    await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
    expect(opened).toEqual([])
})

// the engine replaced the module's copy: its variables and timer are gone and no session.start comes
test('a copy made in the middle of the session publishes again at the next turn, without opening the panel', async ($, on) => {
    const opened = engine(on, true, ['desktop'])
    await $.turn.start({ text: 'go on', turnId: 't1' })
    await settled(() => opened.ran.some(r => r.includes('dash.ts')))
    expect(opened.ran.some(r => r.includes('dash.ts'))).toBe(true)
    expect([...opened]).toEqual([])
    const looks = opened.ran.filter(r => r.includes('roadmap-session.json')).length
    await $.turn.start({ text: 'go on', turnId: 't2' })
    expect(opened.ran.filter(r => r.includes('roadmap-session.json')).length).toBe(looks)
})

test('a turn in any other session publishes nothing while the roadmap session does', async ($, on) => {
    const opened = engine(on, false, ['desktop'])
    await $.turn.start({ text: 'go on', turnId: 't1' })
    await $.turn.start({ text: 'go on', turnId: 't2' })
    expect(opened.ran.some(r => r.includes('dash.ts'))).toBe(false)
    expect(opened.ran.every(r => r.includes('roadmap-session.json') || r.includes('dashboard-filled'))).toBe(true)
})

test('a mark set in any other session reaches the pages when the roadmap session has stopped sending', async ($, on) => {
    const opened = engine(on, false, ['desktop'])
    const wrote: unknown[] = []
    const shots = () => opened.ran.filter(r => r.includes('snapshot.ts')).length
    opened.now.unsent = true
    on('mcp.call', (_, e) => {
        if (e.tool === 'db_write') wrote.push(e.args)
        return { value: { content: [], isError: false } as never }
    })
    on('tool.call', { tool: 'Bash' }, () => ({ result: '' }) as never)
    await $.tool.call({ tool: 'Bash', command: 'bun tk.ts waits T1 --for "look"' } as never)
    await settled(() => wrote.length > 0)
    expect(JSON.stringify(wrote)).toContain('p1')
    expect(opened.ran.some(r => r.includes('dashboard-sent') && r.includes('/usr/bin/touch'))).toBe(false)
    // an ordinary command soon after sends nothing; the next mark does
    const before = shots()
    await $.tool.call({ tool: 'Bash', command: 'ls' } as never)
    await new Promise(r => setTimeout(r, 40))
    expect(shots()).toBe(before)
    await $.tool.call({ tool: 'Bash', command: 'bun tk.ts working T1' } as never)
    await settled(() => shots() > before)
    expect(shots()).toBe(before + 1)
})

test('a no is not kept: a session that has the role by its next turn publishes from then on', async ($, on) => {
    const opened = engine(on, false, ['desktop'])
    await $.turn.start({ text: 'go on', turnId: 't1' })
    opened.now.roadmap = true
    await $.turn.start({ text: 'go on', turnId: 't2' })
    await settled(() => opened.ran.some(r => r.includes('dash.ts')))
    expect(opened.ran.some(r => r.includes('dash.ts'))).toBe(true)
})

test("an agent's turn does not look", async ($, on) => {
    const opened = engine(on, true, ['desktop'])
    await $.turn.start({ text: 'build', turnId: 't1', agentId: 'a1' })
    expect(opened.ran).toEqual([])
})

test('it looks from the session root and works in the main checkout, wherever the shell is', async ($, on) => {
    const opened = engine(on, true, ['desktop'])
    await $.turn.start({ text: 'go on', turnId: 't1' })
    await settled(() => opened.ran.some(r => r.includes('dashboard-fault')))
    for (const [i, r] of opened.ran.entries()) expect(opened.cwds[i]).toBe(r.includes('grep') ? '/repo/.claude/worktrees/t1' : '/repo')
})

test('a page that could not be sent leaves the reason for audit.ts', async ($, on) => {
    const opened = engine(on, true, ['desktop'])
    await $.turn.start({ text: 'go on', turnId: 't1' })
    await settled(() => opened.ran.some(r => r.includes('dashboard-fault')))
    expect(opened.ran.find(r => r.includes('dashboard-fault'))).toContain('snapshot.ts failed: no vault')
})

test('a session that loses the role stops, and starts again when it has it back', async ($, on) => {
    const opened = engine(on, true, ['desktop'])
    const looks = () => opened.ran.filter(r => r.includes('roadmap-session.json')).length
    const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
    await $.turn.start({ text: 'go on', turnId: 't1' })
    await settled(() => looks() > 3)
    expect(looks()).toBeGreaterThan(3)
    opened.now.roadmap = false
    await wait(60)
    const stopped = looks()
    await wait(60)
    expect(looks()).toBe(stopped)
    opened.now.roadmap = true
    await $.turn.start({ text: 'go on', turnId: 't2' })
    await settled(() => looks() > stopped + 3)
    expect(looks()).toBeGreaterThan(stopped + 3)
})
