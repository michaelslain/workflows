import { expect, test } from 'claude-code/testing'

type On = Parameters<Parameters<typeof test>[1]>[1]

// `roadmap`: whether the session-id check finds this session; returns what the mod opened
function engine(on: On, roadmap: boolean, surfaces: string[]) {
    const opened: string[] = []
    const ran: string[] = []
    on('turn.start', (_, e) => ({ turnId: e.turnId }))
    on('command.register', () => ({ value: { command: 'roadmap-dash' } }))
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.surfaces', () => ({ value: surfaces as never }))
    on('process.hookEnv', () => ({ value: {} }))
    on('process.run', (_, e) => {
        ran.push(e.argv.join(' '))
        return { value: { exitCode: e.argv.join(' ').includes('grep') && !roadmap ? 1 : 0, stdout: 'bismuth roadmap', stderr: '' } as never }
    })
    on('clock.every', () => ({ value: undefined as never }))
    on('ui.open', (_, e) => {
        opened.push(e.id)
        return { value: { isPlaced: true } }
    })
    return Object.assign(opened, { ran })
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
    expect(opened.ran.some(r => r.includes('dash.ts'))).toBe(true)
    expect([...opened]).toEqual([])
    const looks = opened.ran.filter(r => r.includes('roadmap-session.json')).length
    await $.turn.start({ text: 'go on', turnId: 't2' })
    expect(opened.ran.filter(r => r.includes('roadmap-session.json')).length).toBe(looks)
})

test('a turn in any other session publishes nothing and looks once', async ($, on) => {
    const opened = engine(on, false, ['desktop'])
    await $.turn.start({ text: 'go on', turnId: 't1' })
    await $.turn.start({ text: 'go on', turnId: 't2' })
    expect(opened.ran.some(r => r.includes('dash.ts'))).toBe(false)
    expect(opened.ran.length).toBe(1)
})
