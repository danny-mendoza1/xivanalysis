// Build a deterministic "facts bundle" for ONE fight, for Bro to roast.
//
//   node facts.mjs <report URL or code> [fightId]
//
// Uses the FF Logs login from ../fflogs-v2-proxy (run its /login once first).
// Writes out/<code>-<fight>.json and prints the path.
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {graphql} from '../fflogs-v2-proxy/v2.mjs'
import {
	CURVE_PERCENTILES, applyRoster, baselineScore, buildPlayerStats, castCounts, estimatePercentile,
	formatDuration, groupRanking, parseColour, partyStanding, rankForPercentile, topAbilities,
} from './lib.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const roster = JSON.parse(readFileSync(join(HERE, 'roster.json'), 'utf8'))

export function parseInput(args) {
	const [first, second] = args
	if (!first) {
		console.error('Usage: node facts.mjs <fflogs report URL or code> [fightId]')
		process.exit(2)
	}
	const code = /([a-zA-Z0-9]{16})/.exec(first)?.[1]
	const fightFromUrl = /fight=(\d+|last)/.exec(first)?.[1]
	const fight = second ?? fightFromUrl ?? 'last'
	if (!code) { throw new Error(`Couldn't find a report code in "${first}"`) }
	return {code, fight}
}

const notes = []
async function attempt(label, fn) {
	try {
		return await fn()
	} catch (error) {
		notes.push(`${label} failed: ${error.message}`)
		return null
	}
}

async function loadFight(code, fightArg) {
	const data = await graphql(`
		query($code: String!) { reportData { report(code: $code) {
			title startTime
			zone { name }
			fights { id encounterID name startTime endTime combatTime kill fightPercentage bossPercentage difficulty size lastPhase friendlyPlayers }
			masterData { actors(type: "Player") { id name subType server } }
		} } }`, {code})
	const report = data.reportData.report
	const bosses = report.fights.filter(fight => fight.encounterID !== 0)
	const fight = fightArg === 'last'
		? bosses.at(-1) ?? report.fights.at(-1)
		: report.fights.find(candidate => candidate.id === Number(fightArg))
	if (fight == null) { throw new Error(`Fight ${fightArg} not found in report ${code}`) }
	const inFight = new Set(fight.friendlyPlayers ?? [])
	const players = report.masterData.actors.filter(actor => inFight.has(actor.id) && actor.subType !== 'LimitBreak')
	return {report, fight, players}
}

async function loadTables(code, fightId) {
	const data = await graphql(`
		query($code: String!, $fight: [Int]!) { reportData { report(code: $code) {
			damageDone: table(dataType: DamageDone, fightIDs: $fight)
			damageTaken: table(dataType: DamageTaken, fightIDs: $fight)
			deaths: table(dataType: Deaths, fightIDs: $fight)
		} } }`, {code, fight: [fightId]})
	const report = data.reportData.report
	const unwrap = table => table?.data ?? table
	return {damageDone: unwrap(report.damageDone), damageTaken: unwrap(report.damageTaken), deaths: unwrap(report.deaths)}
}

async function loadPlayerBreakdown(code, fightId, playerId) {
	const data = await graphql(`
		query($code: String!, $fight: [Int]!, $source: Int!) { reportData { report(code: $code) {
			damage: table(dataType: DamageDone, fightIDs: $fight, sourceID: $source)
			casts: table(dataType: Casts, fightIDs: $fight, sourceID: $source)
		} } }`, {code, fight: [fightId], source: playerId})
	const report = data.reportData.report
	const unwrap = table => table?.data ?? table
	return {topDamageAbilities: topAbilities(unwrap(report.damage)), casts: castCounts(unwrap(report.casts))}
}

const RANKINGS_QUERY = `
	query($encounter: Int!, $job: String!, $difficulty: Int, $page: Int) { worldData { encounter(id: $encounter) {
		name
		characterRankings(className: $job, specName: $job, metric: dps, difficulty: $difficulty, page: $page)
	} } }`

/**
 * FF Logs doesn't always say how many ranked kills there are, only whether
 * there are more pages. Find the last non-empty page by doubling, then
 * binary search, so the curve spans the whole ranking and not just the top 100.
 */
async function countRankings(first, getPage) {
	// NOTE: FF Logs' `count` is the number of rankings on THIS page (100), not the
	// total. Trusting it was why every curve stopped at the top 100.
	if (!first.hasMorePages) { return first.rankings.length }
	const hasRows = async page => ((await getPage(page))?.rankings ?? []).length > 0
	let low = 1
	let high = 2
	while (await hasRows(high)) {
		low = high
		high *= 2
		if (high > 4096) { break }
	}
	while (high - low > 1) {
		const mid = Math.floor((low + high) / 2)
		if (await hasRows(mid)) { low = mid } else { high = mid }
	}
	return (low - 1) * 100 + ((await getPage(low))?.rankings ?? []).length
}

/** Sample the public DPS rankings for this encounter + job at a few percentiles. */
// Rankings barely move within a day, and sampling them costs API points, so
// cache each encounter + job + difficulty curve on disk for 12 hours.
const CURVE_CACHE_MS = 12 * 60 * 60 * 1000
const curveCacheFile = join(HERE, 'out', 'rankings-cache.json')
function readCurveCache() {
	try { return JSON.parse(readFileSync(curveCacheFile, 'utf8')) } catch { return {} }
}

async function rankingCurve(encounterId, job, difficulty) {
	const cacheKey = `${encounterId}|${job}|${difficulty}`
	const cache = readCurveCache()
	if (cache[cacheKey] && Date.now() - cache[cacheKey].at < CURVE_CACHE_MS) { return cache[cacheKey].curve }
	const curve = await sampleRankingCurve(encounterId, job, difficulty)
	if (curve) {
		mkdirSync(dirname(curveCacheFile), {recursive: true})
		writeFileSync(curveCacheFile, JSON.stringify({...readCurveCache(), [cacheKey]: {at: Date.now(), curve}}))
	}
	return curve
}

async function sampleRankingCurve(encounterId, job, difficulty) {
	const fetchPage = async page => {
		const data = await graphql(RANKINGS_QUERY, {encounter: encounterId, job, difficulty, page})
		return data.worldData.encounter?.characterRankings ?? null
	}
	const pages = new Map()
	const getPage = async page => {
		if (!pages.has(page)) { pages.set(page, await fetchPage(page).catch(() => null)) }
		return pages.get(page)
	}
	const first = await getPage(1)
	if (!first || (first.rankings ?? []).length === 0) { return null }
	const count = await countRankings(first, getPage)

	const curve = []
	for (const percentile of CURVE_PERCENTILES) {
		const {page, index} = rankForPercentile(percentile, count)
		const amount = (await getPage(page))?.rankings?.[index]?.amount
		if (amount != null) { curve.push({percentile, amount: Math.round(amount)}) }
	}
	const top = first.rankings?.[0]
	return {
		rankedKills: count,
		// If FF Logs only serves one full page, that's the world's best 100, not a
		// distribution, so percentiles from it would be meaningless.
		topOnly: count === 100 && !first.hasMorePages,
		pagesRead: pages.size,
		curve,
		topParse: top ? {name: top.name, server: top.server?.name ?? null, dps: Math.round(top.amount)} : null,
	}
}

async function rivalBest(encounterId, difficulty) {
	const {name, server, region} = roster.rival
	const data = await graphql(`
		query($name: String!, $server: String!, $region: String!, $encounter: Int!, $difficulty: Int) {
			characterData { character(name: $name, serverSlug: $server, serverRegion: $region) {
				name
				encounterRankings(encounterID: $encounter, difficulty: $difficulty, metric: dps)
			} } }`, {name, server, region, encounter: encounterId, difficulty})
	const character = data.characterData.character
	if (character == null) { return {found: false, note: `${name} (${server}) not found or private`} }
	const rankings = character.encounterRankings ?? {}
	const ranks = rankings.ranks ?? []
	const best = [...ranks].sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0))[0]
	return {
		found: true,
		difficulty,
		totalKills: rankings.totalKills ?? ranks.length,
		bestDps: best ? Math.round(best.amount) : null,
		bestJob: best?.spec ?? null,
		bestPercentile: best?.rankPercent != null ? Math.round(best.rankPercent) : null,
		fastestKill: rankings.fastestKill ? formatDuration(rankings.fastestKill) : null,
	}
}

export async function buildFacts(code, fightArg) {
	notes.length = 0
	const {report, fight, players} = await loadFight(code, fightArg)
	const durationMs = fight.combatTime ?? (fight.endTime - fight.startTime)
	const tables = await loadTables(code, fight.id)

	const allStats = applyRoster(buildPlayerStats({players, ...tables, durationMs}), roster)
	const rosterPlayers = allStats.filter(player => player.roster != null)
	if (rosterPlayers.length === 0) {
		notes.push('None of the roster names were in this pull. Check roster.json spelling.')
	}

	// Public comparison per roster player's job.
	const curvesByJob = new Map()
	for (const player of rosterPlayers) {
		if (!curvesByJob.has(player.job)) {
			curvesByJob.set(player.job, await attempt(`Public rankings for ${player.job}`,
				() => rankingCurve(fight.encounterID, player.job, fight.difficulty)))
		}
		const curve = curvesByJob.get(player.job)
		// Beating the #1 public parse usually means the public rankings are from older
		// gear (older fights), so treat them like a top-100-only list: no percentile.
		const beatsWorldBest = curve?.topParse != null && player.dps > curve.topParse.dps
		const noPercentile = Boolean(curve?.topOnly || beatsWorldBest)
		player.publicComparison = curve
			? {
				available: true,
				topOnly: noPercentile,
				estimatedPercentile: noPercentile ? null : estimatePercentile(player.dps, curve.curve),
				parseColour: noPercentile ? null : parseColour(estimatePercentile(player.dps, curve.curve)),
				medianDps: curve.curve.find(point => point.percentile === 50)?.amount ?? null,
				top1PercentDps: curve.curve.find(point => point.percentile === 99)?.amount ?? null,
				rankedKillsForJob: curve.rankedKills,
				bestInWorld: curve.topParse,
				beatsWorldBest,
			}
			: {available: false}
	}
	if (rosterPlayers.some(player => player.publicComparison?.topOnly)) {
		notes.push('Public rankings for some jobs are only the top 100 kills, or a roster player beat the #1 parse (older-gear rankings), so those players get no percentile and their baseline uses group standing.')
	}
	const rosterDpsOrder = groupRanking(rosterPlayers).byDpsHighestFirst
	for (const player of rosterPlayers) {
		player.party = partyStanding(player, allStats)
		player.breakdown = await attempt(`Ability breakdown for ${player.name}`,
			() => loadPlayerBreakdown(code, fight.id, player.id))
		player.grading = {
			baselineScore: baselineScore(player, rosterDpsOrder),
			maxGrade: player.roster.maxGrade,
			howBaselineWorks: '55 + 0.45 x public percentile (or group standing if no full public curve), minus 8 per death. Bro may adjust by up to 10 points with a reason.',
		}
	}
	if (!fight.kill) {
		notes.push('This pull was a wipe. Public rankings only include kills, so percentiles are rough.')
	}

	const rival = fight.encounterID
		? {
			sameDifficulty: await attempt('King Ky lookup', () => rivalBest(fight.encounterID, fight.difficulty)),
			harderDifficulty: fight.difficulty === 100
				? await attempt('King Ky savage lookup', () => rivalBest(fight.encounterID, 101))
				: null,
		}
		: null

	const anyPublic = rosterPlayers.some(player => player.publicComparison?.available)

	const facts = {
		generatedAt: new Date().toISOString(),
		source: {reportCode: code, fightId: fight.id, url: `https://www.fflogs.com/reports/${code}?fight=${fight.id}`},
		fight: {
			encounter: fight.name,
			encounterId: fight.encounterID,
			zone: report.zone?.name ?? null,
			difficulty: fight.difficulty === 101 ? 'Savage' : fight.difficulty === 100 ? 'Normal' : fight.difficulty,
			kill: Boolean(fight.kill),
			duration: formatDuration(durationMs),
			bossHpRemainingPercent: fight.kill ? 0 : fight.fightPercentage ?? null,
			lastPhase: fight.lastPhase ?? null,
			partySize: players.length,
			date: new Date(report.startTime + fight.startTime).toISOString().slice(0, 10),
		},
		roster: rosterPlayers,
		restOfParty: allStats.filter(player => player.roster == null)
			.map(({name, job, dps, deaths, damageTaken}) => ({name, job, dps, deaths: deaths.length, damageTaken})),
		comparisonMode: anyPublic ? 'public-rankings' : 'group-only',
		groupComparison: {
			roster: groupRanking(rosterPlayers),
			wholeParty: groupRanking(allStats),
		},
		rival,
		xivanalysis: {
			note: 'Paste the top xivanalysis suggestions for each roster player here if you want Bro to use them.',
			suggestions: {},
		},
		notes: [...notes],
	}
	return facts
}

export function writeFacts(facts) {
	const code = facts.source.reportCode
	const fight = {id: facts.source.fightId, name: facts.fight.encounter}
	const outDir = join(HERE, 'out')
	mkdirSync(outDir, {recursive: true})
	const outFile = join(outDir, `${code}-${fight.id}.json`)
	writeFileSync(outFile, JSON.stringify(facts, null, '\t'))
	console.log(`${fight.name} (${facts.fight.kill ? 'kill' : 'wipe'}, ${facts.fight.duration}), comparison: ${facts.comparisonMode}`)
	for (const note of facts.notes) { console.log(`note: ${note}`) }
	console.log(`Wrote ${outFile}`)
	return outFile
}

export {loadFight}

// Run as a script: node facts.mjs <url or code> [fightId]
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const {code, fight} = parseInput(process.argv.slice(2))
	writeFacts(await buildFacts(code, fight))
}
