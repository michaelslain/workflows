import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { parseGovernance, withDefaults, runChecks, matchGlob, applyBaseline, buildBaseline, shrinkBaseline, severityOf, CHECK_NAMES, CHECK_SEVERITY } from './checks.mjs'

// The example block from reference/manifest.md, verbatim.
const EXAMPLE_GOVERNANCE_YAML = `governance:
  framework: solid                 # solid | react | vue | svelte | other — decides framework-only checks
  source: [app/src]                # roots scanned for components and stylesheets
  components:
    match: "**/[A-Z]*.tsx"         # a component FILE is a PascalCase .tsx under a source root
    exclude: ["**/*.stories.tsx", "**/*.test.tsx", "**/_*"]
  stylesheets:
    match: "**/*.module.css"       # component stylesheets; also .module.scss
    importersExempt: ["**/*.stories.*", "**/*.test.*", "**/_*"]   # may import any stylesheet
  tokens:
    files: [app/src/styles/tokens.css, core/src/theme/tokens.ts]  # where tokens are DEFINED
    use: "var(--"                  # what a token REFERENCE looks like inside a stylesheet
  global: [app/src/styles/**, app/src/App.css]   # the global layer: exempt from token + importer checks
  primitives:
    dir: app/src/ui                # the primitive set; files here may use bare elements
    elements:                      # bare element → the primitive that replaces it
      p: Text
      span: Text
      h1: Heading
      h2: Heading
      h3: Heading
      h4: Heading
      h5: Heading
      h6: Heading
      button: Button
      input: Field
      textarea: Field
      select: Field
      label: Label
  stories:
    sibling: "{name}.stories.tsx"  # {name} = component basename; must sit beside the component
    exempt: [app/src/index.tsx]    # components that genuinely cannot mount (boot files, native shims)
  checks:                          # every check defaults to true; list only what you turn off
    hardcodedFontSize: false
`

function asDesignMd(yaml) {
    return `---\n${yaml}---\n\n# DESIGN\n`
}

describe('parseGovernance', () => {
    test('round-trips the example block from manifest.md', () => {
        const gov = parseGovernance(asDesignMd(EXAMPLE_GOVERNANCE_YAML))
        assert.equal(gov.framework, 'solid')
        assert.deepEqual(gov.source, ['app/src'])
        assert.equal(gov.components.match, '**/[A-Z]*.tsx')
        assert.deepEqual(gov.components.exclude, ['**/*.stories.tsx', '**/*.test.tsx', '**/_*'])
        assert.equal(gov.stylesheets.match, '**/*.module.css')
        assert.deepEqual(gov.stylesheets.importersExempt, ['**/*.stories.*', '**/*.test.*', '**/_*'])
        assert.deepEqual(gov.tokens.files, ['app/src/styles/tokens.css', 'core/src/theme/tokens.ts'])
        assert.equal(gov.tokens.use, 'var(--')
        assert.deepEqual(gov.global, ['app/src/styles/**', 'app/src/App.css'])
        assert.equal(gov.primitives.dir, 'app/src/ui')
        assert.deepEqual(gov.primitives.elements, {
            p: 'Text', span: 'Text', h1: 'Heading', h2: 'Heading', h3: 'Heading', h4: 'Heading',
            h5: 'Heading', h6: 'Heading', button: 'Button', input: 'Field', textarea: 'Field',
            select: 'Field', label: 'Label',
        })
        assert.equal(gov.stories.sibling, '{name}.stories.tsx')
        assert.deepEqual(gov.stories.exempt, ['app/src/index.tsx'])
        assert.equal(gov.checks.hardcodedFontSize, false)
    })

    test('returns null when there is no frontmatter at all', () => {
        assert.equal(parseGovernance('# just a readme, no frontmatter\n'), null)
    })

    test('returns null when frontmatter has no governance key', () => {
        assert.equal(parseGovernance('---\ntitle: hello\n---\n'), null)
    })

    test('throws a clear error on YAML outside the subset (tabs)', () => {
        assert.throws(() => parseGovernance('---\ngovernance:\n\tframework: solid\n---\n'), /tab/)
    })

    test('throws a clear error on a malformed line', () => {
        assert.throws(() => parseGovernance('---\ngovernance:\n  not a key value line\n---\n'), /expected "key: value"/)
    })
})

describe('matchGlob', () => {
    test('** matches across directories, including zero segments', () => {
        assert.ok(matchGlob('app/src/styles/**', 'app/src/styles/tokens.css'))
        assert.ok(matchGlob('**/*.module.css', 'Button.module.css'))
        assert.ok(matchGlob('**/*.module.css', 'app/src/ui/Button.module.css'))
        assert.ok(!matchGlob('**/*.module.css', 'app/src/ui/Button.tsx'))
    })

    test('[A-Z] character classes', () => {
        assert.ok(matchGlob('**/[A-Z]*.tsx', 'app/src/ui/Button.tsx'))
        assert.ok(!matchGlob('**/[A-Z]*.tsx', 'app/src/ui/button.tsx'))
    })

    test('{a,b} brace alternation', () => {
        assert.ok(matchGlob('**/*.{stories,test}.tsx', 'Button.stories.tsx'))
        assert.ok(matchGlob('**/*.{stories,test}.tsx', 'Button.test.tsx'))
        assert.ok(!matchGlob('**/*.{stories,test}.tsx', 'Button.tsx'))
    })
})

// ---------------------------------------------------------------------------
// runChecks — one positive + one negative case per check
// ---------------------------------------------------------------------------

function manifest(overrides = {}) {
    return withDefaults({
        framework: 'solid',
        source: ['src'],
        primitives: { dir: 'src/ui', elements: { p: 'Text', button: 'Button' } },
        tokens: { files: ['src/styles/tokens.css'], use: 'var(--' },
        global: ['src/styles/**'],
        stories: { sibling: '{name}.stories.tsx', exempt: [] },
        ...overrides,
    })
}

function findingsFor(check, files, overrides) {
    return runChecks(manifest(overrides), files).filter(f => f.check === check)
}

describe('storyCoverage', () => {
    test('positive: component with no sibling story', () => {
        const found = findingsFor('storyCoverage', [{ path: 'src/Foo.tsx', content: 'export default 1' }])
        assert.equal(found.length, 1)
    })
    test('negative: component with a sibling story', () => {
        const found = findingsFor('storyCoverage', [
            { path: 'src/Button.tsx', content: 'export default 1' },
            { path: 'src/Button.stories.tsx', content: 'export default {}' },
        ])
        assert.equal(found.length, 0)
    })
})

describe('oneImporter', () => {
    test('positive: 0 importers', () => {
        const found = findingsFor('oneImporter', [{ path: 'src/Foo.module.css', content: '.x { color: red; }' }])
        assert.equal(found.length, 1)
        assert.match(found[0].message, /imported by 0/)
    })
    test('negative: 1 importer, namesake', () => {
        const found = findingsFor('oneImporter', [
            { path: 'src/Foo.module.css', content: '.x {}' },
            { path: 'src/Foo.tsx', content: `import styles from './Foo.module.css'` },
        ])
        assert.equal(found.length, 0)
    })
    test('positive: 1 importer, not namesake', () => {
        const found = findingsFor('oneImporter', [
            { path: 'src/Foo.module.css', content: '.x {}' },
            { path: 'src/Bar.tsx', content: `import styles from './Foo.module.css'` },
        ])
        assert.equal(found.length, 1)
        assert.match(found[0].message, /not its namesake/)
    })
    test('positive: 2 importers', () => {
        const found = findingsFor('oneImporter', [
            { path: 'src/Foo.module.css', content: '.x {}' },
            { path: 'src/Foo.tsx', content: `import styles from './Foo.module.css'` },
            { path: 'src/Bar.tsx', content: `import styles from './Foo.module.css'` },
        ])
        assert.equal(found.length, 1)
        assert.match(found[0].message, /imported by 2/)
    })
    test('ignores an import mentioned only inside a comment', () => {
        const found = findingsFor('oneImporter', [
            { path: 'src/Foo.module.css', content: '.x {}' },
            { path: 'src/Foo.tsx', content: `import styles from './Foo.module.css'` },
            { path: 'src/Notes.tsx', content: `// see import styles from './Foo.module.css' for the pattern` },
        ])
        assert.equal(found.length, 0)
    })
    test('ignores exempt importers (stories/tests)', () => {
        const found = findingsFor('oneImporter', [
            { path: 'src/Foo.module.css', content: '.x {}' },
            { path: 'src/Foo.stories.tsx', content: `import styles from './Foo.module.css'` },
        ])
        assert.equal(found.length, 1)
        assert.match(found[0].message, /imported by 0/)
    })
})

describe('hardcodedColor', () => {
    test('positive: hex literal', () => {
        const found = findingsFor('hardcodedColor', [{ path: 'src/Foo.module.css', content: '.x { color: #fff; }' }])
        assert.equal(found.length, 1)
    })
    test('negative: token reference', () => {
        const found = findingsFor('hardcodedColor', [{ path: 'src/Foo.module.css', content: '.x { color: var(--ink); }' }])
        assert.equal(found.length, 0)
    })
    test('passes var(--x), color-mix(… var(--x) …), transparent, currentColor', () => {
        const files = [{
            path: 'src/Foo.module.css',
            content: `
                .a { color: var(--ink); }
                .b { border-color: color-mix(in oklch, var(--ink) 50%, transparent); }
                .c { outline-color: transparent; }
                .d { fill: currentColor; }
            `,
        }]
        assert.equal(findingsFor('hardcodedColor', files).length, 0)
    })
    test('fails #fff, rgb(0 0 0), red', () => {
        const files = [{
            path: 'src/Foo.module.css',
            content: `
                .a { color: #fff; }
                .b { background: rgb(0 0 0); }
                .c { border-color: red; }
            `,
        }]
        assert.equal(findingsFor('hardcodedColor', files).length, 3)
    })
    test('ignores literal-looking text inside a /* comment */', () => {
        const files = [{
            path: 'src/Foo.module.css',
            content: `
                /* used to be border-radius: 11px / color: #fff, dropped in favor of the shared rule */
                .a { color: var(--ink); }
            `,
        }]
        assert.equal(findingsFor('hardcodedColor', files).length, 0)
        assert.equal(findingsFor('hardcodedRadius', files).length, 0)
    })
    test('flags a literal OUTSIDE a var() call even when the value also contains var(--)', () => {
        // was previously exempt in full just because "var(--" appeared anywhere in the value —
        // the fallback is allowed to be a literal, a SIBLING value in the same declaration is not.
        const found = findingsFor('hardcodedColor', [{
            path: 'src/Foo.module.css',
            content: '.x { box-shadow: 0 0 0 1px var(--border), 0 2px 4px rgba(0,0,0,0.3); }',
        }])
        assert.equal(found.length, 1)
        assert.match(found[0].message, /rgba/)
    })
    test('still passes a literal INSIDE a var() fallback', () => {
        const found = findingsFor('hardcodedColor', [{
            path: 'src/Foo.module.css',
            content: '.x { color: var(--fg, #fff); }',
        }])
        assert.equal(found.length, 0)
    })
    test('flags a directional border shorthand, not just border-*-color', () => {
        const found = findingsFor('hardcodedColor', [{
            path: 'src/Foo.module.css',
            content: '.x { border-left: 1px solid #fff; }',
        }])
        assert.equal(found.length, 1)
    })
    test('flags a literal colour stop inside a background-image gradient', () => {
        const found = findingsFor('hardcodedColor', [{
            path: 'src/Foo.module.css',
            content: '.x { background-image: linear-gradient(180deg, #fff 0%, #000 100%); }',
        }])
        assert.equal(found.length, 1)
    })
    test('flags a hardcoded colour stashed in a local custom property', () => {
        const found = findingsFor('hardcodedColor', [{
            path: 'src/Foo.module.css',
            content: '.x { --local-glow: #ff00ff; }',
        }])
        assert.equal(found.length, 1)
    })
    test('does not flag a non-colour custom property', () => {
        const found = findingsFor('hardcodedColor', [{
            path: 'src/Foo.module.css',
            content: '.x { --row-gap: 8px; }',
        }])
        assert.equal(found.length, 0)
    })
    test('does not flag a bare black/white color-mix operand on a token', () => {
        const files = [{
            path: 'src/Foo.module.css',
            content: '.x { background: color-mix(in srgb, var(--scrim-bg), black 25%); }\n' +
                '.y { --p700: color-mix(in srgb, var(--accent) 82%, white); }',
        }]
        assert.equal(findingsFor('hardcodedColor', files).length, 0)
    })
    test('still flags a color-mix whose own operand is the colour (no token in the value)', () => {
        const found = findingsFor('hardcodedColor', [{
            path: 'src/Foo.module.css',
            content: '.x { background: color-mix(in srgb, #ff0000, black 25%); }',
        }])
        assert.equal(found.length, 1)
    })
    test('does not flag bare black/white/transparent stops in a mask gradient', () => {
        const files = [{
            path: 'src/Foo.module.css',
            content: '.x { mask-image: linear-gradient(to bottom, black calc(100% - 16px), transparent); }\n' +
                '.y { -webkit-mask-image: linear-gradient(to bottom, white, transparent); }',
        }]
        assert.equal(findingsFor('hardcodedColor', files).length, 0)
    })
    test('still flags a hex stop in a mask gradient', () => {
        const found = findingsFor('hardcodedColor', [{
            path: 'src/Foo.module.css',
            content: '.x { mask-image: linear-gradient(to bottom, #123456, transparent); }',
        }])
        assert.equal(found.length, 1)
    })
    test('the achromatic exemption does not leak into ordinary colour properties', () => {
        const files = [{
            path: 'src/Foo.module.css',
            content: '.x { color: black; }\n.y { background: white; }\n' +
                '.z { background-image: linear-gradient(to bottom, black, transparent); }',
        }]
        assert.equal(findingsFor('hardcodedColor', files).length, 3)
    })
    test('now scans the global layer too, tokens files still excepted', () => {
        const files = [
            { path: 'src/styles/reset.css', content: '.reset { color: #fff; }' },
            { path: 'src/styles/tokens.css', content: ':root { --ink: #fff; }' },
        ]
        const found = findingsFor('hardcodedColor', files)
        assert.deepEqual(found.map(f => f.path), ['src/styles/reset.css'])
    })
})

describe('globalReach', () => {
    test('flags :global() reaching a class the component does not own', () => {
        const found = findingsFor('globalReach', [{
            path: 'src/Foo.module.css',
            content: '.x :global(.btn--icon) { color: var(--ink); }',
        }])
        assert.equal(found.length, 1)
        assert.match(found[0].message, /\.btn--icon/)
    })
    test('does not flag a plain-DOM library class from the built-in list', () => {
        const files = [{
            path: 'src/Foo.module.css',
            content: '.x :global(.cm-editor) { color: var(--ink); }\n.y :global(.xterm-rows) { color: var(--ink); }',
        }]
        assert.equal(findingsFor('globalReach', files).length, 0)
    })
    test('flags every distinct class in one :global() selector list', () => {
        const found = findingsFor('globalReach', [{
            path: 'src/Foo.module.css',
            content: '.x :global(.btn.selected) { color: var(--ink); }',
        }])
        assert.equal(found.length, 2)
    })
    test('does not flag a global-layer file reaching anything', () => {
        const files = [{ path: 'src/styles/reset.css', content: '.x :global(.btn) { color: var(--ink); }' }]
        assert.equal(findingsFor('globalReach', files).length, 0)
    })
    test('ignores :global() written inside a comment', () => {
        const files = [{
            path: 'src/Foo.module.css',
            content: '/* historically this used :global(.btn) */\n.x { color: var(--ink); }',
        }]
        assert.equal(findingsFor('globalReach', files).length, 0)
    })
    test('a per-line design-system-ignore exempts it like any other check', () => {
        const files = [{
            path: 'src/Foo.module.css',
            content: '/* design-system-ignore globalReach: themes the host app shell */\n.x :global(.btn) { color: var(--ink); }',
        }]
        assert.equal(findingsFor('globalReach', files).length, 0)
    })
})

describe('oneGlobalFile', () => {
    test('flags a global layer split across several files', () => {
        const files = [
            { path: 'src/styles/tokens.css', content: ':root { --ink: #fff; }' },
            { path: 'src/styles/reset.css', content: '* { margin: 0; }' },
            { path: 'src/styles/content.css', content: '.callout { padding: 0; }' },
        ]
        const found = findingsFor('oneGlobalFile', files)
        assert.equal(found.length, 1, 'one finding for the project, not one per file')
        assert.match(found[0].message, /3 files/)
    })
    test('is silent on a single global stylesheet', () => {
        const files = [
            { path: 'src/styles/global.css', content: '.layout { display: flex; }' },
            { path: 'src/Foo.module.css', content: '.x { color: var(--ink); }' },
        ]
        assert.equal(findingsFor('oneGlobalFile', files).length, 0)
    })
    test('component stylesheets never count toward the global layer', () => {
        const files = [
            { path: 'src/styles/global.css', content: '.layout { display: flex; }' },
            { path: 'src/Foo.module.css', content: '.x { color: var(--ink); }' },
            { path: 'src/Bar.module.css', content: '.y { color: var(--ink); }' },
        ]
        assert.equal(findingsFor('oneGlobalFile', files).length, 0)
    })
})

describe('hardcodedFont', () => {
    test('positive: literal font-family', () => {
        const found = findingsFor('hardcodedFont', [{ path: 'src/Foo.module.css', content: '.x { font-family: Arial; }' }])
        assert.equal(found.length, 1)
    })
    test('negative: token reference', () => {
        const found = findingsFor('hardcodedFont', [{ path: 'src/Foo.module.css', content: '.x { font-family: var(--ui-font); }' }])
        assert.equal(found.length, 0)
    })
    test('negative: inherit is a cascade keyword, not a hardcoded literal', () => {
        const found = findingsFor('hardcodedFont', [{ path: 'src/Foo.module.css', content: '.x { font-family: inherit; }' }])
        assert.equal(found.length, 0)
    })
})

describe('hardcodedFontSize', () => {
    test('positive: px literal', () => {
        const found = findingsFor('hardcodedFontSize', [{ path: 'src/Foo.module.css', content: '.x { font-size: 16px; }' }])
        assert.equal(found.length, 1)
    })
    test('negative: token reference', () => {
        const found = findingsFor('hardcodedFontSize', [{ path: 'src/Foo.module.css', content: '.x { font-size: var(--text-lg); }' }])
        assert.equal(found.length, 0)
    })
})

describe('hardcodedRadius', () => {
    test('positive: px literal', () => {
        const found = findingsFor('hardcodedRadius', [{ path: 'src/Foo.module.css', content: '.x { border-radius: 4px; }' }])
        assert.equal(found.length, 1)
    })
    test('negative: token reference, bare zero, and a percentage (shape, not a length)', () => {
        const found = findingsFor('hardcodedRadius', [{
            path: 'src/Foo.module.css',
            content: '.x { border-radius: var(--radius-sm); } .y { border-radius: 0; } .z { border-radius: 50%; }',
        }])
        assert.equal(found.length, 0)
    })
    test('positive: a border-*-radius longhand corner, not just the shorthand', () => {
        const found = findingsFor('hardcodedRadius', [{
            path: 'src/Foo.module.css',
            content: '.x { border-top-left-radius: 6px; }',
        }])
        assert.equal(found.length, 1)
    })
})

describe('bareElement', () => {
    test('positive: bare <button> outside primitives dir', () => {
        const found = findingsFor('bareElement', [{ path: 'src/Form.tsx', content: 'const Form = () => <button>Go</button>' }])
        assert.equal(found.length, 1)
        assert.equal(found[0].suggestion, 'Button')
    })
    test('negative: same element inside primitives dir is allowed', () => {
        const found = findingsFor('bareElement', [{ path: 'src/ui/Button.tsx', content: 'const Button = () => <button>Go</button>' }])
        assert.equal(found.length, 0)
    })
    test('ignores tag names mentioned inside // and /* */ comments', () => {
        const files = [{
            path: 'src/Form.tsx',
            content: `
                // a <button> can't carry per-line state, see the note above
                /* the <span> here used to be a <p>, kept for history */
                const Form = () => <div>ok</div>
            `,
        }]
        assert.equal(findingsFor('bareElement', files).length, 0)
    })
    test('ignores tag-shaped text inside a JS string or template literal (e.g. an innerHTML template)', () => {
        const files = [{
            path: 'src/Form.tsx',
            content: 'const Form = () => { el.innerHTML = `<button>Go</button>`; return <div>ok</div> }',
        }]
        assert.equal(findingsFor('bareElement', files).length, 0)
    })
    test('an apostrophe in JSX text does not blank real JSX on later lines', () => {
        const files = [{
            path: 'src/Form.tsx',
            content: "const A = () => (<div>\n<Text>don't</Text>\n<button>go</button>\n</div>)",
        }]
        assert.equal(findingsFor('bareElement', files).length, 1)
    })
})

describe('propsDestructure', () => {
    test('positive: arrow component destructures its first param', () => {
        const found = findingsFor('propsDestructure', [{ path: 'src/Foo.tsx', content: 'const Foo = ({ color }) => color' }])
        assert.equal(found.length, 1)
    })
    test('negative: props taken whole', () => {
        const found = findingsFor('propsDestructure', [{ path: 'src/Foo.tsx', content: 'const Foo = props => props.color' }])
        assert.equal(found.length, 0)
    })
    test('does not run for non-solid frameworks', () => {
        const found = findingsFor('propsDestructure', [{ path: 'src/Foo.tsx', content: 'const Foo = ({ color }) => color' }], { framework: 'react' })
        assert.equal(found.length, 0)
    })
})

describe('per-line exemption (design-system-ignore)', () => {
    test('a same-line comment with a reason exempts that one finding', () => {
        const files = [{
            path: 'src/Foo.module.css',
            content: '.x { color: #fff; } /* design-system-ignore hardcodedColor: legacy pixel art */',
        }]
        assert.equal(findingsFor('hardcodedColor', files).length, 0)
    })
    test('a comment on the line directly above also exempts', () => {
        const files = [{
            path: 'src/Foo.module.css',
            content: '/* design-system-ignore hardcodedColor: legacy pixel art */\n.x { color: #fff; }',
        }]
        assert.equal(findingsFor('hardcodedColor', files).length, 0)
    })
    test('exempts only the named check, not another finding on the same line', () => {
        const files = [{
            path: 'src/Foo.module.css',
            content: '.x { color: #fff; font-size: 16px; } /* design-system-ignore hardcodedColor: legacy pixel art */',
        }]
        assert.equal(findingsFor('hardcodedColor', files).length, 0)
        assert.equal(findingsFor('hardcodedFontSize', files).length, 1)
    })
    test('works inside a JSX {/* */} comment too', () => {
        const files = [{
            path: 'src/Form.tsx',
            content: 'const Form = () => (\n    <button>Go</button> {/* design-system-ignore bareElement: kept for a one-off spike */}\n)',
        }]
        assert.equal(findingsFor('bareElement', files).length, 0)
    })
    test('a missing reason exempts nothing and is itself a finding', () => {
        const files = [{
            path: 'src/Foo.module.css',
            content: '.x { color: #fff; } /* design-system-ignore hardcodedColor */',
        }]
        assert.equal(findingsFor('ignoreReason', files).length, 1)
        assert.equal(findingsFor('hardcodedColor', files).length, 1)
    })
    test('a colon with only whitespace after it still counts as a missing reason', () => {
        const files = [{
            path: 'src/Foo.module.css',
            content: '.x { color: #fff; } /* design-system-ignore hardcodedColor:   */',
        }]
        assert.equal(findingsFor('ignoreReason', files).length, 1)
    })
})

describe('blankJsCode keyword-preceded strings (item 9)', () => {
    test('a tag-shaped single-quoted string after return is not read as JSX', () => {
        const files = [{
            path: 'src/Foo.tsx',
            content: "const Foo = () => { return '<button>' }",
        }]
        assert.equal(findingsFor('bareElement', files).length, 0)
    })
    test('a tag-shaped single-quoted string in a case label is not read as JSX', () => {
        const files = [{
            path: 'src/Foo.tsx',
            content: "const tag = kind => { switch (kind) { case '<button>': return null } }",
        }]
        assert.equal(findingsFor('bareElement', files).length, 0)
    })
    test('an apostrophe in JSX prose still does not open a string (regression)', () => {
        const files = [{
            path: 'src/Form.tsx',
            content: "const A = () => (<div>\n<Text>don't</Text>\n<button>go</button>\n</div>)",
        }]
        assert.equal(findingsFor('bareElement', files).length, 1)
    })
})

describe('DECL_RE property names with digits (item 10)', () => {
    test('a custom property name containing a digit is scanned', () => {
        const found = findingsFor('hardcodedColor', [{
            path: 'src/Foo.module.css',
            content: '.x { --icon-2x-tint: #fff; }',
        }])
        assert.equal(found.length, 1)
    })
})

describe('mask-image is a colour property (item 10)', () => {
    test('flags a hardcoded colour stop inside a mask-image gradient', () => {
        const found = findingsFor('hardcodedColor', [{
            path: 'src/Foo.module.css',
            content: '.x { mask-image: linear-gradient(to right, #000 calc(100% - 20px), transparent); }',
        }])
        assert.equal(found.length, 1)
    })
})

describe('directives are read only inside comment spans (item 8)', () => {
    test('design-system-ignore text inside a JS string is not treated as a directive', () => {
        const files = [{
            path: 'src/Form.tsx',
            content: "const note = 'design-system-ignore bareElement: not a real exemption'\nconst Form = () => <button>Go</button>",
        }]
        assert.equal(findingsFor('bareElement', files).length, 1)
    })
    test('a real comment above the finding still exempts (regression)', () => {
        const files = [{
            path: 'src/Form.tsx',
            content: '// design-system-ignore bareElement: kept for a one-off spike\nconst Form = () => <button>Go</button>',
        }]
        assert.equal(findingsFor('bareElement', files).length, 0)
    })
})

describe('unknown check id in a directive (item 8)', () => {
    test('is itself a finding and exempts nothing', () => {
        const files = [{
            path: 'src/Foo.module.css',
            content: '.x { color: #fff; } /* design-system-ignore bogusCheck: reason here */',
        }]
        const reasonFindings = findingsFor('ignoreReason', files)
        assert.equal(reasonFindings.length, 1)
        assert.match(reasonFindings[0].message, /not a known check/)
        assert.equal(findingsFor('hardcodedColor', files).length, 1)
    })
})

describe('withDefaults', () => {
    test('every check defaults to true except an explicit false', () => {
        const g = withDefaults({ checks: { hardcodedFontSize: false } })
        assert.equal(g.checks.storyCoverage, true)
        assert.equal(g.checks.oneImporter, true)
        assert.equal(g.checks.hardcodedFontSize, false)
    })
    test('fills structural defaults on an empty governance object', () => {
        const g = withDefaults({})
        assert.equal(g.framework, 'other')
        assert.deepEqual(g.source, [])
        assert.ok(g.components.match)
        assert.ok(Array.isArray(g.components.exclude) && g.components.exclude.length > 0)
    })
})

describe('baseline ratchet (pure)', () => {
    const f = (check, path, line = 1) => ({ check, path, line, message: 'm' })
    const three = [f('hardcodedColor', 'a.css', 1), f('hardcodedColor', 'a.css', 5), f('bareElement', 'B.tsx', 9)]

    test('every named check has a severity, all errors today', () => {
        for (const n of CHECK_NAMES) assert.equal(CHECK_SEVERITY[n], 'error', n)
        assert.equal(severityOf('someFutureCheck'), 'error')
    })
    test('buildBaseline counts per check+file, never records a line', () => {
        assert.deepEqual(buildBaseline(three), [
            { check: 'bareElement', path: 'B.tsx', count: 1 },
            { check: 'hardcodedColor', path: 'a.css', count: 2 },
        ])
    })
    test('exact counts: nothing remaining, nothing stale', () => {
        const r = applyBaseline(three, buildBaseline(three))
        assert.deepEqual([r.remaining.length, r.stale.length, r.legacy.length], [0, 0, 0])
    })
    test('findings move lines freely', () => {
        const moved = three.map(x => ({ ...x, line: x.line + 40 }))
        assert.equal(applyBaseline(moved, buildBaseline(three)).remaining.length, 0)
    })
    test('over the count: the excess is remaining', () => {
        const more = [...three, f('hardcodedColor', 'a.css', 7)]
        const r = applyBaseline(more, buildBaseline(three))
        assert.deepEqual(r.remaining.map(x => x.line), [7])
    })
    test('under the count: the entry is stale', () => {
        const r = applyBaseline(three.slice(1), buildBaseline(three))
        assert.deepEqual(r.stale.map(s => [s.check, s.accepted, s.found]), [['hardcodedColor', 2, 1]])
        assert.equal(r.remaining.length, 0)
    })
    test('an entry with no finding at all is stale', () => {
        const r = applyBaseline([], [{ check: 'storyCoverage', path: 'X.tsx', count: 1 }])
        assert.equal(r.stale.length, 1)
        assert.equal(r.stale[0].found, 0)
    })
    test('a count-less legacy entry accepts any number and is reported as legacy', () => {
        const r = applyBaseline(three, [{ check: 'hardcodedColor', path: 'a.css' }])
        assert.equal(r.legacy.length, 1)
        assert.deepEqual(r.remaining.map(x => x.check), ['bareElement'])
    })
    test('shrinkBaseline lowers and drops but never adds or raises', () => {
        const accepted = [
            { check: 'hardcodedColor', path: 'a.css', count: 5 },
            { check: 'storyCoverage', path: 'Gone.tsx', count: 1 },
        ]
        assert.deepEqual(shrinkBaseline(three, accepted), [{ check: 'hardcodedColor', path: 'a.css', count: 2 }])
        assert.deepEqual(shrinkBaseline(three, [{ check: 'hardcodedColor', path: 'a.css', count: 1 }]), [{ check: 'hardcodedColor', path: 'a.css', count: 1 }])
    })
})

// ---------------------------------------------------------------------------
// shape rules (governance.shape) — shapeStyle / shapeSource
// ---------------------------------------------------------------------------

// A real project's `shape:` block, so real patterns are what is tested.
const SHAPE_YAML = "governance:\n  shape:\n    typedGridBox:\n      # The typed grid draws a box with glyphs (`+ - |`), never with a CSS border or outline.\n      # CardFrame.module.css is not listed: its default variant is CardsView's drawn card. The drop\n      # cue `var(--rule-drop)` is the app's one drop outline, not a grid box, so it does not match.\n      files: [\"app/src/bases/Kanban*.module.css\"]\n      exclude: [\"**/*.stories.*\"]\n      pattern: \"(?<![\\w-])(?:border(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?|outline)\\s*:(?!\\s*(?:none|0)\\s*(?:;|}|$))(?!\\s*var\\(--rule-drop\\))\\s*[^;}\\n]+\"\n      flags: \"m\"\n      reason: \"the typed grid draws edges as glyphs, not a CSS border or outline (DESIGN.md, The Typed Grid Rule)\"\n    bracketCheckbox:\n      # A task status is a bracket glyph (`[ ]` `[/]` `[x]` `[-]`), never a Lucide square icon.\n      # Not task status, so left out of the globs: the icon registries and manifest (app/src/icons,\n      # app/src/assets), stories and tests. ChatComposerBar and EmbeddedGraph use `Square` as a\n      # stop button and are baselined.\n      files: [\"app/src/**/*.ts\", \"app/src/**/*.tsx\"]\n      exclude: [\"**/*.stories.*\", \"**/*.test.*\", \"app/src/icons/**\"]\n      pattern: \"([\\x27\\x22\\x60])Square(?:Check\\w*|X|Slash|Minus|Dot|Dashed\\w*)?\\1\"\n      reason: \"a task status is a bracket glyph, not a Lucide square checkbox icon (DESIGN.md, brackets mean on)\"\n"

// Real stylesheets the rules above were written against.
const OLD_KANBAN_COLUMN_HEADER_CSS = "/* ---- KanbanColumnHeader ---- */\n.header {\n  display: flex; align-items: center; gap: var(--sp-3); font-weight: var(--fw-medium); font-size: var(--fs-ui); color: var(--fg);\n  margin: 0 var(--sp-5);\n  padding: 0 0 var(--sp-3);\n  box-sizing: border-box;\n  /* Pins the header to the hover-revealed `[✎][🗑]` IconBar's own control size (--h-control,\n     global.css) so the header height matches boards whose columns carry the bar, read-only or\n     not (the bar itself is absolutely positioned and never sizes the header). */\n  min-height: calc(var(--h-control) + var(--sp-3));\n  position: relative;\n  /* The column hue appears ONLY here (the underline) and on the dot — no header background tint.\n     `--kb-col-color` is set inline on the column (KanbanColumn.tsx). */\n  border-bottom: 1px solid var(--kb-col-color, var(--border-soft));\n  cursor: grab;\n  user-select: none;\n  -webkit-user-select: none;\n  touch-action: none;\n  /* Never shrink — a tall column's card list is the one that scrolls internally, so the header\n     must stay full-size and in place rather than the flex column squeezing it. */\n  flex: none;\n}\n.header:active { cursor: grabbing; }\n.title { color: var(--fg); }\n.dotSlot { display: inline-flex; align-items: center; flex: 0 0 auto; }\n/* The header's trailing group: the count, flush right, plus the rename/delete IconBar hung off\n   its LEFT edge. Only the count is in flow, so at rest the count sits against the header's right\n   edge with no reserved gap. */\n.trail { margin-left: auto; position: relative; display: flex; align-items: center; flex: none; }\n.count { font-size: var(--fs-ui); color: var(--text-muted); }\n/* Rename/delete `IconBar` — absolutely positioned immediately left of the count (`right: 100%` of\n   the trail), so revealing it moves neither the title nor the count. At rest it is invisible and\n   non-interactive; hovering ANYWHERE on the column (not just the thin header strip) or focusing\n   inside the header fades it in. The column carries `data-hover`, the same hover set from\n   pointerenter/leave in KanbanView.tsx, so a story's `userEvent.hover` (a synthetic event CSS\n   `:hover` never sees) reveals it too. Only opacity/pointer-events transition — layout never\n   moves. While THIS column is renaming, the `<Show>` around the bar drops it from the DOM. */\n.actions {\n  position: absolute;\n  right: 100%;\n  top: 50%;\n  transform: translateY(-50%);\n  margin-right: var(--sp-4);\n  opacity: 0;\n  pointer-events: none;\n  transition: opacity var(--dur) var(--ease);\n}\n[data-kbcol]:hover .actions,\n[data-kbcol][data-hover] .actions,\n.header:focus-within .actions {\n  opacity: 1;\n  pointer-events: auto;\n}\n"
const OLD_KANBAN_COLUMN_CSS = "/* ---- KanbanColumn ---- */\n/* No box: no background fill, no border, no radius on a column (Acceptance 1). Adjacent\n   columns are divided by one hairline vertical rule instead — `.kanbanColumnLast` (the last\n   REAL column, set from the `<For>` index in KanbanView.tsx, not a CSS :last-child — the\n   add-column ghost and the trailing drop-gap placeholder are later DOM siblings so a\n   structural selector would land on the wrong element) drops it.\n   `position: relative` is the containing block for the `ui/DropCue` laid over the lane. */\n.kanbanColumn {\n  position: relative;\n  display: flex;\n  flex-direction: column;\n  min-width: var(--kanban-col-min, 248px);\n  max-width: var(--kanban-col-max, 288px);\n  max-height: 100%;\n  flex: 1;\n  padding: 0;\n  background: none;\n  border: none;\n  border-right: 1px solid var(--border-soft);\n  border-radius: var(--r-0);\n  overflow: hidden;\n  transition: background var(--dur) var(--ease);\n}\n.kanbanColumnLast { border-right: none; }\n/* \"A card (or another column) is over this lane\" is `ui/DropCue` laid over it by KanbanColumn.tsx —\n   the same dashed `--rule-drop` ring and wash every drop host in the app draws; this file no longer\n   paints a second recipe for it. The cue hugs the lane's own edge (`inset: 0`) — DropCue's default\n   inset would run its ring through the header's dot and title, which sit inside the lane's gutter. */\n.kanbanDropCue.kanbanDropCue { inset: 0; }\n/* Fills whatever's left of the column below its (non-shrinking) header and scrolls its OWN\n   cards when the column is taller than the board — the header above stays put (it's a separate,\n   non-scrolling flex sibling, not `position: sticky`, so there's no double-scroll to coordinate). */\n.kanbanCards { display: flex; flex-direction: column; padding: var(--sp-3) var(--sp-5) var(--sp-5); gap: var(--sp-3); flex: 1; min-height: 0; overflow-y: auto; }\n/* Kanban's own card padding (Acceptance 5), passed to <CardFrame class=…> in KanbanView.tsx\n   instead of CardBodyInner's — CardBodyInner's own sp-5/sp-5 padding is CardsView's register,\n   not kanban's, and stacking both would double it. KanbanCard's own root (`.kbCardFace`) already\n   owns its internal title-to-meta rhythm, so nothing here duplicates CardBodyInner's `gap`. */\n.kanbanCardPad { padding: var(--sp-3) var(--sp-5); }\n/* Cards (and the drop-gap placeholders / \"add card\" affordance) must keep their natural height.\n   `.kanbanCards` is a COLUMN flex container, so its children default to `flex-shrink: 1` — without\n   this they compress to fit the now height-capped column instead of overflowing it, which both\n   clips every card's text AND means `scrollHeight === clientHeight`, so the column never grows a\n   scrollbar at all. Measured before this rule: a card rendered 79px tall in a short column was\n   crushed to 14px (content clipped) in a 28-card one, with no way to scroll to the rest. */\n.kanbanCards > * { flex: none; }\n/* The drag/drop/hover look of a card itself is CardFrame's own (`draggable`/`dropTarget`\n   props) — this file no longer reaches into a `.card`/`.taskCard` class it doesn't own. */\n\n/* Drop placeholder — collapsed by default, expands to the DRAGGED card's height (via --kb-drag-h)\n   when a card hovers this column. Spacing comes purely from the column's flex `gap` (plus the\n   column's top padding), so the placeholder sits with the same margins as a real card in any\n   slot — including the very top. A negative margin-TOP cancels the gap while collapsed so an\n   inactive placeholder adds no space between cards. It is the top margin, not the bottom, on\n   purpose: a column always ends in a collapsed placeholder (the trailing drop slot), and on a\n   read-only board (no add-card button after it) that placeholder is the LAST child. A negative\n   margin-bottom there shrank the list's layout height below the placeholder's own border box, so\n   `.kanbanCards` measured scrollHeight 200 vs clientHeight 193 on a two-card board and painted a\n   scrollbar with nothing to scroll (round-2 item 8). A negative margin-top pulls the box up into\n   the space already laid out, so it never pokes past the end — and overflow toward the top is\n   never scrollable. Spacing between cards is identical either way.\n   The slot's outline is `--rule-drop` — the one drop-outline recipe — drawn as an OUTLINE, which\n   takes no layout space: the box is exactly the flex gap net of its negative margin when collapsed,\n   so there is no border to compensate for and no phantom pixel of scroll. It fades in by colour\n   (transparent -> accent), not by opacity.\n   Acceptance: \"Kanban card enter/leave does not animate height/margin-bottom\" — those two flip\n   instantly (a card's own layout, not this component's); only the outline colour eases. */\n.kanbanPlaceholder {\n  height: 0;\n  margin-top: calc(-1 * var(--sp-3));\n  outline: var(--rule-drop);\n  outline-color: transparent;\n  border-radius: var(--r-0);\n  pointer-events: none;\n  transition: outline-color var(--dur) var(--ease);\n}\n.kanbanPlaceholderActive {\n  height: var(--kb-drag-h, 46px);\n  margin-top: 0;\n  outline-color: var(--accent);\n}\n\n/* The column being dragged: the pressed fill (`--state-active-bg`), never a dimmed lane — opacity\n   is not a state cue. */\n.kanbanColDragging { background: var(--state-active-bg); }\n/* Add-card affordance — an IconButton (bare \"+\"); this file only places it. It sits in normal flow\n   right after the cards (the trailing placeholder above it, both plain `.kanbanCards` flex\n   children), so its spacing off the last card is the same `--sp-3` flex `gap` every card uses —\n   never pinned to the column's bottom edge. The look (colour/hover) is Button's own. */\n.kbAddBtn { align-self: flex-start; }\n/* The composer is `ui/TextInput`'s own underline field — the chrome every other field in the app\n   wears. This file adds only what a card's lane needs: a text caret + real text selection back (a\n   dragged card sets user-select:none via CardFrame's `draggable` variant), full lane width, no\n   resize grip. */\n.kbComposer {\n  cursor: text; user-select: text; -webkit-user-select: text;\n  width: 100%; box-sizing: border-box; resize: none;\n}\n"
const OLD_TASK_STATUS_MENU_TSX = "// Shared task-status right-click menu: the option set + an imperative opener, used by both\n// the cards view (BodyCard) and the note editor (livePreview's CodeMirror checkbox widget).\n// `char` is the box char written between the brackets; the CURRENT status is filtered out so\n// the menu only ever offers the OTHER modes (per the spec).\nimport { ContextMenu, type MenuItem } from './ui/ContextMenu'\nimport { mountModal } from './ui/mountModal'\n\nexport interface TaskStatusOption {\n    char: string\n    label: string\n    icon: string\n}\n\nexport const TASK_STATUS_OPTIONS: TaskStatusOption[] = [\n    { char: ' ', label: 'To do', icon: 'Square' },\n    { char: '/', label: 'In progress', icon: 'SquareSlash' },\n    { char: 'x', label: 'Done', icon: 'SquareCheck' },\n    { char: '-', label: 'Cancelled', icon: 'SquareX' },\n]\n\n/** True if option `optChar` is the task's current status (so it should be hidden from the menu).\n *  Folds the case/alias variants: `x`/`X` (done), `/`/`\\` (in progress). */\nexport function isCurrentStatus(optChar: string, cur: string): boolean {\n    if (optChar === 'x') return cur === 'x' || cur === 'X'\n    if (optChar === '/') return cur === '/' || cur === '\\\\'\n    return optChar === cur\n}\n\n/** The menu items for a task whose current box char is `cur`, each invoking `onPick(char)`. */\nexport function taskStatusItems(\n    cur: string,\n    onPick: (char: string) => void,\n): MenuItem[] {\n    return TASK_STATUS_OPTIONS.filter(o => !isCurrentStatus(o.char, cur)).map(\n        o => ({\n            label: o.label,\n            icon: o.icon,\n            onSelect: () => onPick(o.char),\n        }),\n    )\n}\n\n/**\n * Imperatively mount the shared <ContextMenu> at (x, y) for picking a task status — for callers\n * OUTSIDE Solid's reactive tree (the CodeMirror editor). Solid components inside the tree\n * (BodyCard) render <ContextMenu> directly instead. Self-disposing: closes on pick, Escape, or\n * outside-click, then removes its host node.\n */\nexport function openTaskStatusMenu(\n    x: number,\n    y: number,\n    cur: string,\n    onPick: (char: string) => void,\n): void {\n    mountModal(close => (\n        <ContextMenu\n            x={x}\n            y={y}\n            items={taskStatusItems(cur, onPick)}\n            onClose={close}\n        />\n    ))\n}\n"

function shapeManifest(extra = {}) {
    const gov = parseGovernance('---\n' + SHAPE_YAML + '---\n')
    return withDefaults({ framework: 'solid', source: ['app/src'], ...gov, ...extra })
}
const shapeFindings = (check, files) => runChecks(shapeManifest(), files).filter(f => f.check === check)

describe('shape rules', () => {
    test('the shape block parses into one rule per entry', () => {
        assert.deepEqual(shapeManifest().shape.map(r => r.name), ['typedGridBox', 'bracketCheckbox'])
    })
    test('the old kanban column header underline is flagged', () => {
        const f = shapeFindings('shapeStyle', [{ path: 'app/src/bases/KanbanColumnHeader.module.css', content: OLD_KANBAN_COLUMN_HEADER_CSS }])
        assert.equal(f.length, 1)
        assert.match(f[0].message, /typedGridBox: `border-bottom: 1px solid/)
    })
    test('the old kanban column rule is flagged, but not border: none, outline: none or the drop cue', () => {
        const f = shapeFindings('shapeStyle', [{ path: 'app/src/bases/KanbanColumn.module.css', content: OLD_KANBAN_COLUMN_CSS }])
        assert.equal(f.length, 1)
        assert.match(f[0].message, /border-right: 1px solid var\(--border-soft\)/)
    })
    test('the old task status menu icons are flagged, one per status', () => {
        const f = shapeFindings('shapeSource', [{ path: 'app/src/taskStatusMenu.tsx', content: OLD_TASK_STATUS_MENU_TSX }])
        assert.deepEqual(f.map(x => x.line), [15, 16, 17, 18])
        assert.match(f[2].message, /bracketCheckbox: `'SquareCheck'`/)
    })
    test('JSX attribute form icon="Square" is flagged too', () => {
        const f = shapeFindings('shapeSource', [{ path: 'app/src/chat/Bar.tsx', content: '<IconButton icon="Square" />' }])
        assert.equal(f.length, 1)
    })
    test('new shape: a typed-edge overlay with no border and a menu with bracket glyph prefixes produce none', () => {
        const css = '.overlay { position: absolute; inset: 0; pointer-events: none; border: none; outline: 0; border-radius: var(--r-0); }\n.drop { outline: var(--rule-drop); outline-color: transparent; }\n.x { box-sizing: border-box; border-color: var(--accent); }'
        const tsx = "export const items = [{ label: 'To do', prefix: '[ ]' }, { label: 'Done', prefix: '[x]' }, { label: 'Stop', icon: 'SquareTerminal' }, { icon: 'SquareKanban' }]"
        assert.equal(shapeFindings('shapeStyle', [{ path: 'app/src/bases/KanbanCard.module.css', content: css }]).length, 0)
        assert.equal(shapeFindings('shapeSource', [{ path: 'app/src/taskStatusMenu.tsx', content: tsx }]).length, 0)
    })
    test('files outside a rule\'s globs and excluded files are not scanned', () => {
        const css = '.a { border: 1px solid var(--rule); }'
        assert.equal(shapeFindings('shapeStyle', [{ path: 'app/src/bases/CardFrame.module.css', content: css }]).length, 0)
        assert.equal(shapeFindings('shapeSource', [
            { path: 'app/src/icons/iconNames.ts', content: "export const N = ['Square', 'SquareCheck']" },
            { path: 'app/src/icons/Icon.stories.tsx', content: "<Labeled value=\"Square\" />" },
        ]).length, 0)
    })
    test('a pattern inside a comment is not a finding', () => {
        const css = '/* was border: 1px solid red; */\n.a { color: var(--fg); }'
        const tsx = "// icon: 'SquareCheck' used to live here\nexport default 1"
        assert.equal(shapeFindings('shapeStyle', [{ path: 'app/src/bases/KanbanCard.module.css', content: css }]).length, 0)
        assert.equal(shapeFindings('shapeSource', [{ path: 'app/src/a.ts', content: tsx }]).length, 0)
    })
    test('design-system-ignore exempts a shape finding when it has a reason, and only then', () => {
        const ok = '/* design-system-ignore shapeStyle: the drop cue is not a grid box */\n.a { border: 1px solid var(--rule); }'
        const bare = '/* design-system-ignore shapeStyle */\n.a { border: 1px solid var(--rule); }'
        const p = 'app/src/bases/KanbanCard.module.css'
        assert.equal(shapeFindings('shapeStyle', [{ path: p, content: ok }]).length, 0)
        assert.equal(shapeFindings('shapeStyle', [{ path: p, content: bare }]).length, 1)
        assert.equal(shapeFindings('ignoreReason', [{ path: p, content: bare }]).length, 1)
        const src = "// design-system-ignore shapeSource: a stop button, not a task status\nconst i = 'Square'"
        assert.equal(shapeFindings('shapeSource', [{ path: 'app/src/a.ts', content: src }]).length, 0)
    })
    test('both ids are known error checks, and checks: { shapeStyle: false } turns one off', () => {
        for (const id of ['shapeStyle', 'shapeSource']) {
            assert.ok(CHECK_NAMES.includes(id))
            assert.equal(CHECK_SEVERITY[id], 'error')
        }
        const m = shapeManifest({ checks: { shapeStyle: false } })
        const f = runChecks(m, [{ path: 'app/src/bases/KanbanCard.module.css', content: '.a { border: 1px solid var(--r); }' }])
        assert.equal(f.filter(x => x.check === 'shapeStyle').length, 0)
    })
    test('a rule with no pattern or a bad regex throws a clear error; no shape block means no rules', () => {
        assert.throws(() => withDefaults({ shape: { r: { files: ['a'] } } }), /needs `files` and `pattern`/)
        assert.throws(() => withDefaults({ shape: { r: { files: ['a'], pattern: '(' } } }), /not a valid regex/)
        assert.deepEqual(withDefaults({}).shape, [])
    })
    test('withDefaults is idempotent on a shape (the audit path applies it twice)', () => {
        const once = shapeManifest()
        assert.equal(withDefaults(once).shape.length, 2)
    })
})
