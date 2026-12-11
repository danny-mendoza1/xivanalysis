import assert from 'node:assert/strict'
import {test} from 'node:test'
import {baselineScore, enforceGrade, maxScoreFor, scoreToGrade} from '../lib.mjs'
import {buildHtml, resolvePlayers} from '../template.mjs'

test('score to letter grade', () => {
	assert.equal(scoreToGrade(100), 'A+')
	assert.equal(scoreToGrade(93), 'A')
	assert.equal(scoreToGrade(89), 'B+')
	assert.equal(scoreToGrade(87), 'B+')
	assert.equal(scoreToGrade(86), 'B')
	assert.equal(scoreToGrade(60), 'D-')
	assert.equal(scoreToGrade(59), 'F')
	assert.equal(maxScoreFor('B+'), 89)
	assert.equal(maxScoreFor('A+'), 100)
})

test('grade cap is enforced and letter always matches score', () => {
	assert.deepEqual(enforceGrade(98, 'B+'), {score: 89, grade: 'B+', capped: true})
	assert.deepEqual(enforceGrade(85, 'B+'), {score: 85, grade: 'B', capped: false})
	assert.deepEqual(enforceGrade(98, null), {score: 98, grade: 'A+', capped: false})
	assert.deepEqual(enforceGrade(150, null), {score: 100, grade: 'A+', capped: false})
	assert.deepEqual(enforceGrade('nonsense', null), {score: 0, grade: 'F', capped: false})
})

test('baseline score from percentile, group standing and deaths', () => {
	assert.equal(baselineScore({name: 'a', deaths: [], publicComparison: {estimatedPercentile: 50}}, []), 78)
	assert.equal(baselineScore({name: 'a', deaths: [{}], publicComparison: {estimatedPercentile: 99}}, []), 92)
	assert.equal(baselineScore({name: 'b', deaths: [], publicComparison: {available: false}}, ['a', 'b', 'c']), 78)
	assert.equal(baselineScore({name: 'c', deaths: [], publicComparison: {available: false}}, ['a', 'b', 'c']), 70)
})

test('template applies the Zeke cap even if the verdict says otherwise', () => {
	const facts = {
		fight: {encounter: 'Boss', difficulty: 'Normal', kill: true, duration: '5:00', date: '2026-12-11'},
		roster: [{name: 'Zeke Rambo', job: 'BlackMage', dps: 1, deaths: [], damageTaken: 0,
			publicComparison: {available: false}, roster: {maxGrade: 'B+'}}],
		comparisonMode: 'group-only', source: {reportCode: 'abc', fightId: 1},
	}
	const verdict = {title: '<b>t</b>', headline: 'h', signoff: 's', players: [{name: 'Zeke Rambo', score: 99, gradeExcuse: 'He knows why.',
		oneLiner: 'x', summaryRoast: 'y', coaching: {didWell: ['w'], didPoorly: ['p'], focusFirst: {what: 'f', why: 'y', how: 'h'}}}]}
	const [resolved] = resolvePlayers(facts, verdict)
	assert.equal(resolved.grade, 'B+')
	assert.equal(resolved.score, 89)
	const html = buildHtml(facts, verdict)
	assert.ok(html.includes('&lt;b&gt;t&lt;/b&gt;'))
	assert.ok(html.includes('89/100'))
	assert.ok(!html.includes('99/100'))
	assert.ok(html.includes('He knows why.'))
	assert.ok(html.includes('What you did well'))
})
