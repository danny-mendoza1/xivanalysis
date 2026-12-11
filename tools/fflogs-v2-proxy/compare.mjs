// Guard rail: fetch the same PUBLIC report through the real v1 API and through
// this proxy, then report every difference. Run with the proxy already running.
//
//   node compare.mjs <reportCode> [fightId]
//
// V1_BASE defaults to the xivanalysis.com v1 proxy that xivanalysis uses.
import {mkdirSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {ROOT, config} from './config.mjs'
import {diffValues, summarizeEventDiff} from './diff.mjs'

const V1_BASE = process.env.V1_BASE ?? 'https://xivanalysis.com/proxy/fflogs/'
const PROXY_BASE = process.env.PROXY_BASE ?? `http://localhost:${config.port}/`

const [code, fightArg] = process.argv.slice(2)
if (!code) {
	console.error('Usage: node compare.mjs <publicReportCode> [fightId]')
	process.exit(2)
}

async function get(base, path, params) {
	const url = new URL(path, base)
	for (const [key, value] of Object.entries(params)) { url.searchParams.set(key, String(value)) }
	const response = await fetch(url)
	if (!response.ok) { throw new Error(`${url} -> HTTP ${response.status}: ${await response.text()}`) }
	return response.json()
}

async function getAllEvents(base, fight) {
	const events = []
	let start = fight.start_time
	for (;;) {
		const page = await get(base, `report/events/${code}`, {start, end: fight.end_time, translate: true})
		events.push(...page.events)
		if (!page.nextPageTimestamp || page.events.length === 0) { break }
		start = page.nextPageTimestamp
	}
	return events
}

const outDir = join(ROOT, 'compare-output')
mkdirSync(outDir, {recursive: true})

const [v1Fights, proxyFights] = await Promise.all([
	get(V1_BASE, `report/fights/${code}`, {translate: true}),
	get(PROXY_BASE, `report/fights/${code}`, {translate: true}),
])
writeFileSync(join(outDir, 'fights.v1.json'), JSON.stringify(v1Fights, null, 1))
writeFileSync(join(outDir, 'fights.proxy.json'), JSON.stringify(proxyFights, null, 1))

// Actor lists are compared by id, order-insensitive.
const byId = list => Object.fromEntries((list ?? []).map(actor => [actor.id, actor]))
const fightsDiff = diffValues(
	{...v1Fights, friendlies: byId(v1Fights.friendlies), enemies: byId(v1Fights.enemies), friendlyPets: byId(v1Fights.friendlyPets), enemyPets: byId(v1Fights.enemyPets)},
	{...proxyFights, friendlies: byId(proxyFights.friendlies), enemies: byId(proxyFights.enemies), friendlyPets: byId(proxyFights.friendlyPets), enemyPets: byId(proxyFights.enemyPets)},
)
console.log(`\n== report/fights: ${fightsDiff.length} differences`)
for (const line of fightsDiff.slice(0, 60)) { console.log('  ' + line) }

const fight = fightArg
	? v1Fights.fights.find(candidate => String(candidate.id) === fightArg)
	: [...v1Fights.fights].reverse().find(candidate => candidate.boss !== 0) ?? v1Fights.fights.at(-1)
if (fight == null) { throw new Error(`Fight ${fightArg} not in report`) }

console.log(`\n== report/events for fight ${fight.id} (${fight.name})`)
const [v1Events, proxyEvents] = await Promise.all([getAllEvents(V1_BASE, fight), getAllEvents(PROXY_BASE, fight)])
writeFileSync(join(outDir, 'events.v1.json'), JSON.stringify(v1Events))
writeFileSync(join(outDir, 'events.proxy.json'), JSON.stringify(proxyEvents))

const summary = summarizeEventDiff(v1Events, proxyEvents)
for (const line of summary) { console.log('  ' + line) }
writeFileSync(join(outDir, 'summary.txt'), [`fights: ${fightsDiff.length} differences`, ...fightsDiff, '', ...summary].join('\n'))
console.log(`\nFull output in ${outDir}`)
