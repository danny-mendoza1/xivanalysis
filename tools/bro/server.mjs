// Small local server behind the "Bro this pull" button in xivanalysis.
//
//   node server.mjs        (listens on http://localhost:8790)
//
// GET  /roster  -> roster names, so the button knows who to analyse
// POST /pull    -> {code, fightId, players: {name: xivanalysis analysis}}
//                  builds the FF Logs facts, adds the analysis, writes out/<code>-<fight>.json
import {readFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {buildFacts, writeFacts} from './facts.mjs'

const PORT = Number(process.env.BRO_PORT ?? 8790)
const rosterFile = new URL('./roster.json', import.meta.url)

function send(response, status, body) {
	response.writeHead(status, {
		'Content-Type': 'application/json',
		'Access-Control-Allow-Origin': '*',
		'Access-Control-Allow-Headers': 'Content-Type',
		'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
	})
	response.end(JSON.stringify(body))
}

async function readJson(request) {
	let text = ''
	for await (const chunk of request) { text += chunk }
	return JSON.parse(text || '{}')
}

/** Keep only the fields we expect from the browser. */
function cleanPlayers(players) {
	const result = {}
	for (const [name, analysis] of Object.entries(players ?? {})) {
		result[name] = {
			actorId: String(analysis.actorId ?? ''),
			job: String(analysis.job ?? ''),
			checklist: Array.isArray(analysis.checklist) ? analysis.checklist : [],
			suggestions: Array.isArray(analysis.suggestions) ? analysis.suggestions : [],
			...(analysis.error ? {error: String(analysis.error)} : {}),
		}
	}
	return result
}

async function handlePull(request) {
	const {code, fightId, players} = await readJson(request)
	if (!/^[a-zA-Z0-9]{16}$/.test(String(code)) || !/^\d+$/.test(String(fightId))) {
		return [400, {error: 'Expected a 16-character report code and a numeric fight id.'}]
	}
	const facts = await buildFacts(String(code), Number(fightId))
	const analysis = cleanPlayers(players)
	facts.xivanalysis = {source: 'xivanalysis (Bro this pull button)', players: analysis}
	for (const [name, player] of Object.entries(analysis)) {
		if (player.error) { facts.notes.push(`xivanalysis failed for ${name}: ${player.error}`) }
		else if (player.checklist.length === 0 && player.suggestions.length === 0) {
			facts.notes.push(`xivanalysis has no checklist or suggestions for ${name} on ${player.job}. Bro will coach from the stats.`)
		}
	}
	const file = writeFacts(facts)
	return [200, {file, players: Object.keys(analysis), notes: facts.notes}]
}

createServer(async (request, response) => {
	const path = request.url?.split('?')[0]
	try {
		if (request.method === 'OPTIONS') { return send(response, 204, {}) }
		if (request.method === 'GET' && path === '/') { return send(response, 200, {ok: true}) }
		if (request.method === 'GET' && path === '/roster') {
			const roster = JSON.parse(readFileSync(rosterFile, 'utf8'))
			return send(response, 200, {names: roster.players.map(player => player.name)})
		}
		if (request.method === 'POST' && path === '/pull') {
			const [status, body] = await handlePull(request)
			console.log(`POST /pull -> ${status}${body.file ? ` ${body.file}` : ''}`)
			return send(response, status, body)
		}
		return send(response, 404, {error: 'Unknown route'})
	} catch (error) {
		console.error(error)
		return send(response, 500, {error: error.message})
	}
}).listen(PORT, 'localhost', () => {
	console.log(`Bro server listening on http://localhost:${PORT}/`)
})
