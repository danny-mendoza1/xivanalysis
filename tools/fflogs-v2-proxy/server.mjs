// Local server that answers the two FF Logs v1 calls xivanalysis makes,
// backed by the FF Logs v2 user API. Point xivanalysis at it with
//   REACT_APP_FFLOGS_V1_BASE_URL=http://localhost:8787/
import {createServer} from 'node:http'
import {convertEvent, convertReportFights, friendlyActorIds, mergeHostilityStreams} from './adapt.mjs'
import {buildLoginUrl, handleCallback, hasToken, NotLoggedInError} from './auth.mjs'
import {config} from './config.mjs'
import {fetchEvents, fetchReport, ReportNotFoundError} from './v2.mjs'

// v1's exact wording; xivanalysis matches on it to show "report not found".
const NOT_FOUND_MESSAGE = 'This report does not exist or is private.'

// code -> {fights (v1 shape), abilitiesById, friendlyIds}; small, in-memory.
const reportCache = new Map()
const MAX_CACHED_REPORTS = 20

async function loadReport(code, {bypassCache = false} = {}) {
	if (!bypassCache && reportCache.has(code)) { return reportCache.get(code) }
	const report = await fetchReport(code)
	const fights = convertReportFights(report, {lang: config.lang})
	const entry = {
		fights,
		abilitiesById: new Map(report.masterData.abilities.map(ability => [ability.gameID, ability])),
		friendlyIds: friendlyActorIds(fights),
	}
	reportCache.delete(code)
	reportCache.set(code, entry)
	while (reportCache.size > MAX_CACHED_REPORTS) {
		reportCache.delete(reportCache.keys().next().value)
	}
	return entry
}

async function reportEvents(code, searchParams) {
	const {abilitiesById, friendlyIds} = await loadReport(code)
	const start = Number(searchParams.get('start') ?? 0)
	const end = Number(searchParams.get('end') ?? Number.MAX_SAFE_INTEGER)
	const [friendly, enemy] = await Promise.all([
		fetchEvents(code, start, end, 'Friendlies'),
		fetchEvents(code, start, end, 'Enemies'),
	])
	const events = mergeHostilityStreams(friendly, enemy)
		.map(event => convertEvent(event, {abilitiesById, friendlyIds}))
	// Everything is returned in one page, so no nextPageTimestamp.
	return {events}
}

function send(response, status, body, contentType = 'application/json') {
	response.writeHead(status, {
		'Content-Type': contentType,
		'Access-Control-Allow-Origin': '*',
		'Access-Control-Allow-Headers': '*',
	})
	response.end(contentType === 'application/json' ? JSON.stringify(body) : body)
}

const CODE = '([a-zA-Z0-9:]{16,18})'
const FIGHTS_ROUTE = new RegExp(`^/report/fights/${CODE}/?$`)
const EVENTS_ROUTE = new RegExp(`^/report/events/${CODE}/?$`)

async function route(request, response) {
	const url = new URL(request.url, `http://localhost:${config.port}`)

	if (request.method === 'OPTIONS') { return send(response, 204, '', 'text/plain') }

	if (url.pathname === '/' ) {
		return send(response, 200, hasToken()
			? 'fflogs-v2-proxy is running and logged in.'
			: `fflogs-v2-proxy is running. Not logged in yet: open http://localhost:${config.port}/login`, 'text/plain')
	}

	if (url.pathname === '/login') {
		response.writeHead(302, {Location: buildLoginUrl()})
		return response.end()
	}

	if (url.pathname === '/callback') {
		await handleCallback(url.searchParams)
		return send(response, 200, 'Logged in to FF Logs. You can close this tab and use xivanalysis.', 'text/plain')
	}

	let match = FIGHTS_ROUTE.exec(url.pathname)
	if (match) {
		const bypassCache = url.searchParams.get('bypassCache') === 'true'
		const {fights} = await loadReport(match[1], {bypassCache})
		return send(response, 200, fights)
	}

	match = EVENTS_ROUTE.exec(url.pathname)
	if (match) {
		return send(response, 200, await reportEvents(match[1], url.searchParams))
	}

	return send(response, 404, {status: 404, error: 'Unknown route'})
}

const server = createServer((request, response) => {
	const started = Date.now()
	route(request, response)
		.catch(error => {
			if (error instanceof ReportNotFoundError) {
				return send(response, 404, {status: 404, error: NOT_FOUND_MESSAGE})
			}
			if (error instanceof NotLoggedInError) {
				return send(response, 401, {status: 401, error: error.message})
			}
			console.error(error)
			return send(response, 500, {status: 500, error: error.message})
		})
		.finally(() => {
			const path = request.url?.split('?')[0]
			console.log(`${request.method} ${path} -> ${response.statusCode} (${Date.now() - started}ms)`)
		})
})

server.listen(config.port, 'localhost', () => {
	console.log(`fflogs-v2-proxy listening on http://localhost:${config.port}/`)
	if (!hasToken()) { console.log(`Log in first: http://localhost:${config.port}/login`) }
})
