// One-page HTML layout for a Bro verdict. Pure function of (facts, verdict).

const escape = value => String(value ?? '')
	.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const JOB_NAMES = {
	DarkKnight: 'Dark Knight', WhiteMage: 'White Mage', BlackMage: 'Black Mage',
	RedMage: 'Red Mage', BlueMage: 'Blue Mage',
}
const jobName = job => JOB_NAMES[job] ?? job ?? ''
const number = value => value == null ? '–' : Number(value).toLocaleString('en-US')

const PARSE_COLOURS = {
	grey: '#9a9a9a', green: '#1eff00', blue: '#0070ff', purple: '#a335ee',
	orange: '#ff8000', pink: '#e268a8', gold: '#e5cc80',
}
const GRADE_COLOURS = {S: '#e5cc80', A: '#ff8000', B: '#a335ee', C: '#0070ff', D: '#1eff00', F: '#9a9a9a'}

function statLine(player) {
	const pub = player.publicComparison
	const percentile = pub?.available && pub.estimatedPercentile != null
		? `<span class="parse" style="color:${PARSE_COLOURS[pub.parseColour] ?? '#fff'}">~${pub.estimatedPercentile}th pct</span>`
		: '<span class="parse muted">no public curve</span>'
	return `
		<div class="stats">
			<div><b>${number(player.dps)}</b><small>DPS</small></div>
			<div>${percentile}<small>vs public ${escape(jobName(player.job))}s</small></div>
			<div><b>${player.deaths.length}</b><small>deaths</small></div>
			<div><b>${number(player.damageTaken)}</b><small>dmg taken</small></div>
		</div>`
}

function playerCard(facts, verdictPlayer) {
	const player = facts.roster.find(candidate => candidate.name === verdictPlayer.name)
	const grade = String(verdictPlayer.grade ?? '?').toUpperCase().slice(0, 2)
	return `
		<section class="card">
			<div class="grade" style="border-color:${GRADE_COLOURS[grade[0]] ?? '#888'};color:${GRADE_COLOURS[grade[0]] ?? '#fff'}">${escape(grade)}</div>
			<div class="body">
				<h2>${escape(verdictPlayer.name)} <span class="job">${escape(jobName(player?.job))}</span></h2>
				<p class="oneliner">“${escape(verdictPlayer.oneLiner)}”</p>
				${player ? statLine(player) : ''}
				<p class="roast">${escape(verdictPlayer.roast)}</p>
				${(verdictPlayer.fixThis ?? []).length ? `<ul class="fix">${verdictPlayer.fixThis.map(tip => `<li>${escape(tip)}</li>`).join('')}</ul>` : ''}
			</div>
		</section>`
}

export function buildHtml(facts, verdict) {
	const fight = facts.fight
	const result = fight.kill
		? `<span class="kill">KILL</span>`
		: `<span class="wipe">WIPE${fight.bossHpRemainingPercent != null ? ` @ ${fight.bossHpRemainingPercent}%` : ''}</span>`
	const comparison = facts.comparisonMode === 'public-rankings'
		? 'Compared against public FF Logs rankings'
		: 'No public rankings. Bro is the global ranking now.'
	return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>${escape(verdict.title)}</title>
<style>
	@page { size: Letter; margin: 0 }
	* { box-sizing: border-box }
	body { margin: 0; width: 8.5in; min-height: 11in; padding: 0.45in 0.5in; font-family: "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
		background: radial-gradient(circle at 20% 0%, #2b1550 0%, #120a20 55%, #07050c 100%); color: #f2eefa; }
	header { border-bottom: 2px solid #e5cc80; padding-bottom: 10px; margin-bottom: 14px }
	.brand { font-size: 11px; letter-spacing: 3px; text-transform: uppercase; color: #e5cc80 }
	h1 { font-size: 30px; margin: 4px 0 6px; line-height: 1.1 }
	.meta { font-size: 12px; color: #c9bfe0; display: flex; gap: 14px; flex-wrap: wrap }
	.kill { color: #1eff00; font-weight: 700 } .wipe { color: #ff4d4d; font-weight: 700 }
	.headline { font-size: 15px; font-style: italic; margin: 10px 0 14px; color: #fff }
	.card { display: flex; gap: 14px; background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.12);
		border-radius: 10px; padding: 12px 14px; margin-bottom: 10px; page-break-inside: avoid }
	.grade { flex: 0 0 56px; height: 56px; border: 3px solid; border-radius: 50%; display: flex; align-items: center;
		justify-content: center; font-size: 26px; font-weight: 800 }
	.body { flex: 1 }
	h2 { margin: 0; font-size: 18px } .job { font-size: 12px; color: #c9bfe0; font-weight: 400; margin-left: 6px }
	.oneliner { margin: 3px 0 6px; color: #e5cc80; font-weight: 600; font-size: 13.5px }
	.stats { display: flex; gap: 18px; margin: 4px 0 6px }
	.stats div { display: flex; flex-direction: column; font-size: 14px } .stats small { font-size: 10px; color: #a99fc0; text-transform: uppercase }
	.parse { font-weight: 700 } .muted { color: #8a809f; font-weight: 400 }
	.roast { margin: 4px 0; font-size: 12.5px; line-height: 1.4 }
	.fix { margin: 4px 0 0 0; padding-left: 18px; font-size: 11.5px; color: #c9e7ff } .fix li::marker { content: "➤ " }
	.rival { border-left: 4px solid #e268a8; padding: 8px 12px; background: rgba(226,104,168,0.08); font-size: 12.5px; margin: 6px 0 10px }
	.rival b { color: #e268a8 }
	footer { display: flex; justify-content: space-between; align-items: flex-end; font-size: 10px; color: #8a809f; margin-top: 8px }
	.signoff { font-size: 14px; color: #e5cc80; font-weight: 700 }
</style></head>
<body>
	<header>
		<div class="brand">Final Fantasy Bro: 2Bro 2Furious presents</div>
		<h1>${escape(verdict.title)}</h1>
		<div class="meta">
			<span>${escape(fight.encounter)} (${escape(fight.difficulty)})</span>
			<span>${result}</span>
			<span>${escape(fight.duration)}</span>
			<span>${escape(fight.date)}</span>
			<span>${escape(comparison)}</span>
		</div>
	</header>
	<p class="headline">${escape(verdict.headline)}</p>
	${(verdict.players ?? []).map(player => playerCard(facts, player)).join('')}
	${verdict.kingKy ? `<div class="rival"><b>The King Ky Standard:</b> ${escape(verdict.kingKy)}</div>` : ''}
	<footer>
		<div class="signoff">${escape(verdict.signoff)}</div>
		<div>FF Logs ${escape(facts.source.reportCode)} · fight ${escape(facts.source.fightId)}<br>Stats are from FF Logs. Opinions are Bro's.</div>
	</footer>
</body></html>`
}
