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
			rdps: doneEntry?.totalRDPS != null ? Math.round(doneEntry.totalRDPS) : null,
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
				? {nickname: entry.nickname, relationship: entry.relationship, treatment: entry.treatment}
				: null,
		}
	})
}
