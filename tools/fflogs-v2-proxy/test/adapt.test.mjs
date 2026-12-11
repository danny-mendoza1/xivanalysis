import assert from 'node:assert/strict'
import {test} from 'node:test'
import {convertEvent, convertReportFights, friendlyActorIds, mergeHostilityStreams, v1ActorType} from '../adapt.mjs'
import {diffValues, summarizeEventDiff} from '../diff.mjs'

const v2Report = {
	title: 'Static night',
	startTime: 1700000000000,
	endTime: 1700003600000,
	owner: {name: 'Danny'},
	zone: {id: 68},
	masterData: {
		actors: [
			{id: 1, gameID: 0, name: 'Player One', type: 'Player', subType: 'WhiteMage', server: 'Gilgamesh', icon: 'WhiteMage', petOwner: null},
			{id: 2, gameID: 0, name: 'Player Two', type: 'Player', subType: 'Scholar', server: 'Gilgamesh', icon: 'Scholar', petOwner: null},
			{id: 3, gameID: 1001, name: 'Eos', type: 'Pet', subType: 'Pet', server: null, icon: 'Pet', petOwner: 2},
			{id: 4, gameID: 0, name: 'Limit Break', type: 'NPC', subType: 'LimitBreak', server: null, icon: 'LimitBreak', petOwner: null},
			{id: 10, gameID: 15000, name: 'Big Boss', type: 'NPC', subType: 'Boss', server: null, icon: 'Boss', petOwner: null},
			{id: 11, gameID: 15001, name: 'Add', type: 'NPC', subType: 'NPC', server: null, icon: 'NPC', petOwner: null},
		],
		abilities: [
			{gameID: 7, name: 'attack', icon: '000000-000101.png', type: '128'},
			{gameID: 1000049, name: 'Dia', icon: 'dia.png', type: '64'},
		],
	},
	fights: [
		{
			id: 1, encounterID: 0, name: 'Trash', startTime: 0, endTime: 30000, combatTime: null,
			kill: null, bossPercentage: null, fightPercentage: null, difficulty: null, size: null,
			standardComposition: null, lastPhase: null, gameZone: {id: 1000, name: 'Somewhere'},
			friendlyPlayers: [1], friendlyNPCs: [], friendlyPets: [], enemyNPCs: [{id: 11, gameID: 15001, instanceCount: 3, groupCount: 1, petOwner: null}], enemyPets: [],
		},
		{
			id: 2, encounterID: 101, name: 'Big Boss', startTime: 60000, endTime: 600000, combatTime: 530000,
			kill: false, bossPercentage: 12.34, fightPercentage: 45.67, difficulty: 101, size: 8,
			standardComposition: true, lastPhase: 2, gameZone: {id: 1234, name: 'The Arena'},
			friendlyPlayers: [1, 2], friendlyNPCs: [{id: 4, gameID: 0, instanceCount: 1, groupCount: 1, petOwner: null}],
			friendlyPets: [{id: 3, gameID: 1001, instanceCount: 1, groupCount: 1, petOwner: 2}],
			enemyNPCs: [{id: 10, gameID: 15000, instanceCount: 1, groupCount: 1, petOwner: null}], enemyPets: [],
		},
	],
}

test('actor types map to v1 names', () => {
	assert.equal(v1ActorType({type: 'Player', subType: 'Pictomancer'}), 'Pictomancer')
	assert.equal(v1ActorType({type: 'NPC', subType: 'Boss'}), 'Boss')
	assert.equal(v1ActorType({type: 'NPC', subType: 'NPC'}), 'NPC')
	assert.equal(v1ActorType({type: 'NPC', subType: 'LimitBreak'}), 'LimitBreak')
	assert.equal(v1ActorType({type: 'Pet', subType: 'Pet'}), 'Pet')
	assert.equal(v1ActorType({type: 'Player', subType: 'SomethingNew'}), 'Unknown')
})

test('report fights convert to the v1 shape', () => {
	const v1 = convertReportFights(v2Report)
	assert.equal(v1.title, 'Static night')
	assert.equal(v1.start, 1700000000000)
	assert.equal(v1.end, 1700003600000)
	assert.equal(v1.owner, 'Danny')
	assert.equal(v1.zone, 68)
	assert.equal(v1.lang, 'en')
	assert.equal(v1.processing, false)

	assert.deepEqual(v1.fights[0], {
		id: 1, boss: 0, name: 'Trash', zoneID: 1000, zoneName: 'Somewhere', start_time: 0, end_time: 30000,
	})
	assert.deepEqual(v1.fights[1], {
		id: 2, boss: 101, name: 'Big Boss', zoneID: 1234, zoneName: 'The Arena',
		lastPhaseForPercentageDisplay: 2, difficulty: 101, bossPercentage: 1234, fightPercentage: 4567,
		kill: false, size: 8, standardComposition: true, start_time: 60000, end_time: 600000, combatTime: 530000,
	})

	assert.deepEqual(v1.friendlies.map(actor => [actor.id, actor.type, actor.fights]), [
		[1, 'WhiteMage', [{id: 1}, {id: 2}]],
		[2, 'Scholar', [{id: 2}]],
		[4, 'LimitBreak', [{id: 2, instances: 1, groups: 1}]],
	])
	assert.deepEqual(v1.enemies.map(actor => [actor.id, actor.guid, actor.type, actor.fights]), [
		[11, 15001, 'NPC', [{id: 1, instances: 3, groups: 1}]],
		[10, 15000, 'Boss', [{id: 2, instances: 1, groups: 1}]],
	])
	assert.deepEqual(v1.friendlyPets.map(actor => [actor.id, actor.petOwner, actor.type]), [[3, 2, 'Pet']])
	assert.deepEqual(v1.enemyPets, [])
	assert.equal(v1.friendlies[0].petOwner, undefined)
})

test('events convert to the v1 shape', () => {
	const v1 = convertReportFights(v2Report)
	const context = {
		abilitiesById: new Map(v2Report.masterData.abilities.map(ability => [ability.gameID, ability])),
		friendlyIds: friendlyActorIds(v1),
	}

	const damage = convertEvent({
		timestamp: 61000, type: 'damage', sourceID: 1, targetID: 10, abilityGameID: 7, fight: 2,
		hitType: 1, amount: 1234, packetID: 99,
		resourceActor: 2, hitPoints: 900, maxHitPoints: 1000, absorb: 0, x: 10000, y: 10050, facing: -157,
		classResources: [{amount: 10000, max: 10000, type: 0}], mapID: 5, itemLevel: 700,
	}, context)
	assert.deepEqual(damage, {
		timestamp: 61000, type: 'damage', sourceID: 1, targetID: 10, fight: 2,
		hitType: 1, amount: 1234, packetID: 99,
		ability: {guid: 7, name: 'attack', type: 128, abilityIcon: '000000-000101.png'},
		targetResources: {hitPoints: 900, maxHitPoints: 1000, absorb: 0, x: 10000, y: 10050, facing: -157, mapID: 5, itemLevel: 700, mp: 10000, maxMP: 10000, tp: 0, maxTP: 0},
		sourceIsFriendly: true, targetIsFriendly: false,
	})

	const petHeal = convertEvent({timestamp: 1, type: 'heal', sourceID: 3, targetID: 2, abilityGameID: 404}, context)
	assert.equal(petHeal.sourceIsFriendly, true)
	assert.equal(petHeal.targetIsFriendly, true)
	assert.deepEqual(petHeal.ability, {guid: 404, name: '', type: 0, abilityIcon: ''})

	const noSource = convertEvent({timestamp: 1, type: 'limitbreakupdate', value: 1000, bars: 3}, context)
	assert.deepEqual(noSource, {timestamp: 1, type: 'limitbreakupdate', value: 1000, bars: 3, sourceIsFriendly: false, targetIsFriendly: false})

	const dispel = convertEvent({timestamp: 1, type: 'dispel', sourceID: 1, targetID: 2, abilityGameID: 7, extraAbilityGameID: 1000049, isBuff: false}, context)
	assert.equal(dispel.extraAbility.name, 'Dia')
	assert.equal('extraAbilityGameID' in dispel, false)

	// An already-v1-shaped event passes through unchanged apart from friendliness flags.
	const v1Shaped = {timestamp: 2, type: 'cast', sourceID: 1, targetID: 10, sourceIsFriendly: true, targetIsFriendly: false, ability: {guid: 7, name: 'x', type: 128, abilityIcon: 'i'}}
	assert.deepEqual(convertEvent(v1Shaped, context), v1Shaped)
})

test('hostility streams merge by timestamp and drop exact duplicates only', () => {
	const shared = {timestamp: 5, type: 'limitbreakupdate', value: 1}
	const friendly = [
		{timestamp: 1, type: 'cast', sourceID: 1},
		{...shared},
		{timestamp: 5, type: 'cast', sourceID: 2},
		{timestamp: 9, type: 'cast', sourceID: 1},
	]
	const enemy = [
		{timestamp: 0, type: 'cast', sourceID: 10},
		{timestamp: 5, type: 'cast', sourceID: 10},
		{...shared},
		{timestamp: 12, type: 'cast', sourceID: 10},
	]
	assert.deepEqual(mergeHostilityStreams(friendly, enemy).map(event => `${event.timestamp}:${event.type}:${event.sourceID}`), [
		'0:cast:10',
		'1:cast:1',
		'5:limitbreakupdate:undefined',
		'5:cast:2',
		'5:cast:10',
		'9:cast:1',
		'12:cast:10',
	])
})

test('diff helpers report field and count differences', () => {
	assert.deepEqual(diffValues({a: 1, b: {c: 2}}, {a: 1, b: {c: 3}, d: 4}), ['b.c: 2 -> 3', 'd: (missing) -> 4'])

	const a = [{timestamp: 1, type: 'cast', sourceID: 1, ability: {guid: 7}}, {timestamp: 2, type: 'damage', sourceID: 1, amount: 5, ability: {guid: 7}}]
	const b = [{timestamp: 1, type: 'cast', sourceID: 1, ability: {guid: 7}}, {timestamp: 2, type: 'damage', sourceID: 1, amount: 6, ability: {guid: 7}}]
	const summary = summarizeEventDiff(a, b)
	assert.ok(summary.includes('events only in v1: 0, only in proxy: 0'))
	assert.ok(summary.includes('  amount: 1'))
	assert.ok(summary.includes('event order: identical'))
})
