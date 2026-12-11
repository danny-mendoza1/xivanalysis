import assert from 'node:assert/strict'
import {test} from 'node:test'
import {applyRoster, buildPlayerStats, estimatePercentile, groupRanking, parseColour, rankForPercentile} from '../lib.mjs'
import {buildHtml} from '../template.mjs'

test('rankForPercentile maps percentiles to ranks and pages', () => {
	assert.deepEqual(rankForPercentile(99, 1000), {rank: 11, page: 1, index: 10})
	assert.deepEqual(rankForPercentile(50, 1000), {rank: 501, page: 6, index: 0})
	assert.deepEqual(rankForPercentile(1, 1000), {rank: 991, page: 10, index: 90})
	assert.deepEqual(rankForPercentile(50, 5), {rank: 4, page: 1, index: 3})
	assert.equal(rankForPercentile(1, 1).rank, 1)
})

test('estimatePercentile interpolates and clamps', () => {
	const curve = [{percentile: 99, amount: 30000}, {percentile: 50, amount: 20000}, {percentile: 10, amount: 10000}]
	assert.equal(estimatePercentile(20000, curve), 50)
	assert.equal(estimatePercentile(25000, curve), 75)
	assert.equal(estimatePercentile(31000, curve), 100)
	assert.equal(estimatePercentile(5000, curve), 5)
	assert.equal(estimatePercentile(5000, []), null)
	assert.equal(parseColour(75), 'purple')
	assert.equal(parseColour(12), 'grey')
	assert.equal(parseColour(null), null)
})

const players = [
	{id: 1, name: 'Brother Deez', subType: 'Paladin', server: 'X'},
	{id: 2, name: 'Lord Nutz', subType: 'Reaper', server: 'X'},
	{id: 3, name: 'Zeke Rambo', subType: 'BlackMage', server: 'X'},
	{id: 4, name: 'Random Pug', subType: 'Bard', server: 'Y'},
]
const tables = {
	damageDone: {entries: [{id: 1, total: 6000000, activeTime: 290000}, {id: 2, total: 9000000, activeTime: 300000}, {id: 3, total: 9300000, activeTime: 299000}, {id: 4, total: 7000000}]},
	damageTaken: {entries: [{id: 1, total: 900000}, {id: 2, total: 150000}, {id: 3, total: 120000}]},
	deaths: {entries: [{id: 3, deathTime: 250000, killingBlow: {name: 'Floor is lava'}}]},
}

test('buildPlayerStats and groupRanking', () => {
	const stats = buildPlayerStats({players, ...tables, durationMs: 300000})
	assert.equal(stats[0].dps, 20000)
	assert.equal(stats[0].activeTimePercent, 97)
	assert.deepEqual(stats[2].deaths, [{atSeconds: 250, killedBy: 'Floor is lava'}])
	assert.equal(stats[3].damageTaken, 0)
	const ranking = groupRanking(stats.slice(0, 3))
	assert.deepEqual(ranking.byDpsHighestFirst, ['Zeke Rambo', 'Lord Nutz', 'Brother Deez'])
	assert.deepEqual(ranking.byDeathsFewestFirst, ['Brother Deez', 'Lord Nutz', 'Zeke Rambo'])
})

test('applyRoster matches names case-insensitively', () => {
	const roster = {players: [{name: 'zeke rambo', nickname: 'Zeke', relationship: 'friend', treatment: 'harsh'}]}
	const result = applyRoster([{name: 'Zeke Rambo'}, {name: 'Random Pug'}], roster)
	assert.equal(result[0].roster.nickname, 'Zeke')
	assert.equal(result[1].roster, null)
})

test('template escapes verdict text', () => {
	const facts = {
		fight: {encounter: 'Boss', difficulty: 'Normal', kill: true, duration: '5:00', date: '2026-12-11'},
		roster: [{name: 'Zeke Rambo', job: 'BlackMage', dps: 1, deaths: [], damageTaken: 0, publicComparison: {available: false}}],
		comparisonMode: 'group-only', source: {reportCode: 'abc', fightId: 1},
	}
	const html = buildHtml(facts, {title: '<b>t</b>', headline: 'h', players: [{name: 'Zeke Rambo', grade: 'F', oneLiner: 'x', roast: 'y', fixThis: []}], signoff: 's'})
	assert.ok(html.includes('&lt;b&gt;t&lt;/b&gt;'))
	assert.ok(html.includes('Black Mage'))
})
