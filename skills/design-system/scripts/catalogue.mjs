#!/usr/bin/env node
// Print a repo's component catalogue: what design/catalogue.md holds, built now from the source.
//   node catalogue.mjs [--root <repo>] [--dir <components dir>]
// The folder is the manifest's `primitives.dir` unless --dir names one. To write the committed file,
// run the gate with --catalogue.
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseGovernance, withDefaults } from './checks.mjs'
import { catalogue } from './lib/catalogue.mjs'

const argv = process.argv.slice(2)
const arg = n => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : undefined)
if (argv.includes('--help')) {
    console.log('node catalogue.mjs [--root <repo>] [--dir <components dir>]')
    process.exit(0)
}
const root = resolve(arg('root') ?? '.')
let dir = arg('dir')
if (!dir) {
    const design = join(root, 'DESIGN.md')
    const gov = existsSync(design) ? parseGovernance(readFileSync(design, 'utf8')) : null
    dir = gov ? withDefaults(gov).primitives.dir : ''
}
const text = dir ? catalogue(root, dir) : null
if (!text) {
    console.error(`catalogue: no components found (${dir ? join(root, dir) : 'no primitives.dir in DESIGN.md; pass --dir'})`)
    process.exit(1)
}
process.stdout.write(text)
