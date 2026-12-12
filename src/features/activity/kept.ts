import { api, orNull } from "@/api"
import { friendIdsOf } from "@/api/helpers"
import { everyMinute } from "@/platform/everyMinute"
import { contentScript } from "@/platform/messaging"
import { heldUntil } from "@/platform/rateLimit"
import { SETTINGS } from "@/platform/settings"
import { isFull, keptKeys, openDb } from "@/features/activity/store"
import { getState, readState, setState } from "@/features/activity/state"
import { joinKept, mergeKept, type KeptUpdate } from "@/features/activity/diff"
import { watchedIds } from "@/features/activity/lists"
import { ownUser } from "@/features/activity/watch"
import { DAY } from "@/util/time"
import { toUserId, type UserId } from "@/api/ids"

// Roblox lets people hide their bio, past usernames and friend list. What was seen before is kept.

const FRIENDS_EVERY = DAY

const keepNow = async (userId: UserId, update: KeptUpdate) => {
	if (!SETTINGS.get("profile.lastSeen") || (await isFull())) {
		return
	}

	const key = `kept:${userId}` as const
	await setState(key, mergeKept(await getState(key), update, Date.now()))
}

// One at a time, as a check and an opened page can save parts of the same person together.
let saving = Promise.resolve()

export const keep = (userId: UserId, update: KeptUpdate): Promise<void> =>
	(saving = saving.then(() => keepNow(userId, update)).catch(() => {}))

/** Watched users are kept at every level. Friends are known from the last round through them. */
const inScope = async (userId: UserId): Promise<boolean> => {
	const level = SETTINGS.get("profile.keepHidden")

	if (level === "opened" || watchedIds().includes(userId)) {
		return true
	}

	const pass = level === "friends" ? await getState("keptPass") : undefined
	return !!pass && pass.owner === (await ownUser()) && pass.friends.includes(userId)
}

const keepAbout = async (userId: UserId) => {
	const json = await orNull(api.profiles.components({ userId, components: ["About"] }))
	const about = json?.components.About

	if (about) {
		await keep(userId, { name: about.name, bio: about.description, names: about.nameHistory })
	}

	return !!json
}

let running = false

/** One friend a minute. Watched friends are already kept by their checks. */
const tick = async () => {
	if (
		running ||
		!SETTINGS.get("profile.lastSeen") ||
		SETTINGS.get("profile.keepHidden") === "watched" ||
		heldUntil() > Date.now()
	) {
		return
	}

	running = true

	try {
		const [pass, me] = await Promise.all([getState("keptPass"), ownUser()])

		if (!me) {
			return
		}

		if (
			!pass ||
			pass.owner !== me ||
			(pass.next >= pass.friends.length && Date.now() - pass.at >= FRIENDS_EVERY)
		) {
			const friends = await friendIdsOf(me)

			if (friends) {
				await setState("keptPass", {
					owner: me,
					friends: friends.filter((id) => id > 0),
					next: 0,
					at: Date.now(),
				})
			}

			return
		}

		const watched = new Set(watchedIds())
		let next = pass.next
		let userId = pass.friends[next]

		while (userId !== undefined && watched.has(userId)) {
			userId = pass.friends[++next]
		}

		if (userId === undefined) {
			return
		}

		// A failed read stays first, unless Roblox is holding requests back for a while.
		if ((await keepAbout(userId)) || heldUntil() <= Date.now()) {
			next++
		}

		await setState("keptPass", { ...pass, next })
	} finally {
		running = false
	}
}

const exportKept = async () => {
	const store = (await openDb()).transaction("state").store("state")
	const [keys, values] = await Promise.all([store.getAllKeys(keptKeys()), store.getAll(keptKeys())])
	return Object.fromEntries(keys.map((key, index) => [String(key).slice(5), values[index]]))
}

const countKept = async () => (await openDb()).transaction("state").store("state").count(keptKeys())

const clearKept = async () => {
	const tx = (await openDb()).transaction("state", "readwrite")
	tx.store("state").delete(keptKeys())
	await tx.committed()
	return true
}

const importKept = async (entries: Record<string, unknown>) => {
	let changed = 0

	for (const [id, value] of Object.entries(entries)) {
		const userId = Number(id)
		const incoming = Number.isSafeInteger(userId) && userId > 0 && readState(`kept:${userId}`, value)

		if (incoming && (incoming.bio || incoming.names || incoming.friends || incoming.username)) {
			const key = `kept:${userId}` as const
			const current = await getState(key)
			const joined = joinKept(current, incoming)

			if (JSON.stringify(joined) !== JSON.stringify(current)) {
				await setState(key, joined)
				changed++
			}
		}
	}

	return changed
}

export const startKeeping = (): void => {
	everyMinute(() => void tick())

	contentScript.listenAll({
		activityKeep({ userId, ...update }) {
			const id = toUserId(userId)

			void inScope(id).then(async (yes) => {
				if (yes) {
					await keep(id, update)
				}
			})
		},
		activityKeptCount(_, respond) {
			void countKept().then(respond, () => respond(null))
		},
		activityKeptClear(_, respond) {
			void clearKept().then(respond, () => respond(null))
		},
		activityKeptExport(_, respond) {
			void exportKept().then(respond, () => respond(null))
		},
		activityKeptImport(entries, respond) {
			void importKept(entries).then(respond, () => respond(null))
		},
		activityKept(userId, respond) {
			void getState(`kept:${toUserId(userId)}`).then(
				(kept) => respond(kept ?? null),
				() => respond(null),
			)
		},
	})
}
