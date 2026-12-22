#!/usr/bin/env node
// Audit a repo for design-system adherence and print a findings report.
//
// Usage: node audit.mjs [--root <dir>] [--manifest <path>] [--target <subpath>] [--json] [--out <file>]
//   --root <dir>       repo root to scan (default: cwd)
//   --manifest <path>  a DESIGN.md (or bare governance YAML) to load instead of <root>/DESIGN.md
//   --target <subpath> only report findings under this repo-relative subpath
//   --json             print { manifest, summary, findings } instead of markdown
//   --out <file>       also write the JSON result to this file, regardless of print mode
//
// Exit code: 1 if any findings are reported, 0 if clean.

import { readFileSync, existsSync, readdirSync, writeFileSync, statSync, realpathSync } from 'node:fs'
import { join, extname, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { runChecks, withDefaults, CHECK_NAMES } from './checks.mjs'
import { loadGovernanceFromText, detectGovernance } from './manifest.mjs'

const IGNORE_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'target', '.claude'])
const READ_EXTS = new Set(['.ts', '.tsx', '.js', '.jsx', '.vue', '.svelte', '.astro', '.css', '.scss'])
const MAX_FILE_BYTES = 2 * 1024 * 1024

function printHelp() {
    console.log('usage: node audit.mjs [--root <dir>] [--manifest <path>] [--target <subpath>] [--json] [--out <file>]')
    console.log('audits a repo for design-system adherence and prints a findings report (exit 1 if any)')
}

export function parseArgs(argv) {
    const args = { root: process.cwd() }
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i]
        if (a === '--root') args.root = resolve(argv[++i])
        else if (a === '--manifest') args.manifest = argv[++i]
        else if (a === '--target') args.target = argv[++i]
        else if (a === '--json') args.json = true
        else if (a === '--out') args.out = argv[++i]
        else if (a === '--help' || a === '-h') args.help = true
        else throw new Error(`unknown argument: ${a}`)
    }
    return args
}

function walkFiles(root, subdir) {
    const files = []
    const start = join(root, subdir)
    const stack = [start]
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
            if (entry.isDirectory()) {
                stack.push(full)
            } else if (entry.isFile() && READ_EXTS.has(extname(entry.name))) {
                files.push(relative(root, full).replace(/\\/g, '/'))
            }
        }
    }
    return files
}

function collectFiles(root, sourceRoots) {
    const seen = new Set()
    const files = []
    for (const src of sourceRoots) {
        for (const relPath of walkFiles(root, src)) {
            if (seen.has(relPath)) continue
            seen.add(relPath)
            const full = join(root, relPath)
            try {
                if (statSync(full).size > MAX_FILE_BYTES) continue
                files.push({ path: relPath, content: readFileSync(full, 'utf8') })
            } catch {
                // unreadable — skip
            }
        }
    }
    return files
}

// ---------------------------------------------------------------------------
// Manifest resolution — --manifest, else <root>/DESIGN.md, else detect (with a warning)
// ---------------------------------------------------------------------------

function resolveManifest(root, manifestArg) {
    let source = null
    let text = null
    if (manifestArg) {
        if (existsSync(manifestArg)) {
            source = manifestArg
            text = readFileSync(manifestArg, 'utf8')
        }
    } else {
        const designPath = join(root, 'DESIGN.md')
        if (existsSync(designPath)) {
            source = designPath
            text = readFileSync(designPath, 'utf8')
        }
    }
    let gov = text ? loadGovernanceFromText(text) : null
    let usedDetection = false
    if (!gov) {
        gov = detectGovernance(root)
        usedDetection = true
    }
    return { manifest: withDefaults(gov), source, usedDetection }
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

function summarize(findings) {
    const summary = {}
    for (const name of CHECK_NAMES) summary[name] = 0
    for (const f of findings) summary[f.check] = (summary[f.check] || 0) + 1
    return summary
}

function toMarkdown(root, source, usedDetection, findings, summary, filesScanned) {
    const lines = []
    lines.push(`# design-system audit — ${root}`)
    lines.push('')
    lines.push(`manifest: ${usedDetection ? 'DETECTED (unreviewed)' : source || '(none — defaults only)'}`)
    lines.push(`files scanned: ${filesScanned}`)
    lines.push('')
    lines.push('| check | count |')
    lines.push('|---|---|')
    for (const name of CHECK_NAMES) lines.push(`| ${name} | ${summary[name]} |`)
    lines.push('')
    for (const name of CHECK_NAMES) {
        const items = findings.filter(f => f.check === name)
        if (items.length === 0) continue
        lines.push(`## ${name} (${items.length})`)
        for (const f of items.slice(0, 40)) {
            lines.push(`- ${f.path}:${f.line} — ${f.message} → ${f.suggestion}`)
        }
        if (items.length > 40) lines.push(`… and ${items.length - 40} more`)
        lines.push('')
    }
    return lines.join('\n')
}

// ---------------------------------------------------------------------------
// Reusable entry point (also used by run-gate.mjs)
// ---------------------------------------------------------------------------

export function runAudit({ root, manifestPath, target } = {}) {
    const resolvedRoot = root || process.cwd()
    const { manifest, source, usedDetection } = resolveManifest(resolvedRoot, manifestPath)
    const files = collectFiles(resolvedRoot, manifest.source)
    let findings = runChecks(manifest, files)
    if (target) {
        const t = target.replace(/\/$/, '')
        findings = findings.filter(f => f.path === t || f.path.startsWith(t + '/'))
    }
    const summary = summarize(findings)
    return { manifest, source, usedDetection, filesScanned: files.length, findings, summary }
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function main() {
    const args = parseArgs(process.argv.slice(2))
    if (args.help) { printHelp(); process.exit(0) }
    const root = args.root

    const result = runAudit({ root, manifestPath: args.manifest, target: args.target })
    if (result.filesScanned === 0) {
        console.error(`⚠ scanned 0 files under ${root} — the manifest's source roots match nothing, so a clean result here is meaningless`)
    }
    if (result.usedDetection) {
        console.error(`⚠ no governance: block found — using a DETECTED, UNREVIEWED manifest. Run 'node manifest.mjs --root ${root} --detect' and save the result into DESIGN.md for a real audit.`)
    }

    if (args.out) {
        writeFileSync(args.out, JSON.stringify({ manifest: result.manifest, filesScanned: result.filesScanned, summary: result.summary, findings: result.findings }, null, 2))
    }

    if (args.json) {
        console.log(JSON.stringify({ manifest: result.manifest, filesScanned: result.filesScanned, summary: result.summary, findings: result.findings }, null, 2))
    } else {
        console.log(toMarkdown(root, result.source, result.usedDetection, result.findings, result.summary, result.filesScanned))
    }

    process.exit(result.findings.length > 0 ? 1 : 0)
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) main()
