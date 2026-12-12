// Pure helpers for building the facts bundle. No network access here.

/** Percentiles we sample from the public rankings to sketch the curve. */
export const CURVE_PERCENTILES = [99, 95, 90, 75, 50, 25, 10, 1]
const PAGE_SIZE = 100

/**
 * Rankings are sorted best-first. For `count` ranked kills, return the
 * 1-based rank sitting at a given percentile, and the page it lives on.
 */
export function rankForPercentile(percentile, count) {
	const rank = Math.min(count, Math.max(1, Math.round((1 - percentile / 100) * count) + 1))
	return {rank, page: Math.ceil(rank / PAGE_SIZE), index: (rank - 1) % PAGE_SIZE}
}

/**
 * Given curve points [{percentile, amount}] (any order), estimate where a DPS
 * value falls by linear interpolation. Clamps to [0, 100].
 */
export function estimatePercentile(value, curve) {
	const points = [...curve].filter(point => point.amount != null).sort((a, b) => a.amount - b.amount)
	if (points.length === 0 || value == null) { return null }
	if (value <= points[0].amount) {
		return points[0].amount === 0 ? 0 : Math.max(0, Math.round(points[0].percentile * value / points[0].amount))
	}
	const top = points[points.length - 1]
	if (value >= top.amount) { return Math.min(100, top.percentile + (value > top.amount ? 1 : 0)) }
	for (let i = 1; i < points.length; i++) {
		const low = points[i - 1]
		const high = points[i]
		if (value <= high.amount) {
			const t = (value - low.amount) / (high.amount - low.amount || 1)
			return Math.round(low.percentile + t * (high.percentile - low.percentile))
		}
	}
	return null
}

/** Friendly label for a percentile, in FF Logs colour terms. */
export function parseColour(percentile) {
	if (percentile == null) { return null }
	if (percentile >= 100) { return 'gold' }
	if (percentile >= 99) { return 'pink' }
	if (percentile >= 95) { return 'orange' }
	if (percentile >= 75) { return 'purple' }
	if (percentile >= 50) { return 'blue' }
	if (percentile >= 25) { return 'green' }
	return 'grey'
}

/** Seconds -> "m:ss". */
export function formatDuration(ms) {
	const seconds = Math.round(ms / 1000)
	return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

const sum = values => values.reduce((total, value) => total + value, 0)

/**
 * Turn v2 `table` outputs into per-player stats.
 * damageDone / damageTaken / deaths are the `data` objects from
 * report.table(dataType: ...). Pets' damage is already rolled into owners there.
 */
export function buildPlayerStats({players, damageDone, damageTaken, deaths, durationMs}) {
	const byId = (table) => new Map((table?.entries ?? []).map(entry => [entry.id, entry]))
	const done = byId(damageDone)
	const taken = byId(damageTaken)
	const seconds = durationMs / 1000

	return players.map(player => {
		const doneEntry = done.get(player.id)
		const takenEntry = taken.get(player.id)
		const playerDeaths = (deaths?.entries ?? []).filter(entry => entry.id === player.id)
		const damage = doneEntry?.total ?? 0
		return {
			id: player.id,
			name: player.name,
			job: player.subType,
			server: player.server ?? null,
			damageDone: damage,
			dps: seconds > 0 ? Math.round(damage / seconds) : 0,
			rdps: doneEntry?.totalRDPS != null && seconds > 0 ? Math.round(doneEntry.totalRDPS / seconds) : null,
			activeTimePercent: doneEntry?.activeTime != null && durationMs > 0
				? Math.round(100 * doneEntry.activeTime / durationMs) : null,
			damageTaken: takenEntry?.total ?? 0,
			deaths: playerDeaths.map(death => ({
				atSeconds: death.deathTime != null ? Math.round(death.deathTime / 1000) : null,
				killedBy: death.killingBlow?.name ?? death.ability?.name ?? null,
			})),
		}
	})
}

/** Rank the group against itself (fallback when no public data). */
export function groupRanking(stats) {
	const order = (key, direction) => [...stats]
		.sort((a, b) => direction * ((a[key] ?? 0) - (b[key] ?? 0)))
		.map(player => player.name)
	return {
		byDpsHighestFirst: order('dps', -1),
		byDamageTakenLowestFirst: order('damageTaken', 1),
		byDeathsFewestFirst: [...stats].sort((a, b) => a.deaths.length - b.deaths.length).map(p => p.name),
		groupAverageDps: Math.round(sum(stats.map(player => player.dps)) / (stats.length || 1)),
	}
}

/** Attach roster info (treatment etc.) to players; flags unknown names. */
export function applyRoster(stats, roster) {
	const lookup = new Map(roster.players.map(entry => [entry.name.toLowerCase(), entry]))
	return stats.map(player => {
		const entry = lookup.get(player.name.toLowerCase())
		return {
			...player,
			roster: entry
				? {nickname: entry.nickname, relationship: entry.relationship, treatment: entry.treatment, maxGrade: entry.maxGrade ?? null}
				: null,
		}
	})
}

// ----- Grades -----

/** Score floor for each letter grade (US-style). */
export const GRADE_SCALE = [
	['A+', 97], ['A', 93], ['A-', 90],
	['B+', 87], ['B', 83], ['B-', 80],
	['C+', 77], ['C', 73], ['C-', 70],
	['D+', 67], ['D', 63], ['D-', 60],
	['F', 0],
]

/** Highest score that still earns a given letter (e.g. 'B+' -> 89). */
export function maxScoreFor(letter) {
	const index = GRADE_SCALE.findIndex(([grade]) => grade === letter)
	if (index === -1) { return 100 }
	return index === 0 ? 100 : GRADE_SCALE[index - 1][1] - 1
}

export function scoreToGrade(score) {
	return GRADE_SCALE.find(([, floor]) => score >= floor)[0]
}

/**
 * Final, enforced grade: clamp the score to 0-100 and to the player's
 * roster cap (maxGrade), then derive the letter from the score so the two
 * always agree.
 */
export function enforceGrade(score, maxGrade) {
	let value = Math.round(Math.min(100, Math.max(0, Number(score) || 0)))
	const capped = maxGrade != null && value > maxScoreFor(maxGrade)
	if (capped) { value = maxScoreFor(maxGrade) }
	return {score: value, grade: scoreToGrade(value), capped}
}

/**
 * Data-only starting point for Bro's score (0-100).
 * Public percentile p maps to 55 + 0.45p, so a grey 0th parse is an F (55),
 * the median is a C+ (77), 75th is a B+ (89) and 99th is an A+ (99).
 * With no public data, group standing is used instead (best 85, worst 70).
 * Each death costs 8 points.
 */
export function baselineScore(player, groupDpsHighestFirst) {
	const percentile = player.publicComparison?.estimatedPercentile
	let base
	if (percentile != null) {
		base = Math.round(55 + 0.45 * percentile)
	} else {
		const position = groupDpsHighestFirst.indexOf(player.name)
		const count = groupDpsHighestFirst.length
		base = count <= 1 ? 78 : Math.round(85 - (15 * position) / (count - 1))
	}
	return Math.max(0, Math.min(100, base - 8 * player.deaths.length))
}

/** Top entries of a per-player ability table, with share of the player's total. */
export function topAbilities(table, limit = 8) {
	const entries = [...(table?.entries ?? [])].sort((a, b) => (b.total ?? 0) - (a.total ?? 0))
	const total = entries.reduce((sum, entry) => sum + (entry.total ?? 0), 0)
	return entries.slice(0, limit).map(entry => ({
		name: entry.name,
		total: entry.total ?? 0,
		sharePercent: total > 0 ? Math.round(1000 * (entry.total ?? 0) / total) / 10 : 0,
		hits: entry.hitCount ?? null,
	}))
}

export function castCounts(table, limit = 15) {
	return [...(table?.entries ?? [])]
		.sort((a, b) => (b.total ?? 0) - (a.total ?? 0))
		.slice(0, limit)
		.map(entry => ({name: entry.name, casts: entry.total ?? 0}))
}

/**
 * Where a player stands in the whole party by DPS, and how they did against
 * anyone else on the same job (prime roast material).
 */
export function partyStanding(player, allStats) {
	const ordered = [...allStats].sort((a, b) => b.dps - a.dps)
	const top = ordered[0]
	const rank = ordered.findIndex(candidate => candidate.name === player.name) + 1
	return {
		partyDpsRank: rank,
		partySize: ordered.length,
		isTopDps: rank === 1,
		topDps: top ? {name: top.name, job: top.job, dps: top.dps} : null,
		dpsGapToTop: top ? top.dps - player.dps : 0,
		sameJobInParty: allStats
			.filter(other => other.name !== player.name && other.job === player.job)
			.map(other => ({
				name: other.name,
				dps: other.dps,
				deaths: other.deaths.length,
				outDpsedThisPlayer: other.dps > player.dps,
				dpsDifference: other.dps - player.dps,
			})),
	}
}
