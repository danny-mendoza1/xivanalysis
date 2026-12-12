import {Meta} from 'parser/core/Meta'
import {useCallback, useState} from 'react'
import {Pull, Report} from 'report'
import {ReportStore} from 'reportSources'
import {Button, Message} from 'semantic-ui-react'
import {BroResult, exportPullForBro} from './broExport'

interface BroButtonProps {
	reportStore: ReportStore
	meta: Meta
	report: Report
	pull: Pull
}

type State =
	| {status: 'idle'}
	| {status: 'working', message: string}
	| {status: 'done', result: BroResult}
	| {status: 'error', message: string}

/** "Bro this pull": analyses the crew in this pull and saves Bro's facts file. */
export function BroButton({reportStore, meta, report, pull}: BroButtonProps) {
	const [state, setState] = useState<State>({status: 'idle'})

	const onClick = useCallback(() => {
		setState({status: 'working', message: 'Starting...'})
		exportPullForBro({
			reportStore,
			pullMeta: meta,
			report,
			pull,
			onProgress: message => setState({status: 'working', message}),
		})
			.then(result => setState({status: 'done', result}))
			.catch(error => setState({status: 'error', message: error instanceof Error ? error.message : String(error)}))
	}, [reportStore, meta, report, pull])

	return (
		<div style={{marginBottom: '1em'}}>
			<Button
				color="purple"
				icon="fire"
				content="Bro this pull"
				loading={state.status === 'working'}
				disabled={state.status === 'working'}
				onClick={onClick}
			/>
			{state.status === 'working' && <span style={{marginLeft: '1em'}}>{state.message}</span>}
			{state.status === 'done' && (
				<Message positive size="small">
					<Message.Header>Saved for Bro ({state.result.players.join(', ')})</Message.Header>
					<p><code>{state.result.file}</code></p>
					<p>Drop that file in the Bro chat to get the PDF.</p>
					{state.result.notes.length > 0 && <ul>{state.result.notes.map((note, index) => <li key={index}>{note}</li>)}</ul>}
				</Message>
			)}
			{state.status === 'error' && <Message negative size="small">{state.message}</Message>}
		</div>
	)
}
