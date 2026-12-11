// Render one pull's facts + Bro's verdict into a one-page PDF (and HTML).
//
//   node render.mjs <facts.json> <verdict.json> [out.pdf]
//
// Needs Playwright with Chromium (`npm i -D playwright && npx playwright install chromium`
// if you want to render locally; Claude can also render it for you).
import {readFileSync, writeFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {buildHtml} from './template.mjs'

const [factsPath, verdictPath, outArg] = process.argv.slice(2)
if (!factsPath || !verdictPath) {
	console.error('Usage: node render.mjs <facts.json> <verdict.json> [out.pdf]')
	process.exit(2)
}
const facts = JSON.parse(readFileSync(factsPath, 'utf8'))
const verdict = JSON.parse(readFileSync(verdictPath, 'utf8'))
const outPdf = outArg ?? factsPath.replace(/\.json$/, '.pdf')
const html = buildHtml(facts, verdict)
writeFileSync(outPdf.replace(/\.pdf$/, '.html'), html)

const require = createRequire(import.meta.url)
const {chromium} = require('playwright')
const browser = await chromium.launch()
const page = await browser.newPage()
await page.setContent(html, {waitUntil: 'networkidle'})
await page.pdf({path: outPdf, format: 'Letter', printBackground: true, margin: {top: '0', bottom: '0', left: '0', right: '0'}})
const overflow = await page.evaluate(() => [...document.querySelectorAll(".page")].filter(el => el.scrollHeight > el.clientHeight + 2).length)
await browser.close()
console.log(`Wrote ${outPdf}${overflow ? ` (warning: ${overflow} page(s) overflow, trim the verdict)` : ''}`)
