#!/usr/bin/env node
// Print the design-system governance manifest for a repo, or propose one via --detect.
//
// Usage: node manifest.mjs [--root <dir>] [--detect] [--json]
//   --root <dir>   repo root to read/inspect (default: cwd)
//   --detect       don't read DESIGN.md — inspect the repo and PROPOSE a governance block
//   --json         print JSON instead of YAML

import { readFileSync, existsSync, readdirSync, statSync, realpathSync } from 'node:fs'
import { join, extname, basename, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseGovernance, withDefaults } from './checks.mjs'

const IGNORE_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'target', '.claude'])

function printHelp() {
    console.log('usage: node manifest.mjs [--root <dir>] [--detect] [--json]')
    console.log('print the parsed+defaulted governance block from DESIGN.md, or propose one with --detect')
}

export function parseArgs(argv) {
    const args = { root: process.cwd(), detect: false, json: false }
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i]
        if (a === '--root') args.root = resolve(argv[++i])
        else if (a === '--detect') args.detect = true
        else if (a === '--json') args.json = true
        else if (a === '--help' || a === '-h') args.help = true
        else throw new Error(`unknown argument: ${a}`)
    }
    return args
}

// ---------------------------------------------------------------------------
// Loading a governance block from a DESIGN.md OR a bare governance-only YAML file
// ---------------------------------------------------------------------------

export function loadGovernanceFromText(text) {
    const gov = parseGovernance(text)
    if (gov !== null) return gov
    // Not a DESIGN.md with real frontmatter fences — try treating the whole file as the body
    // of a `governance:` YAML document (a bare `<root>.yaml` manifest, per audit.mjs --manifest).
    return parseGovernance(`---\n${text}\n---\n`)
}

// ---------------------------------------------------------------------------
// Walk
// ---------------------------------------------------------------------------

// portable relative-posix-path walk (no node:path/posix needed on the fs side)
function walkRepo(root) {
    const files = []
    const stack = [root]
    while (stack.length) {
        const dir = stack.pop()
        let entries
        try {
            entries = readdirSync(dir, { withFileTypes: true })
        } catch {
            continue
        }
        for (const entry of entries) {
            if (IGNORE_DIRS.has(entry.name)) continue
            const full = join(dir, entry.name)
            if (entry.isDirectory()) stack.push(full)
            else if (entry.isFile()) files.push(relative(root, full).replace(/\\/g, '/'))
        }
    }
    return files
}

// ---------------------------------------------------------------------------
// Detection
// ---------------------------------------------------------------------------

function detectFramework(root) {
    const pkgPaths = [join(root, 'package.json')]
    try {
        const rootPkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
        for (const ws of rootPkg.workspaces || []) {
            const wsDir = ws.replace(/\/\*$/, '')
            const p = join(root, wsDir, 'package.json')
            if (existsSync(p)) pkgPaths.push(p)
        }
    } catch {
        // no root package.json — fall through with nothing extra
    }
    const deps = {}
    for (const p of pkgPaths) {
        try {
            const pkg = JSON.parse(readFileSync(p, 'utf8'))
            Object.assign(deps, pkg.dependencies, pkg.devDependencies)
        } catch {
            // unreadable/missing — skip
        }
    }
    if (deps['solid-js']) return 'solid'
    if (deps['react'] || deps['react-dom']) return 'react'
    if (deps['vue']) return 'vue'
    if (deps['svelte']) return 'svelte'
    return 'other'
}

function detectSourceRoots(root) {
    const roots = new Set()
    try {
        const rootPkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
        for (const ws of rootPkg.workspaces || []) {
            const wsDir = ws.replace(/\/\*$/, '')
            const srcDir = join(root, wsDir, 'src')
            if (existsSync(srcDir) && statSync(srcDir).isDirectory()) {
                roots.add(`${wsDir}/src`)
            }
        }
    } catch {
        // no workspaces — fall back to a top-level src/
    }
    if (roots.size === 0 && existsSync(join(root, 'src'))) roots.add('src')
    return [...roots].sort()
}

function detectTokensFiles(root, files) {
    return files.filter(f => /^tokens\.[a-zA-Z0-9]+$/.test(basename(f))).sort()
}

function detectGlobal(root, files) {
    const globals = new Set()
    const styleDirs = new Set()
    for (const f of files) {
        const parts = f.split('/')
        for (let i = 0; i < parts.length - 1; i++) {
            if (parts[i] === 'styles') styleDirs.add(parts.slice(0, i + 1).join('/'))
        }
    }
    for (const d of styleDirs) globals.add(`${d}/**`)
    for (const f of files) {
        if (['App.css', 'globals.css', 'index.css'].includes(basename(f))) globals.add(f)
    }
    return [...globals].sort()
}

function detectPrimitivesDir(root, sourceRoots, files) {
    const candidates = ['ui', 'primitives', 'components/ui']
    for (const cand of candidates) {
        for (const src of sourceRoots) {
            const dir = `${src}/${cand}`
            if (files.some(f => f.startsWith(dir + '/'))) return dir
        }
    }
    return ''
}

function detectPrimitivesElements(primitivesDir, files) {
    if (!primitivesDir) return null
    const names = new Set(files
        .filter(f => f.startsWith(primitivesDir + '/') && f.slice(primitivesDir.length + 1).indexOf('/') === -1)
        .map(f => basename(f)))
    const elements = {}
    if (names.has('Text.tsx')) { elements.p = 'Text'; elements.span = 'Text' }
    if (names.has('Heading.tsx')) for (const h of ['h1', 'h2', 'h3', 'h4', 'h5', 'h6']) elements[h] = 'Heading'
    if (names.has('Button.tsx')) elements.button = 'Button'
    if (names.has('Field.tsx') || names.has('Input.tsx')) {
        const name = names.has('Field.tsx') ? 'Field' : 'Input'
        elements.input = name; elements.textarea = name; elements.select = name
    }
    if (names.has('Label.tsx')) elements.label = 'Label'
    return Object.keys(elements).length ? elements : null
}

function detectStoriesSibling(files) {
    const storyFiles = files.filter(f => /\.stories\.[a-zA-Z]+$/.test(f))
    if (storyFiles.length === 0) return null
    const ext = extname(storyFiles[0]).slice(1) // e.g. tsx
    return `{name}.stories.${ext}`
}

export function detectGovernance(root) {
    const files = walkRepo(root)
    const framework = detectFramework(root)
    const source = detectSourceRoots(root)
    const tokensFiles = detectTokensFiles(root, files)
    const global = detectGlobal(root, files)
    const primitivesDir = detectPrimitivesDir(root, source, files)
    const primitivesElements = detectPrimitivesElements(primitivesDir, files)
    const storiesSibling = detectStoriesSibling(files)

    const gov = { framework, source }
    gov.components = { match: '**/[A-Z]*.tsx', exclude: ['**/*.stories.tsx', '**/*.test.tsx', '**/_*'] }
    gov.stylesheets = { match: '**/*.module.css', importersExempt: ['**/*.stories.*', '**/*.test.*', '**/_*'] }
    gov.tokens = { files: tokensFiles, use: 'var(--' }
    gov.global = global
    gov.primitives = { dir: primitivesDir, elements: primitivesElements || undefined }
    gov.stories = { sibling: storiesSibling || '{name}.stories.tsx', exempt: [] }
    gov.checks = {}
    return gov
}

// ---------------------------------------------------------------------------
// YAML / JSON printing
// ---------------------------------------------------------------------------

function yamlScalar(v) {
    if (typeof v === 'boolean' || typeof v === 'number') return String(v)
    const s = String(v)
    // bare only when it is a plain word/path; anything else (globs starting with *,
    // values with : # , [ ] { } & ! | > % @ or surrounding space) is quoted so the block
    // is valid for both the subset parser and a real YAML parser
    if (/^[A-Za-z0-9_./-]+$/.test(s) && !/^(true|false|null|~)$/i.test(s) && !/^-?\d/.test(s)) return s
    return JSON.stringify(s)
}

function isScalarArray(v) {
    return Array.isArray(v) && v.every(x => x === null || typeof x !== 'object')
}

export function toYaml(value, indent = 0) {
    const pad = '    '.repeat(indent)
    if (value === null || value === undefined) return ''
    if (Array.isArray(value)) {
        if (value.length === 0) return `${pad}[]`
        if (isScalarArray(value)) return `${pad}[${value.map(yamlScalar).join(', ')}]`
        return value.map(v => `${pad}- ${yamlScalar(v)}`).join('\n')
    }
    if (typeof value === 'object') {
        const keys = Object.keys(value).filter(k => value[k] !== undefined)
        if (keys.length === 0) return `${pad}{}`
        return keys.map(k => {
            const v = value[k]
            if (Array.isArray(v)) {
                if (v.length === 0) return `${pad}${k}: []`
                if (isScalarArray(v)) return `${pad}${k}: [${v.map(yamlScalar).join(', ')}]`
                return `${pad}${k}:\n${toYaml(v, indent + 1)}`
            }
            if (v && typeof v === 'object') {
                if (Object.keys(v).length === 0) return `${pad}${k}: {}`
                return `${pad}${k}:\n${toYaml(v, indent + 1)}`
            }
            return `${pad}${k}: ${yamlScalar(v)}`
        }).join('\n')
    }
    return `${pad}${yamlScalar(value)}`
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function main() {
    const args = parseArgs(process.argv.slice(2))
    if (args.help) { printHelp(); process.exit(0) }
    const root = args.root

    if (args.detect) {
        const proposed = detectGovernance(root)
        if (args.json) console.log(JSON.stringify(proposed, null, 2))
        else console.log(`governance:\n${toYaml(proposed, 1)}`)
        return
    }

    const designPath = join(root, 'DESIGN.md')
    if (!existsSync(designPath)) {
        console.error(`no DESIGN.md at ${designPath} — run with --detect to propose a governance block, or write DESIGN.md first`)
        process.exit(2)
    }
    const gov = parseGovernance(readFileSync(designPath, 'utf8'))
    if (gov === null) {
        console.error(`${designPath} has no governance: block in its frontmatter — run with --detect to propose one`)
        process.exit(2)
    }
    const defaulted = withDefaults(gov)
    if (args.json) console.log(JSON.stringify(defaulted, null, 2))
    else console.log(`governance:\n${toYaml(defaulted, 1)}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) main()
