// Small deterministic diff helpers used by compare.mjs (and its tests).

/** List of "path: a -> b" lines for every leaf that differs. */
export function diffValues(a, b, path = '') {
	if (Object.is(a, b)) { return [] }
	const bothObjects = a != null && b != null && typeof a === 'object' && typeof b === 'object'
	if (!bothObjects || Array.isArray(a) !== Array.isArray(b)) {
		return [`${path || '(root)'}: ${short(a)} -> ${short(b)}`]
	}
	const keys = new Set([...Object.keys(a), ...Object.keys(b)])
	const lines = []
	for (const key of [...keys].sort()) {
		lines.push(...diffValues(a[key], b[key], path ? `${path}.${key}` : key))
	}
	return lines
}

function short(value) {
	if (value === undefined) { return '(missing)' }
	const text = JSON.stringify(value)
	return text.length > 80 ? text.slice(0, 77) + '...' : text
}

const countBy = (events, keyOf) => {
	const counts = new Map()
	for (const event of events) { counts.set(keyOf(event), (counts.get(keyOf(event)) ?? 0) + 1) }
	return counts
}

/**
 * Compare two event streams. Reports per-type counts, which field names differ
 * (and how often) between events matched in order within each
 * (timestamp, type, source, target, ability) key, and order differences.
 */
export function summarizeEventDiff(v1Events, proxyEvents, {examples = 5} = {}) {
	const lines = [`event count: v1 ${v1Events.length}, proxy ${proxyEvents.length}`]

	const v1Types = countBy(v1Events, event => event.type)
	const proxyTypes = countBy(proxyEvents, event => event.type)
	for (const type of [...new Set([...v1Types.keys(), ...proxyTypes.keys()])].sort()) {
		const a = v1Types.get(type) ?? 0
		const b = proxyTypes.get(type) ?? 0
		if (a !== b) { lines.push(`type ${type}: v1 ${a}, proxy ${b}`) }
	}

	const keyOf = event => [event.timestamp, event.type, event.sourceID, event.sourceInstance,
		event.targetID, event.targetInstance, event.ability?.guid].join('|')
	const proxyByKey = new Map()
	for (const event of proxyEvents) {
		const key = keyOf(event)
		if (!proxyByKey.has(key)) { proxyByKey.set(key, []) }
		proxyByKey.get(key).push(event)
	}

	const fieldDiffs = new Map()
	const exampleLines = []
	let unmatched = 0
	for (const event of v1Events) {
		const match = proxyByKey.get(keyOf(event))?.shift()
		if (match == null) {
			unmatched++
			if (exampleLines.length < examples) { exampleLines.push(`only in v1: ${short(event)}`) }
			continue
		}
		for (const line of diffValues(event, match)) {
			const field = line.split(':')[0].replace(/\.\d+/g, '[]')
			fieldDiffs.set(field, (fieldDiffs.get(field) ?? 0) + 1)
			if (exampleLines.length < examples * 3 && (fieldDiffs.get(field) ?? 0) <= 2) {
				exampleLines.push(`${event.type}@${event.timestamp} ${line}`)
			}
		}
	}
	const extra = [...proxyByKey.values()].reduce((sum, list) => sum + list.length, 0)
	lines.push(`events only in v1: ${unmatched}, only in proxy: ${extra}`)

	const sortedFields = [...fieldDiffs.entries()].sort((x, y) => y[1] - x[1])
	lines.push(`fields differing on matched events: ${sortedFields.length === 0 ? 'none' : ''}`)
	for (const [field, count] of sortedFields) { lines.push(`  ${field}: ${count}`) }

	// Order check: same multiset of keys, but is the sequence the same?
	const v1Order = v1Events.map(keyOf)
	const proxyOrder = proxyEvents.map(keyOf)
	const firstOrderDiff = v1Order.findIndex((key, index) => key !== proxyOrder[index])
	lines.push(firstOrderDiff === -1 && v1Order.length === proxyOrder.length
		? 'event order: identical'
		: `event order: first difference at index ${firstOrderDiff}`)

	if (exampleLines.length > 0) {
		lines.push('examples:')
		for (const line of exampleLines) { lines.push('  ' + line) }
	}
	return lines
}
