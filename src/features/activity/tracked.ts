import { api, orNull } from "@/api"
import { BATCH, chunks } from "@/api/helpers"
import { everyMinute } from "@/platform/everyMinute"
import { isId, isRecord, str } from "@/api/check"
import { listIds } from "@/features/activity/lists"
import { sampleDue, type Point } from "@/features/activity/samples"
import {
	announceChange,
	committed,
	getState,
	isFull,
	isSamplesFull,
	openDb,
	setState,
	type ActivityEvent,
} from "@/features/activity/store"
import { gameSubject, groupSubject } from "@/features/activity/subjects"
import { SETTINGS } from "@/platform/settings"
import { TRACKED_INTERVALS } from "@/features/activity/schedule"
import { factorOf } from "@/features/activity/speeds"
import { heldUntil, turnedAwayCount } from "@/platform/rateLimit"

// Checked from the background with read requests only. Counts are kept as samples.

type NewEvent = Omit<ActivityEvent, "id">

// Roblox's access filter for the games anyone can see.
const PUBLIC_ONLY = 2

const write = async (all: NewEvent[]) => {
	const [samplesFull, full] = await Promise.all([isSamplesFull(), isFull()])
	const events = all.filter((event) => (event.kind === "sample" ? !samplesFull : !full))

	if (!events.length) {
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
	/** Each count as last saved, by field. */
	saved?: Record<string, Point>
}

const checkGames = async (universeIds: number[]) => {
	const events: NewEvent[] = []
	const now = Date.now()
	const full = await isSamplesFull()

	for (const batch of chunks(universeIds, BATCH.games)) {
		const [games, votes] = await Promise.all([
			orNull(api.games.details({ universeIds: batch })),
			orNull(api.games.votes({ universeIds: batch })),
		])
		const votesOf = new Map((votes ?? []).map((entry) => [entry.id, entry]))

		for (const game of games ?? []) {
			const userId = gameSubject(game.id)
			const before = await getState<GameState>(`game:${game.id}`)
			const vote = votesOf.get(game.id)
			const counts: Record<string, number> = { visits: game.visits ?? 0 }

			if (game.favoritedCount !== null && Number.isSafeInteger(game.favoritedCount)) {
				counts["favorites"] = game.favoritedCount
			}

			if (vote) {
				counts["likes"] = vote.upVotes
				counts["dislikes"] = vote.downVotes
			}

			// Players are saved every check, as their times are where the other counts are drawn.
			events.push({ userId, at: now, kind: "sample", field: "players", after: game.playing ?? 0 })

			const saved = { ...before?.saved }

			for (const [field, value] of Object.entries(counts)) {
				if (sampleDue(saved[field], value, now)) {
					events.push({ userId, at: now, kind: "sample", field, after: value })

					// While full nothing is written, so the last saved count stays.
					if (!full) {
						saved[field] = { at: now, value }
					}
				}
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
				saved,
			} satisfies GameState)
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
	const group = await orNull(api.groups.details({ groupId }))
	const name = group?.name

	if (!group || !name) {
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
	const page = await orNull(
		api.games.ofGroup({ groupId, list: "games", accessFilter: PUBLIC_ONLY, limit: 50 }),
	)

	if (!page) {
		return
	}

	const games = page.items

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
// The round under way, which a forced check waits for.
let round: Promise<unknown> = Promise.resolve()

const tick = (): Promise<void> => {
	const games = listIds("game")
	const groups = listIds("group")

	if (
		running ||
		(!games.length && !groups.length) ||
		!SETTINGS.get("profile.lastSeen") ||
		heldUntil() > Date.now()
	) {
		return Promise.resolve()
	}

	running = true
	const run = checkDue(games, groups)
	round = run
	return run
}

const checkDue = async (games: number[], groups: number[]) => {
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

		// Turned away by Roblox. What ran stays due for after the hold.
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

	for (let busy = running; busy; busy = running) {
		await round
	}

	running = true
	const run = forceNow(kind, id)
	round = run
	return run
}

const forceNow = async (kind: "game" | "group", id: number): Promise<boolean> => {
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
				// A game just added has no check time of its own, so it is due already.
				if (key === "groups") {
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
