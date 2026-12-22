// CLI-level tests: the bug class these guard is a relative --root (".") silently scanning nothing
// and reporting a clean repo. Every case runs the real CLI in a temp fixture with cwd = fixture.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

import { catalogue, CATALOGUE_PATH } from './lib/catalogue.mjs'
import { cpSync, rmSync } from 'node:fs'

const here = dirname(fileURLToPath(import.meta.url))

function fixture() {
    const dir = mkdtempSync(join(tmpdir(), 'ds-cli-'))
    mkdirSync(join(dir, 'src', 'ui'), { recursive: true })
    writeFileSync(join(dir, 'DESIGN.md'), `---
name: fixture
governance:
  framework: solid
  source: [src]
  tokens:
    files: [src/tokens.css]
  global: [src/tokens.css]
  primitives:
    dir: src/ui
    elements:
      p: Text
---
# Design System: fixture
`)
    writeFileSync(join(dir, 'src', 'tokens.css'), ':root { --ink: #111 }')
    writeFileSync(join(dir, 'src', 'ui', 'Text.tsx'), "import s from './Text.module.css'\nconst Text = props => <p class={s.t}>{props.children}</p>\nexport default Text\n")
    writeFileSync(join(dir, 'src', 'ui', 'Text.module.css'), '.t { color: var(--ink) }')
    writeFileSync(join(dir, 'src', 'ui', 'Text.stories.tsx', ), 'export default {}\n')
    // Card: no story, hardcoded colour, bare <p>
    writeFileSync(join(dir, 'src', 'Card.tsx'), "import s from './Card.module.css'\nconst Card = props => <p class={s.c}>{props.title}</p>\nexport default Card\n")
    writeFileSync(join(dir, 'src', 'Card.module.css'), '.c { color: #fff }')
    mkdirSync(join(dir, 'design'), { recursive: true })
    writeFileSync(join(dir, CATALOGUE_PATH), catalogue(dir, 'src/ui'))
    return dir
}

function run(script, args, cwd) {
    return spawnSync('node', [join(here, script), ...args], { cwd, encoding: 'utf8' })
}

test('audit --root . finds the same findings as an absolute root', () => {
    const dir = fixture()
    const rel = run('audit.mjs', ['--root', '.', '--json'], dir)
    const abs = run('audit.mjs', ['--root', dir, '--json'], dir)
    assert.equal(rel.status, 1, rel.stdout + rel.stderr)
    assert.doesNotMatch(rel.stderr, /Error/)
    assert.equal(abs.status, 1)
    const a = JSON.parse(rel.stdout), b = JSON.parse(abs.stdout)
    assert.deepEqual(a.summary, b.summary)
    assert.equal(a.summary.storyCoverage, 1)
    assert.equal(a.summary.hardcodedColor, 1)
    assert.equal(a.summary.bareElement, 1)
    assert.ok(a.filesScanned >= 6)
})

test('manifest --detect --root . proposes real paths, not sliced ones', () => {
    const dir = fixture()
    const r = run('manifest.mjs', ['--root', '.', '--detect'], dir)
    assert.equal(r.status, 0, r.stderr)
    assert.match(r.stdout, /src\/tokens\.css/)
    assert.doesNotMatch(r.stdout, /\brc\/tokens/)
})

test('audit warns loudly when the source roots scan nothing', () => {
    const dir = fixture()
    writeFileSync(join(dir, 'DESIGN.md'), '---\ngovernance:\n  source: [nowhere]\n---\n')
    const r = run('audit.mjs', ['--root', '.'], dir)
    assert.equal(r.status, 0)
    assert.match(r.stderr, /scanned 0 files/)
})

test('run-gate exits 2 without a manifest and 1 with findings', () => {
    const dir = fixture()
    const bad = run('run-gate.mjs', ['--root', join(dir, 'src')], dir)
    assert.equal(bad.status, 2)
    const r = run('run-gate.mjs', ['--root', '.'], dir)
    assert.equal(r.status, 1, r.stdout + r.stderr)
})

test('run-gate reads design/baseline.json without being told', () => {
    const dir = fixture()
    const findings = JSON.parse(run('audit.mjs', ['--root', '.', '--json'], dir).stdout).findings
    const accepted = counted(findings)
    mkdirSync(join(dir, 'design'), { recursive: true })
    writeFileSync(join(dir, 'design', 'baseline.json'), JSON.stringify({ accepted }))
    const r = run('run-gate.mjs', ['--root', '.'], dir)
    assert.equal(r.status, 0, r.stdout + r.stderr)
})

function counted(findings) {
    const m = new Map()
    for (const f of findings) {
        const k = `${f.check} ${f.path}`
        m.set(k, { check: f.check, path: f.path, count: (m.get(k)?.count ?? 0) + 1 })
    }
    return [...m.values()]
}
const auditFindings = dir => JSON.parse(run('audit.mjs', ['--root', '.', '--json'], dir).stdout).findings
const baselineFile = dir => join(dir, 'design', 'baseline.json')
function writeBaseline(dir, accepted) {
    mkdirSync(join(dir, 'design'), { recursive: true })
    writeFileSync(baselineFile(dir), JSON.stringify({ accepted }))
}

test('gate fails on a stale baseline: fixed violation must be pruned', () => {
    const dir = fixture()
    const accepted = counted(auditFindings(dir))
    // Card's literal colour is fixed, but the baseline still accepts it
    writeFileSync(join(dir, 'src', 'Card.module.css'), '.c { color: var(--ink) }')
    writeBaseline(dir, accepted)
    const r = run('run-gate.mjs', ['--root', '.'], dir)
    assert.equal(r.status, 1, r.stdout + r.stderr)
    assert.match(r.stdout, /stale baseline/)
    assert.match(r.stdout, /stale hardcodedColor src\/Card\.module\.css accepted 1, found 0/)
})

test('gate fails when a file exceeds its accepted count, even though the file is baselined', () => {
    const dir = fixture()
    writeBaseline(dir, counted(auditFindings(dir)))
    // a second literal colour in the already-baselined stylesheet
    writeFileSync(join(dir, 'src', 'Card.module.css'), '.c { color: #fff }\n.d { background: #000 }')
    const r = run('run-gate.mjs', ['--root', '.'], dir)
    assert.equal(r.status, 1, r.stdout + r.stderr)
    assert.match(r.stdout, /hardcodedColor src\/Card\.module\.css:2/)
    assert.doesNotMatch(r.stdout, /stale baseline/)
})

test('baseline entries are keyed by count, not line: moving a finding does not break the gate', () => {
    const dir = fixture()
    writeBaseline(dir, counted(auditFindings(dir)))
    writeFileSync(join(dir, 'src', 'Card.module.css'), '\n\n\n.c { color: #fff }')
    const r = run('run-gate.mjs', ['--root', '.'], dir)
    assert.equal(r.status, 0, r.stdout + r.stderr)
})

test('a count-less (legacy) entry still passes but is flagged', () => {
    const dir = fixture()
    writeBaseline(dir, counted(auditFindings(dir)).map(({ check, path }) => ({ check, path })))
    const r = run('run-gate.mjs', ['--root', '.'], dir)
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.match(r.stdout, /has no count/)
})

test('--init writes the baseline once and refuses to overwrite it', () => {
    const dir = fixture()
    const first = run('run-gate.mjs', ['--root', '.', '--init'], dir)
    assert.equal(first.status, 0, first.stdout + first.stderr)
    const written = JSON.parse(readFileSync(baselineFile(dir), 'utf8')).accepted
    assert.ok(written.length >= 3 && written.every(e => Number.isInteger(e.count) && e.count > 0 && !('line' in e)))
    assert.equal(run('run-gate.mjs', ['--root', '.'], dir).status, 0)
    assert.equal(run('run-gate.mjs', ['--root', '.', '--init'], dir).status, 2)
})

test('--prune shrinks a stale baseline to green and never adds or raises an entry', () => {
    const dir = fixture()
    run('run-gate.mjs', ['--root', '.', '--init'], dir)
    writeFileSync(join(dir, 'src', 'Card.module.css'), '.c { color: var(--ink) }')
    assert.equal(run('run-gate.mjs', ['--root', '.'], dir).status, 1)
    const pruned = run('run-gate.mjs', ['--root', '.', '--prune'], dir)
    assert.equal(pruned.status, 0, pruned.stdout + pruned.stderr)
    const after = JSON.parse(readFileSync(baselineFile(dir), 'utf8')).accepted
    assert.ok(!after.some(e => e.check === 'hardcodedColor'))
    // a NEW violation is not absorbed by prune
    writeFileSync(join(dir, 'src', 'Card.module.css'), '.c { color: #fff }')
    const again = run('run-gate.mjs', ['--root', '.', '--prune'], dir)
    assert.equal(again.status, 1, again.stdout + again.stderr)
    assert.ok(!JSON.parse(readFileSync(baselineFile(dir), 'utf8')).accepted.some(e => e.check === 'hardcodedColor'))
})

test('a malformed baseline count is a setup error, not a silent pass', () => {
    const dir = fixture()
    writeBaseline(dir, [{ check: 'hardcodedColor', path: 'src/Card.module.css', count: 0 }])
    assert.equal(run('run-gate.mjs', ['--root', '.'], dir).status, 2)
})

test('run-gate fails on a missing or stale catalogue and --catalogue writes it', () => {
    const dir = fixture()
    run('run-gate.mjs', ['--root', '.', '--init'], dir)
    assert.equal(run('run-gate.mjs', ['--root', '.'], dir).status, 0)
    writeFileSync(join(dir, 'src', 'ui', 'Rule.tsx'), '// A dashed rule between two rows of a list\nconst Rule = () => <hr />\nexport default Rule\n')
    writeFileSync(join(dir, 'src', 'ui', 'Rule.stories.tsx'), 'export default {}\n')
    const stale = run('run-gate.mjs', ['--root', '.'], dir)
    assert.equal(stale.status, 1)
    assert.match(stale.stdout, /catalogue\.md is stale/)
    assert.equal(run('run-gate.mjs', ['--root', '.', '--catalogue'], dir).status, 0)
    assert.match(readFileSync(join(dir, CATALOGUE_PATH), 'utf8'), /- `Rule`: A dashed rule between two rows of a list/)
    assert.equal(run('run-gate.mjs', ['--root', '.'], dir).status, 0)
    rmSync(join(dir, CATALOGUE_PATH))
    assert.match(run('run-gate.mjs', ['--root', '.'], dir).stdout, /catalogue\.md is missing/)
})

test('an installed copy that differs from the skill fails, and a machine without the skill skips it', () => {
    const dir = fixture()
    run('run-gate.mjs', ['--root', '.', '--init'], dir)
    const to = join(dir, 'scripts', 'designSystem')
    mkdirSync(to, { recursive: true })
    cpSync(join(here, 'checks.mjs'), join(to, 'checks.mjs'))
    cpSync(join(here, 'run-gate.mjs'), join(to, 'gate.mjs'))
    cpSync(join(here, 'lib'), join(to, 'lib'), { recursive: true })
    const gate = env => spawnSync('node', [join(to, 'gate.mjs'), '--root', '.'], { cwd: dir, encoding: 'utf8', env: { ...process.env, ...env } })
    assert.equal(gate({ DESIGN_SYSTEM_SKILL: here }).status, 0)
    writeFileSync(join(to, 'lib', 'namedColors.mjs'), readFileSync(join(to, 'lib', 'namedColors.mjs'), 'utf8') + '\n// edited by hand\n')
    const drifted = gate({ DESIGN_SYSTEM_SKILL: here })
    assert.equal(drifted.status, 1)
    assert.match(drifted.stdout, /differs from the design-system skill's \(lib\/namedColors\.mjs\)/)
    assert.equal(gate({ DESIGN_SYSTEM_SKILL: join(dir, 'no-skill-here') }).status, 0)
})
