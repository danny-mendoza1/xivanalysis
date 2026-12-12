// Runs xivanalysis's own analysis for the crew in a pull and turns the
// Checklist and Suggestions into plain JSON for Final Fantasy Bro
// (tools/bro). Kept separate from the rest of the app on purpose.
import {i18n} from '@lingui/core'
import {I18nProvider} from '@lingui/react'
import {DataContextProvider} from 'components/DataContext'
import {ActionLink, DataLink, ItemLink, StatusLink} from 'components/ui/DbLink'
import {ACTIONS} from 'data/ACTIONS'
import {Patch} from 'data/PATCHES'
import {STATUSES, STATUS_ID_OFFSET} from 'data/STATUSES'
import {AVAILABLE_MODULES} from 'parser/AVAILABLE_MODULES'
import {Meta} from 'parser/core/Meta'
import {Checklist} from 'parser/core/modules/Checklist'
import {Rule} from 'parser/core/modules/Checklist/Rule'
import {Suggestions} from 'parser/core/modules/Suggestions'
import {SEVERITY, Suggestion} from 'parser/core/modules/Suggestions/Suggestion'
import {Parser} from 'parser/core/Parser'
import {cloneElement, isValidElement, ReactElement, ReactNode} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {Actor, Pull, Report} from 'report'
import {ReportStore} from 'reportSources'

const ONE_DECIMAL = 10
const TWO_DECIMALS = 100

export const BRO_URL = process.env.REACT_APP_BRO_URL ?? 'http://localhost:8790'

export interface BroChecklistRule {
	rule: string
	percent: number
	target: number
	passed: boolean
	description: string
	requirements: Array<{name: string, percent: number, display: string}>
}

export interface BroSuggestion {
	severity: string
	content: string
	why: string
}

export interface BroPlayerAnalysis {
	actorId: string
	job: string
	checklist: BroChecklistRule[]
	suggestions: BroSuggestion[]
	error?: string
}

const SEVERITY_NAMES = new Map<number, string>([
	[SEVERITY.MORBID, 'Morbid'],
	[SEVERITY.MAJOR, 'Major'],
	[SEVERITY.MEDIUM, 'Medium'],
	[SEVERITY.MINOR, 'Minor'],
	[SEVERITY.MEMES, 'Memes'],
])

type NamedData = Record<string, {id: number, name: string}>
const actionsData = ACTIONS as unknown as NamedData
const statusesData = STATUSES as unknown as NamedData

function nameFor(data: NamedData, key?: string, id?: number, offset = 0): string {
	if (key != null && data[key] != null) { return data[key].name }
	if (id != null) {
		const match = Object.values(data).find(entry => entry.id === id || entry.id === id + offset)
		if (match != null) { return match.name }
		return `#${id}`
	}
	return ''
}

interface LinkProps {action?: string, status?: string, item?: string, id?: number, name?: string, showName?: boolean}

/**
 * Action/status links load their names from XIVAPI after rendering, so a
 * static render leaves them blank. Swap them for their names from local data.
 */
function linkText(element: ReactElement<LinkProps>): string | undefined {
	const {type, props} = element
	if (props.showName === false) { return '' }
	if (props.name != null) { return props.name }
	if (type === ActionLink) { return nameFor(actionsData, props.action, props.id) }
	if (type === ItemLink) { return nameFor(actionsData, props.item, props.id) }
	if (type === StatusLink) { return nameFor(statusesData, props.status, props.id, STATUS_ID_OFFSET) }
	if (type === DataLink) {
		if (props.action != null) { return nameFor(actionsData, props.action) }
		if (props.status != null) { return nameFor(statusesData, props.status) }
		if (props.item != null) { return nameFor(actionsData, props.item) }
	}
	return undefined
}

// Deeply replace links inside a tree, including Trans `values`/`components` props.
function replaceLinks(value: unknown, depth = 0): unknown {
	const MAX_DEPTH = 30
	if (depth > MAX_DEPTH || value == null) { return value }
	if (Array.isArray(value)) { return value.map(item => replaceLinks(item, depth + 1)) }
	if (isValidElement(value)) {
		const element = value as ReactElement<Record<string, unknown>>
		const text = linkText(element as ReactElement<LinkProps>)
		// Lingui's Trans expects elements in `components`, so wrap the name in a span.
		if (text !== undefined) { return <span>{text}</span> }
		const props: Record<string, unknown> = {}
		for (const [key, prop] of Object.entries(element.props ?? {})) {
			props[key] = replaceLinks(prop, depth + 1)
		}
		return cloneElement(element, props)
	}
	if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
		const result: Record<string, unknown> = {}
		for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
			result[key] = replaceLinks(item, depth + 1)
		}
		return result
	}
	return value
}

/** Render a ReactNode (Trans, ActionLink, ...) to plain text. */
function toText(node: ReactNode, patch: Patch): string {
	if (node == null || typeof node === 'boolean') { return '' }
	if (typeof node === 'string' || typeof node === 'number') { return String(node) }
	try {
		const html = renderToStaticMarkup(
			<I18nProvider i18n={i18n}>
				<DataContextProvider patch={patch}>{replaceLinks(node) as ReactNode}</DataContextProvider>
			</I18nProvider>,
		)
		const doc = new DOMParser().parseFromString(html, 'text/html')
		return (doc.body.textContent ?? '').replace(/\s+/g, ' ').trim()
	} catch {
		return ''
	}
}

/** Same steps as the Analyse page, for any actor, without rendering it. */
async function analyseActor(
	reportStore: ReportStore,
	pullMeta: Meta,
	report: Report,
	pull: Pull,
	actor: Actor,
): Promise<BroPlayerAnalysis> {
	const jobMeta = AVAILABLE_MODULES.JOBS[actor.job]
	const meta = jobMeta != null ? pullMeta.merge(jobMeta) : pullMeta
	const parser = new Parser({meta, report, pull, actor})
	const [events] = await Promise.all([
		reportStore.fetchEvents(pull.id, actor.id),
		parser.configure(),
	])
	parser.parseEvents({events})

	const patch = new Patch(report.edition, pull.timestamp / 1000)

	const checklistModule = parser.container[Checklist.handle] as unknown as {rules?: Rule[]} | undefined
	const rules = [...(checklistModule?.rules ?? [])].sort((a, b) => a.displayOrder - b.displayOrder)
	const checklist = rules.map(rule => ({
		rule: toText(rule.name, patch),
		percent: Math.round(rule.percent * ONE_DECIMAL) / ONE_DECIMAL,
		target: rule.target,
		passed: rule.passed,
		description: toText(rule.description, patch),
		requirements: rule.requirements.map(requirement => ({
			name: toText(requirement.name, patch),
			percent: Math.round(requirement.percent * TWO_DECIMALS) / TWO_DECIMALS,
			display: toText(requirement.content, patch),
		})),
	}))

	const suggestionsModule = parser.container[Suggestions.handle] as unknown as {_suggestions?: Suggestion[]} | undefined
	const suggestions = [...(suggestionsModule?._suggestions ?? [])]
		.filter(suggestion => suggestion.severity !== SEVERITY.IGNORE)
		.sort((a, b) => a.severity - b.severity)
		.map(suggestion => ({
			severity: SEVERITY_NAMES.get(suggestion.severity) ?? String(suggestion.severity),
			content: toText(suggestion.content, patch),
			why: toText(suggestion.why, patch),
		}))

	return {actorId: actor.id, job: actor.job, checklist, suggestions}
}

export interface BroResult {
	file: string
	players: string[]
	notes: string[]
}

/**
 * Analyse every roster player in the pull, then hand the results to the
 * local Bro server, which adds the FF Logs stats and writes the facts file.
 */
export async function exportPullForBro(opts: {
	reportStore: ReportStore
	pullMeta: Meta
	report: Report
	pull: Pull
	onProgress?: (message: string) => void
}): Promise<BroResult> {
	const {reportStore, pullMeta, report, pull, onProgress} = opts
	if (report.meta.source !== 'legacyFflogs') {
		throw new Error('Bro only works with FF Logs reports.')
	}

	onProgress?.('Asking the Bro server for the roster...')
	const rosterResponse = await fetch(`${BRO_URL}/roster`).catch(() => null)
	if (rosterResponse == null || !rosterResponse.ok) {
		throw new Error(`Can't reach the Bro server at ${BRO_URL}. Start it with: node tools/bro/server.mjs`)
	}
	const roster: {names: string[]} = await rosterResponse.json()
	const wanted = new Set(roster.names.map(name => name.toLowerCase()))

	const crew = pull.actors.filter(actor => actor.playerControlled && wanted.has(actor.name.toLowerCase()))
	if (crew.length === 0) {
		throw new Error('None of the roster players are in this pull.')
	}

	const players: Record<string, BroPlayerAnalysis> = {}
	for (const actor of crew) {
		onProgress?.(`Analysing ${actor.name} (${Object.keys(players).length + 1} of ${crew.length}). The page may pause while this runs...`)
		// Let the browser paint the progress text before the (synchronous) analysis starts.
		await new Promise(resolve => setTimeout(resolve, 50))
		try {
			players[actor.name] = await analyseActor(reportStore, pullMeta, report, pull, actor)
		} catch (error) {
			players[actor.name] = {
				actorId: actor.id,
				job: actor.job,
				checklist: [],
				suggestions: [],
				error: error instanceof Error ? error.message : String(error),
			}
		}
	}

	onProgress?.('Building the facts file...')
	const response = await fetch(`${BRO_URL}/pull`, {
		method: 'POST',
		headers: {'Content-Type': 'application/json'},
		body: JSON.stringify({code: report.meta.code, fightId: pull.id, players}),
	})
	const body = await response.json().catch(() => ({}))
	if (!response.ok) {
		throw new Error(body.error ?? `Bro server error ${response.status}`)
	}
	return body as BroResult
}
