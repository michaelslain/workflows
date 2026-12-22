import { expect, test } from 'claude-code/testing'

type On = Parameters<Parameters<typeof test>[1]>[1]

// `roadmap`: whether the session-id check finds this session; returns what the mod opened
function engine(on: On, roadmap: boolean, surfaces: string[]) {
    const opened: string[] = []
    on('command.register', () => ({ value: { command: 'roadmap-dash' } }))
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.surfaces', () => ({ value: surfaces as never }))
    on('process.hookEnv', () => ({ value: {} }))
    on('process.run', (_, e) => ({
        value: { exitCode: e.argv.join(' ').includes('grep') && !roadmap ? 1 : 0, stdout: 'bismuth roadmap', stderr: '' } as never,
    }))
    on('clock.every', () => ({ value: undefined as never }))
    on('ui.open', (_, e) => {
        opened.push(e.id)
        return { value: { isPlaced: true } }
    })
    return opened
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
