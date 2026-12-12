// HTML layout for a Bro report: a cover page (the lure) plus one coaching page
// per roster player. Pure function of (facts, verdict). Grades are enforced
// here from the score and the roster cap, whatever the verdict says.
import {enforceGrade} from './lib.mjs'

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
const gradeColour = grade => ({A: '#e5cc80', B: '#a335ee', C: '#0070ff', D: '#1eff00', F: '#9a9a9a'})[grade[0]] ?? '#888'

/** Merge verdict players with their facts and enforced grades. */
export function resolvePlayers(facts, verdict) {
	return (verdict.players ?? []).map(verdictPlayer => {
		const player = facts.roster.find(candidate => candidate.name === verdictPlayer.name)
		const maxGrade = player?.roster?.maxGrade ?? player?.grading?.maxGrade ?? null
		return {verdict: verdictPlayer, facts: player, ...enforceGrade(verdictPlayer.score, maxGrade)}
	})
}

function percentileHtml(player) {
	const pub = player?.publicComparison
	if (pub?.topOnly) { return `<span class="parse muted">n/a</span>` }
	return pub?.available && pub.estimatedPercentile != null
		? `<span class="parse" style="color:${PARSE_COLOURS[pub.parseColour] ?? '#fff'}">~${pub.estimatedPercentile}th</span>`
		: '<span class="parse muted">n/a</span>'
}

function statLine(player) {
	if (player == null) { return '' }
	return `
		<div class="stats">
			<div><b>${number(player.dps)}</b><small>DPS</small></div>
			${player.party ? `<div><b>#${player.party.partyDpsRank}/${player.party.partySize}</b><small>party DPS rank</small></div>` : ''}
			${player.publicComparison?.topOnly ? '' : `<div>${percentileHtml(player)}<small>pct vs public ${escape(jobName(player.job))}s</small></div>`}
			<div><b>${player.deaths.length}</b><small>deaths</small></div>
			<div><b>${number(player.damageTaken)}</b><small>dmg taken</small></div>
			${player.activeTimePercent != null ? `<div><b>${player.activeTimePercent}%</b><small>active time</small></div>` : ''}
		</div>`
}

function gradeBadge({grade, score}, size = 'normal') {
	return `<div class="grade ${size}" style="border-color:${gradeColour(grade)};color:${gradeColour(grade)}">
		<span class="letter">${escape(grade)}</span><span class="score">${score}/100</span></div>`
}

function coverCard(resolved) {
	const {verdict: v, facts: player, capped} = resolved
	return `
		<section class="card">
			${gradeBadge(resolved)}
			<div class="body">
				<h2>${escape(v.name)} <span class="job">${escape(jobName(player?.job))}</span></h2>
				<p class="oneliner">“${escape(v.oneLiner)}”</p>
				${statLine(player)}
				<p class="roast">${escape(v.summaryRoast ?? v.roast)}</p>
				${capped ? `<p class="capped">Grade capped at ${escape(resolved.grade)}. ${escape(v.gradeExcuse ?? 'Bro has his reasons.')}</p>` : ''}
			</div>
		</section>`
}

function list(items) {
	return `<ul>${(items ?? []).map(item => `<li>${escape(item)}</li>`).join('')}</ul>`
}

function breakdownTable(player) {
	const casts = player?.breakdown?.casts ?? []
	const abilities = player?.breakdown?.topDamageAbilities ?? []
	if (casts.length === 0 && abilities.length === 0) { return '' }
	return `
		<div class="breakdown">
			${abilities.length ? `<div><h4>Damage by ability</h4><table>${abilities.slice(0, 8).map(a =>
				`<tr><td>${escape(a.name)}</td><td class="num">${a.sharePercent}%</td></tr>`).join('')}</table></div>` : ''}
			${casts.length ? `<div><h4>Casts</h4><table>${casts.slice(0, 8).map(c =>
				`<tr><td>${escape(c.name)}</td><td class="num">${c.casts}</td></tr>`).join('')}</table></div>` : ''}
		</div>`
}

function coachingPage(resolved) {
	const {verdict: v, facts: player} = resolved
	const coaching = v.coaching ?? {}
	const focus = coaching.focusFirst ?? {}
	const pub = player?.publicComparison
	const benchmark = pub?.available && pub.topOnly
		? `Public top 100 ${escape(jobName(player?.job))}s: median ${number(pub.medianDps)} DPS · best ${number(pub.bestInWorld?.dps)} DPS`
		: pub?.available
		? `Job median ${number(pub.medianDps)} DPS · top 1% ${number(pub.top1PercentDps)} DPS · ${number(pub.rankedKillsForJob)} ranked kills`
		: 'No public benchmark for this fight'
	return `
		<div class="page coach">
			<header class="coach-head">
				${gradeBadge(resolved, 'big')}
				<div>
					<div class="brand">Bro's coaching notes</div>
					<h1>${escape(v.name)} <span class="job">${escape(jobName(player?.job))}</span></h1>
					<p class="oneliner">“${escape(v.oneLiner)}”</p>
				</div>
			</header>
			${statLine(player)}
			<p class="benchmark">${escape(benchmark)}</p>
			<section class="focus">
				<h3>Focus on this first</h3>
				<p class="what">${escape(focus.what)}</p>
				${focus.why ? `<p><b>Why:</b> ${escape(focus.why)}</p>` : ''}
				${focus.how ? `<p><b>How:</b> ${escape(focus.how)}</p>` : ''}
			</section>
			<div class="columns">
				<section class="well"><h3>What you did well</h3>${list(coaching.didWell)}</section>
				<section class="poorly"><h3>What you did poorly</h3>${list(coaching.didPoorly)}</section>
			</div>
			${breakdownTable(player)}
		</div>`
}

export function buildHtml(facts, verdict) {
	const fight = facts.fight
	const players = resolvePlayers(facts, verdict)
	const result = fight.kill
		? '<span class="kill">KILL</span>'
		: `<span class="wipe">WIPE${fight.bossHpRemainingPercent != null ? ` @ ${fight.bossHpRemainingPercent}%` : ''}</span>`
	const comparison = facts.comparisonMode === 'public-rankings'
		? 'Compared against public FF Logs rankings'
		: 'No public rankings. Bro is the global ranking now.'
	return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>${escape(verdict.title)}</title>
<style>
	@page { size: Letter; margin: 0 }
	* { box-sizing: border-box }
	body { margin: 0; font-family: "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #f2eefa; background: #07050c }
	.page { width: 8.5in; height: 11in; padding: 0.45in 0.5in; overflow: hidden; page-break-after: always; position: relative;
		background: radial-gradient(circle at 20% 0%, #2b1550 0%, #120a20 55%, #07050c 100%) }
	.page:last-child { page-break-after: auto }
	.brand { font-size: 11px; letter-spacing: 3px; text-transform: uppercase; color: #e5cc80 }
	h1 { font-size: 28px; margin: 4px 0 6px; line-height: 1.1 }
	.cover header { border-bottom: 2px solid #e5cc80; padding-bottom: 10px; margin-bottom: 12px }
	.meta { font-size: 12px; color: #c9bfe0; display: flex; gap: 14px; flex-wrap: wrap }
	.kill { color: #1eff00; font-weight: 700 } .wipe { color: #ff4d4d; font-weight: 700 }
	.headline { font-size: 15px; font-style: italic; margin: 8px 0 12px; color: #fff }
	.card { display: flex; gap: 14px; background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.12);
		border-radius: 10px; padding: 12px 14px; margin-bottom: 10px }
	.grade { flex: 0 0 auto; width: 70px; height: 70px; border: 3px solid; border-radius: 50%; display: flex; flex-direction: column;
		align-items: center; justify-content: center; line-height: 1 }
	.grade .letter { font-size: 26px; font-weight: 800 } .grade .score { font-size: 11px; margin-top: 3px; font-weight: 600 }
	.grade.big { width: 96px; height: 96px } .grade.big .letter { font-size: 38px } .grade.big .score { font-size: 13px }
	.body { flex: 1 }
	h2 { margin: 0; font-size: 18px } .job { font-size: 12px; color: #c9bfe0; font-weight: 400; margin-left: 6px }
	.oneliner { margin: 3px 0 6px; color: #e5cc80; font-weight: 600; font-size: 13.5px }
	.stats { display: flex; gap: 18px; margin: 4px 0 6px }
	.stats div { display: flex; flex-direction: column; font-size: 14px } .stats small { font-size: 9.5px; color: #a99fc0; text-transform: uppercase }
	.parse { font-weight: 700 } .muted { color: #8a809f; font-weight: 400 }
	.roast { margin: 4px 0; font-size: 12.5px; line-height: 1.4 }
	.capped { margin: 4px 0 0; font-size: 11px; color: #ff9b9b; font-style: italic }
	.rival { border-left: 4px solid #e268a8; padding: 8px 12px; background: rgba(226,104,168,0.08); font-size: 12.5px; margin: 6px 0 10px }
	.rival b { color: #e268a8 }
	.cover footer { position: absolute; left: 0.5in; right: 0.5in; bottom: 0.4in; display: flex; justify-content: space-between;
		align-items: flex-end; font-size: 10px; color: #8a809f }
	.signoff { font-size: 14px; color: #e5cc80; font-weight: 700 }
	.toc { font-size: 11px; color: #a99fc0; margin-top: 4px }
	.coach-head { display: flex; gap: 18px; align-items: center; border-bottom: 2px solid #e5cc80; padding-bottom: 10px; margin-bottom: 10px }
	.coach-head h1 { margin: 2px 0 } .coach-head .oneliner { margin: 2px 0 0 }
	.benchmark { font-size: 11px; color: #a99fc0; margin: 0 0 12px }
	h3 { margin: 0 0 6px; font-size: 13px; text-transform: uppercase; letter-spacing: 1.5px }
	.focus { background: rgba(229,204,128,0.1); border: 1px solid #e5cc80; border-radius: 10px; padding: 12px 14px; margin-bottom: 12px; font-size: 12.5px; line-height: 1.45 }
	.focus h3 { color: #e5cc80 } .focus p { margin: 4px 0 } .focus .what { font-size: 15px; font-weight: 700; color: #fff }
	.columns { display: flex; gap: 12px; margin-bottom: 12px }
	.columns section { flex: 1; border-radius: 10px; padding: 10px 12px; font-size: 12px; line-height: 1.45 }
	.well { background: rgba(30,255,0,0.06); border: 1px solid rgba(30,255,0,0.35) } .well h3 { color: #6dff5a }
	.poorly { background: rgba(255,77,77,0.07); border: 1px solid rgba(255,77,77,0.4) } .poorly h3 { color: #ff8080 }
	.columns ul { margin: 0; padding-left: 16px } .columns li { margin-bottom: 5px }
	.breakdown { display: flex; gap: 16px; font-size: 11px }
	.breakdown > div { flex: 1 } .breakdown h4 { margin: 0 0 4px; font-size: 10.5px; color: #a99fc0; text-transform: uppercase; letter-spacing: 1px }
	.breakdown table { width: 100%; border-collapse: collapse } .breakdown td { padding: 2px 4px; border-bottom: 1px solid rgba(255,255,255,0.08) }
	.num { text-align: right; font-variant-numeric: tabular-nums }
</style></head>
<body>
	<div class="page cover">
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
		${players.map(coverCard).join('')}
		${verdict.kingKy ? `<div class="rival"><b>The King Ky Standard:</b> ${escape(verdict.kingKy)}</div>` : ''}
		<footer>
			<div><div class="signoff">${escape(verdict.signoff)}</div><div class="toc">Personal coaching notes on the next pages.</div></div>
			<div>FF Logs ${escape(facts.source.reportCode)} · fight ${escape(facts.source.fightId)}<br>Stats are from FF Logs. Opinions are Bro's.</div>
		</footer>
	</div>
	${players.map(coachingPage).join('')}
</body></html>`
}
