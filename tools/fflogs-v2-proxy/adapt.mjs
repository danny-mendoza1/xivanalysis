// Pure, deterministic converters from FF Logs v2 GraphQL data to the v1 REST
// shapes that xivanalysis reads (see src/reportSources/legacyFflogs/eventTypes.ts).
// No network or clock access in here, so it can be unit tested with fixtures.

// v1 ActorType values xivanalysis knows about.
const PLAYER_TYPES = new Set([
	'Paladin', 'Warrior', 'DarkKnight', 'Gunbreaker',
	'WhiteMage', 'Scholar', 'Astrologian', 'Sage',
	'Monk', 'Dragoon', 'Ninja', 'Viper', 'Beastmaster', 'Samurai', 'Reaper',
	'Bard', 'Machinist', 'Dancer',
	'BlackMage', 'Summoner', 'RedMage', 'Pictomancer', 'BlueMage',
])

/** Map a v2 masterData actor to the v1 `type` string. */
export function v1ActorType(actor) {
	if (actor.type === 'LimitBreak' || actor.subType === 'LimitBreak') { return 'LimitBreak' }
	if (actor.type === 'Pet') { return 'Pet' }
	if (PLAYER_TYPES.has(actor.subType)) { return actor.subType }
	if (actor.subType === 'Boss') { return 'Boss' }
	if (actor.type === 'Player') { return 'Unknown' }
	return 'NPC'
}

/** v1 used integer hundredths for percentages (45.32% -> 4532). */
const toHundredths = value => value == null ? undefined : Math.round(value * 100)

function dropUndefined(object) {
	for (const key of Object.keys(object)) {
		if (object[key] === undefined) { delete object[key] }
	}
	return object
}

export function convertFight(fight) {
	return dropUndefined({
		id: fight.id,
		boss: fight.encounterID,
		name: fight.name,
		zoneID: fight.gameZone?.id ?? 0,
		zoneName: fight.gameZone?.name ?? '',
		lastPhaseForPercentageDisplay: fight.lastPhase ?? undefined,
		difficulty: fight.difficulty ?? undefined,
		bossPercentage: toHundredths(fight.bossPercentage),
		fightPercentage: toHundredths(fight.fightPercentage),
		kill: fight.kill ?? undefined,
		size: fight.size ?? undefined,
		standardComposition: fight.standardComposition ?? undefined,
		start_time: fight.startTime,
		end_time: fight.endTime,
		combatTime: fight.combatTime ?? undefined,
	})
}

/**
 * Build the v1 `report/fights/{code}` response from a v2 report.
 * Expects `report` to contain title, startTime, endTime, owner, zone,
 * fights and masterData.actors (see queries in v2.mjs).
 */
export function convertReportFights(report, {lang = 'en'} = {}) {
	const actorsById = new Map(report.masterData.actors.map(actor => [actor.id, actor]))

	// Per-list accumulation of fight appearances, keyed by actor id.
	const lists = {
		friendlies: new Map(),
		enemies: new Map(),
		friendlyPets: new Map(),
		enemyPets: new Map(),
	}

	function appear(listName, actorId, fightInstance) {
		const actor = actorsById.get(actorId)
		if (actor == null) { return }
		const list = lists[listName]
		let entry = list.get(actorId)
		if (entry == null) {
			entry = dropUndefined({
				guid: actor.gameID ?? 0,
				id: actor.id,
				name: actor.name,
				type: v1ActorType(actor),
				server: actor.server ?? undefined,
				icon: actor.icon ?? undefined,
				petOwner: listName.endsWith('Pets') ? (actor.petOwner ?? undefined) : undefined,
				fights: [],
			})
			list.set(actorId, entry)
		}
		entry.fights.push(fightInstance)
	}

	const npcInstance = (fightId, npc) => dropUndefined({
		id: fightId,
		instances: npc.instanceCount ?? undefined,
		groups: npc.groupCount ?? undefined,
	})

	for (const fight of report.fights) {
		for (const playerId of fight.friendlyPlayers ?? []) {
			appear('friendlies', playerId, {id: fight.id})
		}
		for (const npc of fight.friendlyNPCs ?? []) {
			appear('friendlies', npc.id, npcInstance(fight.id, npc))
		}
		for (const npc of fight.enemyNPCs ?? []) {
			appear('enemies', npc.id, npcInstance(fight.id, npc))
		}
		for (const pet of fight.friendlyPets ?? []) {
			appear('friendlyPets', pet.id, npcInstance(fight.id, pet))
		}
		for (const pet of fight.enemyPets ?? []) {
			appear('enemyPets', pet.id, npcInstance(fight.id, pet))
		}
	}

	return {
		title: report.title,
		owner: report.owner?.name ?? '',
		start: report.startTime,
		end: report.endTime,
		zone: report.zone?.id ?? 0,
		lang,
		fights: report.fights.map(convertFight),
		friendlies: [...lists.friendlies.values()],
		enemies: [...lists.enemies.values()],
		friendlyPets: [...lists.friendlyPets.values()],
		enemyPets: [...lists.enemyPets.values()],
		phases: [],
		processing: false,
	}
}

/** Set of actor ids that count as friendly (players, friendly NPCs, friendly pets). */
export function friendlyActorIds(v1Fights) {
	const ids = new Set()
	for (const list of [v1Fights.friendlies, v1Fights.friendlyPets]) {
		for (const actor of list) { ids.add(actor.id) }
	}
	return ids
}

function convertAbility(gameId, abilitiesById) {
	const ability = abilitiesById.get(gameId)
	return {
		guid: gameId,
		name: ability?.name ?? '',
		type: ability?.type != null ? Number(ability.type) : 0,
		abilityIcon: ability?.icon ?? '',
	}
}

// Fields v2 flattens onto the event when includeResources is set.
const FLAT_RESOURCE_FIELDS = [
	'hitPoints', 'maxHitPoints', 'absorb', 'x', 'y', 'facing',
	'attackPower', 'spellPower', 'armor', 'mapID', 'itemLevel',
]

/**
 * v2 puts resources for ONE actor flat on the event, with `resourceActor`
 * (1 = source, 2 = target) and `classResources` for MP. v1 nests them in
 * sourceResources / targetResources. Converts in place.
 */
function nestResources(event) {
	if (event.resourceActor == null) { return }
	const resources = {}
	for (const field of FLAT_RESOURCE_FIELDS) {
		if (field in event) {
			resources[field] = event[field]
			delete event[field]
		}
	}
	const mana = (event.classResources ?? []).find(resource => resource.type === 0)
		?? event.classResources?.[0]
	resources.mp = mana?.amount ?? 0
	resources.maxMP = mana?.max ?? 0
	resources.tp = 0
	resources.maxTP = 0
	const key = event.resourceActor === 1 ? 'sourceResources' : 'targetResources'
	if (event[key] == null) { event[key] = resources }
	delete event.resourceActor
	delete event.classResources
}

/**
 * Convert one v2 event to the v1 shape. Returns a new object.
 * - abilityGameID -> ability {guid, name, type, abilityIcon}
 * - extraAbilityGameID -> extraAbility
 * - flattened resources -> sourceResources / targetResources
 * - adds sourceIsFriendly / targetIsFriendly
 */
export function convertEvent(v2Event, {abilitiesById, friendlyIds}) {
	const event = {...v2Event}

	if (event.abilityGameID != null && event.ability == null) {
		event.ability = convertAbility(event.abilityGameID, abilitiesById)
	}
	delete event.abilityGameID

	if (event.extraAbilityGameID != null && event.extraAbility == null) {
		event.extraAbility = convertAbility(event.extraAbilityGameID, abilitiesById)
	}
	delete event.extraAbilityGameID

	nestResources(event)

	if (event.sourceIsFriendly == null) {
		event.sourceIsFriendly = event.sourceID != null && friendlyIds.has(event.sourceID)
	}
	if (event.targetIsFriendly == null) {
		event.targetIsFriendly = event.targetID != null && friendlyIds.has(event.targetID)
	}

	return event
}

/**
 * v2 splits events by hostility (Friendlies / Enemies). v1 returned one
 * stream. Merge two timestamp-sorted lists, keeping friendly events first on
 * ties, and drop an enemy-list event only when an identical event with the
 * same timestamp is in the friendly list (source-less events can show up in
 * both).
 */
export function mergeHostilityStreams(friendlyEvents, enemyEvents) {
	const friendlyKeysByTimestamp = new Map()
	for (const event of friendlyEvents) {
		let keys = friendlyKeysByTimestamp.get(event.timestamp)
		if (keys == null) {
			keys = new Set()
			friendlyKeysByTimestamp.set(event.timestamp, keys)
		}
		keys.add(JSON.stringify(event))
	}
	const enemyOnly = enemyEvents.filter(event =>
		!friendlyKeysByTimestamp.get(event.timestamp)?.has(JSON.stringify(event)))

	const merged = []
	let f = 0
	let e = 0
	while (f < friendlyEvents.length || e < enemyOnly.length) {
		if (e >= enemyOnly.length
			|| (f < friendlyEvents.length && friendlyEvents[f].timestamp <= enemyOnly[e].timestamp)) {
			merged.push(friendlyEvents[f++])
		} else {
			merged.push(enemyOnly[e++])
		}
	}
	return merged
}
