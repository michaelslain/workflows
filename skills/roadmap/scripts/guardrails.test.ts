import { expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

const hook = join(homedir(), '.claude/hooks/guardrails.py')
const ask = (dir: string) =>
    spawnSync('python3', [hook], {
        input: JSON.stringify({ tool_name: 'Agent', transcript_path: `${dir}.jsonl`, tool_input: { model: 'sonnet' } }),
        env: { ...process.env, GUARD_CORES: '4', GUARD_LOAD: '3' },
        encoding: 'utf8',
    }).stdout

test('an agent started inside another agent does not take a place in the agent count', () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'guard-')), 'session')
    mkdirSync(join(dir, 'subagents'), { recursive: true })
    writeFileSync(join(dir, 'subagents/inner.meta.json'), '{"spawnDepth":2}')
    writeFileSync(join(dir, 'subagents/inner.jsonl'), '')
    expect(ask(dir)).toBe('')
    writeFileSync(join(dir, 'subagents/own.meta.json'), '{}')
    writeFileSync(join(dir, 'subagents/own.jsonl'), '')
    expect(ask(dir)).toContain('agent-room hook')
})

test('a start of the project\'s desktop app is refused unless hidden.ts runs it, in the scripts a command runs too', () => {
    const home = mkdtempSync(join(tmpdir(), 'guard-'))
    const repo = join(home, 'repo')
    mkdirSync(join(home, '.claude/roadmap-projects/x'), { recursive: true })
    mkdirSync(join(repo, 'tmp'), { recursive: true })
    writeFileSync(join(home, '.claude/roadmap-projects/x/project.json'), JSON.stringify({ repo, testApp: ['\\bout/app(?![\\w-])', '\\bdev:app\\b'] }))
    writeFileSync(join(repo, 'tmp/one.sh'), 'cd $1\n./out/app > log &\n')
    writeFileSync(join(repo, 'tmp/loop.sh'), 'D=tmp\nfor i in 1 2 3; do bash $D/one.sh; done\n')
    writeFileSync(join(repo, 'tmp/good.sh'), 'H=x/hidden.ts\nbun x/hidden.ts run -- ./out/app --flag > log &\n# ./out/app\n')
    const run = (command: string, cwd = repo) =>
        spawnSync('python3', [process.env.GUARD_HOOK ?? hook], { input: JSON.stringify({ tool_name: 'Bash', cwd, tool_input: { command } }), env: { ...process.env, HOME: home }, encoding: 'utf8' }).stdout.includes('test-app hook')
    for (const c of ['./out/app', 'cd x && nohup nice -n 19 ./out/app &', 'bun run dev:app', 'bash tmp/one.sh .', `S=${repo}/tmp; ls; bash $S/one.sh $PWD`, 'bash tmp/loop.sh', 'cat > tmp/new.sh <<\'E\'\n./out/app\nE\nbash tmp/new.sh', 'bun x/hidden.ts run -- ./out/app; ./out/app']) expect([c, run(c)]).toEqual([c, true])
    for (const c of ['bun x/hidden.ts run -- ./out/app', 'bun x/hidden.ts run --user-said "yes, once" -- ./out/app', 'bash tmp/good.sh', 'ps -axo command | grep out/app', 'ls -la out/app; mv tmp/one.sh tmp/one.sh.off', 'cat tmp/one.sh', './out/app-tool', 'git commit -m "start ./out/app hidden"']) expect([c, run(c)]).toEqual([c, false])
    expect(run('./out/app', home)).toBe(false)
})
