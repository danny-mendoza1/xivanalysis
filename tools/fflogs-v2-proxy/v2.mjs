// FF Logs v2 GraphQL client (user endpoint, so private reports are visible).
import {getAccessToken} from './auth.mjs'
import {config} from './config.mjs'

export class ReportNotFoundError extends Error {}

export async function graphql(query, variables) {
	const token = await getAccessToken()
	const response = await fetch(config.userApiUrl, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			Accept: 'application/json',
			Authorization: `Bearer ${token}`,
		},
		body: JSON.stringify({query, variables}),
	})
	const json = await response.json().catch(() => null)
	if (json?.errors?.length) {
		const message = json.errors.map(error => error.message).join('; ')
		if (/does not exist|permission|not authorized|private/i.test(message)) {
			throw new ReportNotFoundError(message)
		}
		throw new Error(`FF Logs GraphQL error: ${message}`)
	}
	if (!response.ok || json == null) {
		throw new Error(`FF Logs API HTTP ${response.status}`)
	}
	return json.data
}

const FIGHT_NPC = 'id gameID instanceCount groupCount petOwner'

const REPORT_QUERY = `
query Report($code: String!) {
	reportData {
		report(code: $code) {
			title
			startTime
			endTime
			owner { name }
			zone { id }
			masterData(translate: true) {
				actors { id gameID name type subType petOwner server icon }
				abilities { gameID name icon type }
			}
			fights(translate: true) {
				id encounterID name startTime endTime combatTime
				kill bossPercentage fightPercentage difficulty size
				standardComposition lastPhase
				gameZone { id name }
				friendlyPlayers
				friendlyNPCs { ${FIGHT_NPC} }
				friendlyPets { ${FIGHT_NPC} }
				enemyNPCs { ${FIGHT_NPC} }
				enemyPets { ${FIGHT_NPC} }
			}
		}
	}
}`

const EVENTS_QUERY = `
query Events($code: String!, $startTime: Float!, $endTime: Float!, $hostility: HostilityType!) {
	reportData {
		report(code: $code) {
			events(
				startTime: $startTime
				endTime: $endTime
				hostilityType: $hostility
				translate: true
				includeResources: true
				limit: 10000
			) {
				data
				nextPageTimestamp
			}
		}
	}
}`

export async function fetchReport(code) {
	const data = await graphql(REPORT_QUERY, {code})
	const report = data?.reportData?.report
	if (report == null) { throw new ReportNotFoundError(`Report ${code} not found`) }
	return report
}

/** All events in [startTime, endTime) for one hostility type, following pagination. */
export async function fetchEvents(code, startTime, endTime, hostility) {
	const events = []
	let cursor = startTime
	for (;;) {
		const data = await graphql(EVENTS_QUERY, {code, startTime: cursor, endTime, hostility})
		const page = data?.reportData?.report?.events
		if (page == null) { throw new ReportNotFoundError(`Report ${code} not found`) }
		events.push(...(page.data ?? []))
		if (page.nextPageTimestamp == null || page.nextPageTimestamp <= cursor) { break }
		cursor = page.nextPageTimestamp
	}
	return events
}
