#!/usr/bin/env node
// Load one page (a Storybook iframe URL) in headless Firefox, print a JSON measurement and save
// a screenshot: the Firefox half of "measure spacing in Chrome and Firefox" (constraints.md).
//
//   node ~/.claude/skills/design-system/scripts/ff-probe.mjs <url> [--wait <selector>]
//        [--js '<expression>'] [--shot <png>] [--width 800] [--height 600] [--scale 2]
//
// --wait waits for the FIRST element the selector matches to be visible, so scope it to the story:
//   --wait '#storybook-root button', never a bare `button` (Storybook's hidden controls match first).
// --js is evaluated in the page and must return something JSON-serialisable, e.g.
//   --js '[...document.querySelectorAll("[data-x]")].map(e => e.getBoundingClientRect().top)'
// Playwright and its Firefox live in ~/.cache/design-system-firefox, installed on first run.
import { execSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { join } from 'node:path'

const dir = join(homedir(), '.cache', 'design-system-firefox')
if (!existsSync(join(dir, 'node_modules', 'playwright'))) {
    mkdirSync(dir, { recursive: true })
    if (!existsSync(join(dir, 'package.json')))
        writeFileSync(join(dir, 'package.json'), '{ "name": "design-system-firefox", "private": true }\n')
    console.error('ff-probe: installing playwright + firefox into ' + dir)
    execSync('bun add playwright && bunx playwright install firefox', { cwd: dir, stdio: 'inherit' })
}
const { firefox } = createRequire(join(dir, 'package.json'))('playwright')

const args = process.argv.slice(2)
const url = args.find(a => !a.startsWith('--') && !args[args.indexOf(a) - 1]?.startsWith('--'))
const opt = k => {
    const i = args.indexOf('--' + k)
    return i >= 0 ? args[i + 1] : undefined
}
if (!url) {
    console.error('usage: ff-probe.mjs <url> [--wait "#storybook-root <selector>"] [--js <expr>] [--shot <png>] [--width n] [--height n] [--scale n]')
    process.exit(2)
}

const browser = await firefox.launch({ headless: true })
try {
    const page = await browser.newPage({
        deviceScaleFactor: Number(opt('scale') ?? 2),
        viewport: { width: Number(opt('width') ?? 800), height: Number(opt('height') ?? 600) },
    })
    await page.goto(url)
    if (opt('wait')) await page.waitForSelector(opt('wait'), { timeout: 20000 })
    await page.evaluate(() => document.fonts.ready)
    const result = opt('js') ? await page.evaluate(`(${opt('js')})`) : null
    if (opt('shot')) await page.screenshot({ path: opt('shot') })
    console.log(JSON.stringify({ engine: 'firefox', url, result, shot: opt('shot') ?? null }))
} finally {
    await browser.close()
}
