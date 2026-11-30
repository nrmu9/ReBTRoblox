import { api, orNull } from "@/api"
import { BATCH, chunks } from "@/api/helpers"
import { everyMinute } from "@/platform/everyMinute"
import { delay, getJson } from "@/util"
import { isId, isRecord, str } from "@/api/check"
import { listIds } from "@/features/activity/lists"
import {
	announceChange,
	committed,
	gameSubject,
	getState,
	groupSubject,
	isFull,
	openDb,
	setState,
	type ActivityEvent,
} from "@/features/activity/store"
import { SETTINGS } from "@/platform/settings"
import { TRACKED_INTERVALS } from "@/features/activity/schedule"
import { factorOf } from "@/features/activity/speeds"
import { heldUntil, turnedAwayCount } from "@/platform/rateLimit"

// Checked from the background with read requests only; counts are kept as samples.

type NewEvent = Omit<ActivityEvent, "id">

const write = async (events: NewEvent[]) => {
	if (!events.length || (await isFull())) {
		return
	}

	const db = await openDb()
	const tx = db.transaction("events", "readwrite")

	for (const event of events) {
		tx.objectStore("events").add(event)
	}

	await committed(tx)
	announceChange(new Set(events.map((event) => event.userId)))
}

interface GameState {
	name: string
	placeId: number
	updated: string
}

const checkGames = async (universeIds: number[]) => {
	const events: NewEvent[] = []
	const now = Date.now()

	for (const batch of chunks(universeIds, BATCH.games)) {
		const [games, votes] = await Promise.all([
			orNull(api.games.details({ universeIds: batch })),
			orNull(api.games.votes({ universeIds: batch })),
		])
		const votesOf = new Map((votes ?? []).map((entry) => [entry.id, entry]))

		for (const game of games ?? []) {
			const userId = gameSubject(game.id)
			const before = await getState<GameState>(`game:${game.id}`)

			events.push(
				{ userId, at: now, kind: "sample", field: "players", after: game.playing ?? 0 },
				{ userId, at: now, kind: "sample", field: "visits", after: game.visits ?? 0 },
			)

			if (Number.isSafeInteger(game.favoritedCount)) {
				events.push({
					userId,
					at: now,
					kind: "sample",
					field: "favorites",
					after: game.favoritedCount,
				})
			}

			const vote = votesOf.get(game.id)

			if (vote) {
				events.push(
					{ userId, at: now, kind: "sample", field: "likes", after: vote.upVotes },
					{ userId, at: now, kind: "sample", field: "dislikes", after: vote.downVotes },
				)
			}

			if (before && before.updated !== game.updated && Date.parse(game.updated)) {
				events.push({
					userId,
					at: Date.parse(game.updated),
					exact: true,
					kind: "gameUpdated",
					after: { name: game.name },
				})
			}

			if (before && before.name !== game.name) {
				events.push({
					userId,
					at: now,
					kind: "profileChanged",
					field: "name",
					before: before.name,
					after: game.name,
				})
			}

			await setState(`game:${game.id}`, {
				name: game.name,
				placeId: game.rootPlaceId,
				updated: game.updated,
			})
		}
	}

	await write(events)
}

interface GroupState {
	name: string
	description: string
	shout: string | null
	shoutAt: string | null
	games?: number[]
}

const checkGroup = async (groupId: number) => {
	const group = await getJson(`https://groups.roblox.com/v1/groups/${groupId}`)

	const name = isRecord(group) ? str(group["name"]) : null

	if (!isRecord(group) || !name) {
		return
	}

	const userId = groupSubject(groupId)
	const before = await getState<GroupState>(`group:${groupId}`)
	const now = Date.now()
	const posted = isRecord(group["shout"]) ? group["shout"] : null
	const poster = posted && isRecord(posted["poster"]) ? posted["poster"] : null
	const shout = posted?.["body"] ? String(posted["body"]) : null
	const shoutAt = str(posted?.["updated"])
	const events: NewEvent[] = [
		{ userId, at: now, kind: "sample", field: "members", after: group["memberCount"] ?? 0 },
	]

	if (before && shout && (shout !== before.shout || shoutAt !== before.shoutAt)) {
		const at = Date.parse(shoutAt ?? "")

		events.push({
			userId,
			at: at || now,
			exact: !!at,
			kind: "shoutChanged",
			after: {
				body: shout,
				posterId: poster?.["userId"],
				posterName: poster?.["displayName"] || poster?.["username"],
			},
		})
	}

	for (const field of ["name", "description"] as const) {
		const value = String(group[field] ?? "")

		if (before && before[field] !== value) {
			events.push({
				userId,
				at: now,
				kind: "profileChanged",
				field,
				before: before[field],
				after: value,
			})
		}
	}

	await setState(`group:${groupId}`, {
		...before,
		name,
		description: String(group["description"] ?? ""),
		shout,
		shoutAt,
	})
	await write(events)
}

const checkGroupGames = async (groupId: number) => {
	const json = await getJson(
		`https://games.roblox.com/v2/groups/${groupId}/games?accessFilter=2&limit=50&sortOrder=Desc`,
	)

	const list = isRecord(json) ? json["data"] : null

	if (!Array.isArray(list)) {
		return
	}

	const games = list.filter(isRecord)

	const before = await getState<GroupState>(`group:${groupId}`)

	if (!before) {
		return
	}

	const known = before.games ? new Set(before.games) : null
	await setState(`group:${groupId}`, { ...before, games: games.map((game) => game["id"]).filter(isId) })

	if (!known) {
		return
	}

	await write(
		games
			.filter((game) => !isId(game["id"]) || !known.has(game["id"]))
			.map((game): NewEvent => {
				const created = Date.parse(String(game["created"]))
				const place = isRecord(game["rootPlace"]) ? game["rootPlace"] : null

				return {
					userId: groupSubject(groupId),
					at: created || Date.now(),
					exact: !!created,
					kind: "groupGameAdded",
					after: { id: game["id"], name: game["name"], placeId: place?.["id"] },
				}
			}),
	)
}

let running = false

const tick = async () => {
	const games = listIds("game")
	const groups = listIds("group")

	if (running || (!games.length && !groups.length) || heldUntil() > Date.now()) {
		return
	}

	running = true

	try {
		const due = (await getState<Record<string, number>>("trackChecks")) ?? {}
		const now = Date.now()
		const isDue = (key: string, every: number) => now - (due[key] ?? 0) >= every
		const turnedAway = turnedAwayCount()
		const ran: Array<[string, number | undefined]> = []

		const mark = (key: string) => {
			ran.push([key, due[key]])
			due[key] = now
		}

		// Due games still go together, a batch at a time.
		const dueGames = games.filter((id) =>
			isDue(`game:${id}`, TRACKED_INTERVALS.game * factorOf("game", id)),
		)

		if (dueGames.length) {
			dueGames.forEach((id) => mark(`game:${id}`))
			await checkGames(dueGames)
		}

		for (const groupId of groups) {
			if (turnedAwayCount() !== turnedAway) {
				break
			}

			const factor = factorOf("group", groupId)

			if (isDue(`group:${groupId}`, TRACKED_INTERVALS.group * factor)) {
				mark(`group:${groupId}`)
				await checkGroup(groupId)
			}

			if (isDue(`groupGames:${groupId}`, TRACKED_INTERVALS.groupGames * factor)) {
				mark(`groupGames:${groupId}`)
				await checkGroupGames(groupId)
			}
		}

		// Turned away: what ran stays due for after the hold.
		if (turnedAwayCount() !== turnedAway) {
			for (const [key, previous] of ran) {
				if (previous === undefined) {
					delete due[key]
				} else {
					due[key] = previous
				}
			}
		}

		await setState("trackChecks", due)
	} catch (err) {
		console.warn("[btr] tracking check failed", err)
	} finally {
		running = false
	}
}

/** Runs after any round already running. */
export const forceTrackedCheck = async (kind: "game" | "group", id: number): Promise<boolean> => {
	const list = kind === "game" ? listIds("game") : listIds("group")

	if (!list.includes(id)) {
		return false
	}

	const busy = () => running

	while (busy()) {
		await delay(500)
	}

	running = true

	try {
		const due = (await getState<Record<string, number>>("trackChecks")) ?? {}

		if (kind === "game") {
			due[`game:${id}`] = Date.now()
			await checkGames([id])
		} else {
			due[`group:${id}`] = Date.now()
			await checkGroup(id)
			due[`groupGames:${id}`] = Date.now()
			await checkGroupGames(id)
		}

		await setState("trackChecks", due)
		return true
	} catch (err) {
		console.warn("[btr] tracking check failed", err)
		return false
	} finally {
		running = false
	}
}

export const startTracking = (): void => {
	everyMinute(() => void tick())

	SETTINGS.load(() => {
		void tick()

		const checkNew = (key: string) => () =>
			void getState<Record<string, number>>("trackChecks").then(async (due = {}) => {
				if (key === "games") {
					due["games"] = 0
				} else {
					for (const groupId of listIds("group")) {
						due[`group:${groupId}`] ??= 0
						due[`groupGames:${groupId}`] ??= 0
					}
				}

				await setState("trackChecks", due)
				void tick()
			})

		SETTINGS.onChange("profile.trackedGames", checkNew("games"))
		SETTINGS.onChange("profile.trackedGroups", checkNew("groups"))
	})
}
