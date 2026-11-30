import { storage, type ActivityProgress } from "@/platform/extensionStorage"
import { api, orNull, pages } from "@/api"
import { places as placeDetails } from "@/api/cache"
import type { ForceTarget } from "@/features/activity/data"
import { everyMinute } from "@/platform/everyMinute"
import { delay, must } from "@/util"
import { isId, isRecord, num } from "@/api/check"
import {
	announceChange,
	committed,
	getState,
	isFull,
	openDb,
	setState,
	type ActivityEvent,
} from "@/features/activity/store"
import { compareFriendList } from "@/features/activity/friends"
import { userNames } from "@/features/activity/users"
import { isLive, latestPresence, recordPresences } from "@/features/activity/presence"
import { SETTINGS } from "@/platform/settings"
import type { FollowList } from "@/api/endpoints/friends"
import { BATCH, chunks, friendIdsOf, getPresences, getUsers } from "@/api/helpers"
import { forceTrackedCheck } from "@/features/activity/tracked"
import { listIds } from "@/features/activity/lists"
import { contentScript } from "@/platform/messaging"
import {
	avatarHash,
	earnedSince,
	listDiff,
	newAtTop,
	profileChanges,
	wearingDiff,
	type ProfileSnapshot,
} from "@/features/activity/diff"
import {
	CHECK_KINDS,
	checksPerTick,
	checkTimes,
	intervalsFor,
	mostOverdue,
	PRESENCE_EVERY,
	QUICK_EVERY,
	sharedInterval,
	type CheckKind,
	type WatchChecks,
} from "@/features/activity/schedule"
import { currentLoad, factorOf, globalFactor } from "@/features/activity/speeds"
import { heldUntil, turnedAwayCount } from "@/platform/rateLimit"

// Opening someone's profile or activity runs any check older than this.
const REFRESH_OLDER = 10 * 60e3
const REFRESH_FAVORITES_OLDER = 60 * 60e3

// Longer followers lists only have their top checked; reading them whole is too much.
const FULL_FOLLOW_LIST = 1000

const wearingOf = (userId: number): Promise<number[] | null> => orNull(api.avatar.wearing({ userId }))

const itemNames = async (assetIds: number[]): Promise<Map<number, string>> => {
	const names = new Map<number, string>()

	for (const batch of chunks(assetIds, BATCH.catalogItems)) {
		const items = await orNull(
			api.catalog.itemDetails({ items: batch.map((id) => ({ itemType: "Asset", id })) }),
		)

		for (const item of items ?? []) {
			names.set(item.id, String(item["name"] ?? ""))
		}
	}

	return names
}

const profileOf = async (userId: number): Promise<ProfileSnapshot | null> => {
	const [user, avatar, groups] = await Promise.all([
		orNull(api.users.byId({ userId })),
		orNull(api.thumbnails.of({ kind: "users/avatar", ids: [userId], size: "150x150" })),
		orNull(api.groups.rolesOf({ userId, includeLocked: true })),
	])

	if (!user?.name || !groups) {
		return null
	}

	return {
		name: user.name,
		displayName: user.displayName,
		description: user.description,
		isBanned: user.isBanned,
		avatar: avatar?.[0]?.state === "Completed" ? avatar[0].imageUrl : null,
		groups: Object.fromEntries(
			groups.map((entry) => [
				entry.group.id,
				{ name: entry.group.name, role: entry.role.name, rank: entry.role.rank },
			]),
		),
	}
}

const compareProfile = async (userId: number, before: ProfileSnapshot, after: ProfileSnapshot) => {
	const worn = wearingDiff(before, after)
	const names = worn ? await itemNames([...worn.added, ...worn.removed]) : undefined

	await logChanges(userId, profileChanges(before, after, names))
}

const checkProfile = async (userId: number) => {
	const after = await profileOf(userId)

	if (!after) {
		return false
	}

	const before = await getState<ProfileSnapshot>(`profile:${userId}`)

	// What they wear is read only when the avatar looks different, and once to start from.
	const avatarChanged =
		!before?.avatar || (after.avatar && avatarHash(before.avatar) !== avatarHash(after.avatar))
	const wearing = (avatarChanged ? await wearingOf(userId) : null) ?? before?.wearing

	if (wearing) {
		after.wearing = wearing
	}

	// An avatar that failed to render keeps the last one, so it isn't seen as changed twice.
	await setState(`profile:${userId}`, { ...after, avatar: after.avatar ?? before?.avatar ?? null })

	if (before) {
		await compareProfile(userId, before, after)
	}

	return true
}

/** Cheap check so a changed profile is looked at within minutes rather than hours. */
const quickCheck = async (userIds: number[]): Promise<number[]> => {
	const changed = new Set<number>()

	for (const ids of chunks(userIds, BATCH.users)) {
		const [users, avatars, snapshots] = await Promise.all([
			getUsers(ids),
			orNull(api.thumbnails.of({ kind: "users/avatar", ids, size: "150x150" })),
			Promise.all(ids.map((id) => getState<ProfileSnapshot>(`profile:${id}`))),
		])

		const before = new Map(ids.map((id, index) => [id, snapshots[index]]))

		for (const user of users) {
			const snapshot = before.get(user.id)

			if (snapshot && (snapshot.name !== user.name || snapshot.displayName !== user.displayName)) {
				changed.add(user.id)
			}
		}

		for (const thumb of avatars ?? []) {
			const snapshot = before.get(thumb.targetId)

			if (
				thumb.state === "Completed" &&
				snapshot?.avatar &&
				avatarHash(snapshot.avatar) !== avatarHash(thumb.imageUrl)
			) {
				changed.add(thumb.targetId)
			}
		}
	}

	return [...changed]
}

interface BadgeSnapshot {
	ids: number[]
	checkedAt: number
}

const readBadge = (json: unknown) => {
	if (!isRecord(json) || !isId(json["id"])) {
		return null
	}

	const awarder = isRecord(json["awarder"]) ? json["awarder"] : null
	return { id: json["id"], name: json["displayName"] || json["name"], placeId: num(awarder?.["id"]) }
}

/** Only awards after the last look count: a deleted badge lets an older one into the 100. */
const checkBadges = async (userId: number) => {
	const page = await orNull(api.badges.ofUser({ userId, limit: 100, sortOrder: "Desc" }))
	const badges = page?.items.flatMap((item) => readBadge(item) ?? [])

	if (!badges?.length) {
		return !!page
	}

	const before = await getState<BadgeSnapshot>(`badges:${userId}`)
	const now = Date.now()
	const ids = badges.map((badge) => badge.id)
	await setState(`badges:${userId}`, { ids, checkedAt: now })

	if (!before) {
		return true
	}

	const fresh = listDiff(before.ids, ids).added

	if (!fresh.length || (await isFull())) {
		return true
	}

	const dates = await orNull(api.badges.awardedDates({ userId, badgeIds: fresh }))
	const awardedAt = new Map<number, number>(
		(dates ?? []).map((entry) => [entry.badgeId, Date.parse(entry.awardedDate)]),
	)

	const earned = earnedSince(badges, before.ids, awardedAt, before.checkedAt)

	if (!earned.length) {
		return true
	}

	// The game each was earned in, by the place that awarded it.
	const placeIds = [...new Set(earned.map((badge) => badge.placeId).filter((id): id is number => !!id))]
	const gameNames = new Map((await placeDetails.list(placeIds)).map((place) => [place.placeId, place.name]))

	const db = await openDb()
	const tx = db.transaction("events", "readwrite")

	for (const badge of earned) {
		const placeId = badge.placeId
		const event: ActivityEvent = {
			userId,
			at: must(awardedAt.get(badge.id), "award date"),
			exact: true,
			kind: "profileChanged",
			field: "badge",
			after: {
				id: badge.id,
				name: badge.name,
				...(placeId ? { placeId, gameName: gameNames.get(placeId) } : {}),
			},
		}

		tx.objectStore("events").add(event)
	}

	await committed(tx)
	announceChange([userId])
	return true
}

const logChanges = async (
	userId: number,
	changes: Array<Pick<ActivityEvent, "field" | "before" | "after" | "items">>,
) => {
	if (!changes.length || (await isFull())) {
		return
	}

	const at = Date.now()
	const db = await openDb()
	const tx = db.transaction("events", "readwrite")

	for (const change of changes) {
		tx.objectStore("events").add({ userId, at, kind: "profileChanged", ...change })
	}

	await committed(tx)
	announceChange([userId])
}

// Catalog types the profile's favorites list offers; places are read as games instead.
const FAVORITE_TYPES = [8, 24, 3, 13, 18, 19, 17, 40, 10, 12, 38, 11, 2]

interface FavoriteEntry {
	name: string
	placeId?: number
}

interface FavoritesSnapshot {
	games: Record<string, FavoriteEntry>
	/** By catalog type, then asset id. */
	items: Record<string, Record<string, FavoriteEntry>>
}

const favoriteGame = (game: Record<string, unknown>): FavoriteEntry => {
	const place = isRecord(game["rootPlace"]) ? game["rootPlace"] : null
	const name = String(game["name"] ?? "")
	const placeId = place?.["id"]
	return isId(placeId) ? { name, placeId } : { name }
}

/** A list that fails to load keeps what was seen, so it never reads as all unfavorited. */
const checkFavorites = async (userId: number) => {
	const before = await getState<FavoritesSnapshot>(`favorites:${userId}`)
	const after: FavoritesSnapshot = { games: before?.games ?? {}, items: { ...before?.items } }

	const games = await pages(api.games.favorites, { userId, limit: 100, sortOrder: "Desc" }, { maxPages: 5 })

	if (games) {
		after.games = Object.fromEntries(games.map((game) => [String(game.id), favoriteGame(game)]))
	}

	for (const type of FAVORITE_TYPES) {
		const items = await pages(
			api.catalog.favorites,
			{ userId, assetType: type, limit: 100 },
			{ maxPages: 3 },
		)

		if (items) {
			after.items[type] = Object.fromEntries(
				items.map((item) => [String(item.id), { name: String(item["name"] ?? "") }]),
			)
		}
	}

	await setState(`favorites:${userId}`, after)

	if (!before) {
		return games !== null
	}

	const changes: Array<Pick<ActivityEvent, "field" | "before" | "after">> = []

	const compare = (
		kind: "game" | "item",
		was: Record<string, FavoriteEntry>,
		now: Record<string, FavoriteEntry>,
	) => {
		for (const [id, entry] of Object.entries(now)) {
			if (!(id in was)) {
				changes.push({ field: "favoriteAdded", after: { kind, id: Number(id), ...entry } })
			}
		}

		for (const [id, entry] of Object.entries(was)) {
			if (!(id in now)) {
				changes.push({ field: "favoriteRemoved", before: { kind, id: Number(id), ...entry } })
			}
		}
	}

	compare("game", before.games, after.games)

	for (const type of FAVORITE_TYPES) {
		// A type first read now has nothing to compare against.
		if (before.items[type]) {
			compare("item", before.items[type], after.items[type] ?? {})
		}
	}

	await logChanges(userId, changes)
	return games !== null
}

interface FollowsSnapshot {
	followersCount: number
	followingsCount: number
	/** The whole list, or null when it is too long to read each time. */
	followers: number[] | null
	/** The newest followers, which a long list is checked against. */
	recentFollowers: number[]
	followings: number[] | null
}

/** Null if a page failed. */
const followList = (userId: number, list: FollowList, maxPages: number): Promise<number[] | null> =>
	pages(api.friends.follows, { userId, list }, { maxPages })

const checkFollows = async (userId: number) => {
	const [followersCount, followingsCount] = await Promise.all([
		orNull(api.friends.count({ userId, list: "followers" })),
		orNull(api.friends.count({ userId, list: "followings" })),
	])

	if (followersCount === null || followingsCount === null) {
		return false
	}

	const fullFollowers = followersCount <= FULL_FOLLOW_LIST
	const followers = await followList(userId, "followers", fullFollowers ? 10 : 2)
	const followings = followingsCount <= FULL_FOLLOW_LIST ? await followList(userId, "followings", 10) : null

	const before = await getState<FollowsSnapshot>(`follows:${userId}`)
	const after: FollowsSnapshot = {
		followersCount,
		followingsCount,
		followers: fullFollowers ? (followers ?? before?.followers ?? null) : null,
		recentFollowers: followers?.slice(0, 200) ?? before?.recentFollowers ?? [],
		followings: followings ?? (followingsCount <= FULL_FOLLOW_LIST ? (before?.followings ?? null) : null),
	}

	await setState(`follows:${userId}`, after)

	if (!before) {
		return true
	}

	const counts: Array<Pick<ActivityEvent, "field" | "before" | "after">> = []

	if (before.followersCount !== followersCount) {
		counts.push({ field: "followers", before: before.followersCount, after: followersCount })
	}

	if (before.followingsCount !== followingsCount) {
		counts.push({ field: "followings", before: before.followingsCount, after: followingsCount })
	}

	await logChanges(userId, counts)

	const people: Array<[ActivityEvent["kind"], number]> = []

	const diff = (
		was: number[],
		now: number[],
		added: ActivityEvent["kind"],
		removed: ActivityEvent["kind"],
	) => {
		const change = listDiff(was, now)
		people.push(...change.added.map((id) => [added, id] as [ActivityEvent["kind"], number]))
		people.push(...change.removed.map((id) => [removed, id] as [ActivityEvent["kind"], number]))
	}

	if (followers && before.followers && after.followers) {
		diff(before.followers, after.followers, "followerAdded", "followerRemoved")
	} else if (followers && before.recentFollowers.length) {
		// Only the top of a long list is read. Leaving cannot be seen this way.
		people.push(
			...newAtTop(before.recentFollowers, followers).map(
				(id) => ["followerAdded", id] as [ActivityEvent["kind"], number],
			),
		)
	}

	if (followings && before.followings) {
		diff(before.followings, followings, "followingAdded", "followingRemoved")
	}

	if (!people.length || (await isFull())) {
		return true
	}

	const names = await userNames(people.map(([, id]) => id))
	const at = Date.now()
	const db = await openDb()
	const tx = db.transaction("events", "readwrite")

	for (const [kind, otherId] of people) {
		tx.objectStore("events").add({ userId, at, kind, otherId, ...names.get(otherId) })
	}

	await committed(tx)
	announceChange([userId])
	return true
}

const checkFriends = async (userId: number) => {
	const ids = await friendIdsOf(userId)

	if (ids) {
		await compareFriendList(userId, ids)
	}

	return !!ids
}

/** Each says whether Roblox answered, so a failed one doesn't read as checked. */
const CHECKS: Record<CheckKind, (userId: number) => Promise<boolean>> = {
	friends: checkFriends,
	profile: checkProfile,
	badges: checkBadges,
	favorites: checkFavorites,
	follows: checkFollows,
}

// Each tick does the few most overdue checks, so a dozen people never means a dozen requests.
let lastPresence = 0
let presenceAnswered = 0
let lastQuick = 0
let ownUserId: number | null = null

// Ticks and refreshes take turns, as both rewrite when each check last ran.
let turns: Promise<void> = Promise.resolve()
let busy = false

const exclusive = (run: () => Promise<void>) =>
	(turns = turns.then(async () => {
		busy = true

		try {
			await run()
		} catch (err) {
			console.warn("[btr] watch check failed", err)
		} finally {
			busy = false
		}
	}))

/** True if Roblox answered. */
const askPresence = async (ids: number[]) => {
	const found = await getPresences(ids)
	recordPresences(found)
	return found.length > 0
}

/** When each check last got an answer; "watchChecks" keeps when each last ran, which paces them. */
const ANSWERED = "watchChecksAnswered"

const answeredChecks = (): Promise<WatchChecks | undefined> => getState<WatchChecks>(ANSWERED)

const markAnswered = async (due: WatchChecks, userId: number, kind: CheckKind, at: number) => {
	// Saved before failures were kept apart, every past run counts as answered.
	const answered = (await answeredChecks()) ?? structuredClone(due)
	;(answered[userId] ??= {})[kind] = at
	await setState(ANSWERED, answered)
}

/** False if Roblox turned it away; it then stays due, to run again once the hold is over. */
const runCheck = async (due: WatchChecks, userId: number, kind: CheckKind) => {
	const checks = (due[userId] ??= {})
	const previous = checks[kind]
	const turnedAway = turnedAwayCount()
	const at = (checks[kind] = Date.now())
	const answered = await CHECKS[kind](userId)

	if (turnedAwayCount() === turnedAway) {
		if (answered) {
			await markAnswered(due, userId, kind, at)
		}

		return true
	}

	if (previous === undefined) {
		delete checks[kind]
	} else {
		checks[kind] = previous
	}

	return false
}

const waitOutHold = async () => {
	const wait = heldUntil() - Date.now()

	if (wait > 0) {
		await delay(wait)
	}
}

const tick = async () => {
	const watched = listIds("watched")

	// Cooling off until Roblox's hold ends.
	if (busy || !SETTINGS.get("profile.lastSeen") || heldUntil() > Date.now()) {
		return
	}

	await exclusive(async () => {
		ownUserId ??= (await orNull(api.users.authenticated()))?.id ?? null

		// You too, so your own playtime and recent servers are known.
		const presenceOf = [...new Set([...watched, ...(ownUserId ? [ownUserId] : [])])]

		if (
			presenceOf.length &&
			Date.now() - lastPresence >= sharedInterval(PRESENCE_EVERY, globalFactor())
		) {
			lastPresence = Date.now()

			// Friends' presence comes live while connected, so only the rest are asked for.
			const friends = new Set(
				(isLive() && ownUserId && (await getState<number[]>(`friends:${ownUserId}`))) || [],
			)
			const ids = presenceOf.filter((id) => !friends.has(id))

			if (!ids.length || (await askPresence(ids))) {
				presenceAnswered = lastPresence
			}
		}

		const due = (await getState<WatchChecks>("watchChecks")) ?? {}

		if (watched.length && Date.now() - lastQuick >= sharedInterval(QUICK_EVERY, globalFactor())) {
			lastQuick = Date.now()

			for (const userId of await quickCheck(watched)) {
				const at = ((due[userId] ??= {}).profile = Date.now())

				if (await checkProfile(userId)) {
					await markAnswered(due, userId, "profile", at)
				}
			}
		}

		let allowed = true

		for (const { userId, kind } of mostOverdue(
			watched,
			due,
			latestPresence,
			(userId) => factorOf("user", userId),
			Date.now(),
			checksPerTick(currentLoad().checksPerMinute),
		)) {
			if (!(allowed = await runCheck(due, userId, kind))) {
				break
			}
		}

		// Your own followers too, with the friend log, so unfollows show up.
		if (allowed && ownUserId && SETTINGS.get("profile.friendLog") && !watched.includes(ownUserId)) {
			const every = intervalsFor(1, globalFactor()).follows

			if (Date.now() - (due[ownUserId]?.follows ?? 0) >= every) {
				await runCheck(due, ownUserId, "follows")
			}
		}

		await setState("watchChecks", due)
	})
}

const lastRefresh = new Map<number, number>()

const refresh = async (userId: number) => {
	if (!SETTINGS.get("profile.lastSeen") || !listIds("watched").includes(userId)) {
		return
	}

	if (Date.now() - (lastRefresh.get(userId) ?? 0) < 3 * 60e3) {
		return
	}

	lastRefresh.set(userId, Date.now())

	await exclusive(async () => {
		await askPresence([userId])

		const due = (await getState<WatchChecks>("watchChecks")) ?? {}
		const checks = (due[userId] ??= {})

		for (const kind of CHECK_KINDS) {
			const older = kind === "favorites" ? REFRESH_FAVORITES_OLDER : REFRESH_OLDER

			if (Date.now() - (checks[kind] ?? 0) >= older && !(await runCheck(due, userId, kind))) {
				break
			}
		}

		await setState("watchChecks", due)
	})
}

// Checks asked for by hand, paused between so a long list is spread out.
const FORCE_EACH = 60e3
const FORCE_ALL = 10 * 60e3
const FORCE_PAUSE = 1500
const lastForced = new Map<string, number>()
let forcingAll = false

const pause = () => delay(FORCE_PAUSE)

const saveProgress = (value: ActivityProgress) => storage.set("activityForceProgress", value)

const forceUser = (userId: number) =>
	exclusive(async () => {
		await askPresence([userId])

		const due = (await getState<WatchChecks>("watchChecks")) ?? {}
		const kinds = userId === ownUserId ? (["follows"] as const) : CHECK_KINDS

		for (const kind of kinds) {
			if (!(await runCheck(due, userId, kind))) {
				await waitOutHold()
				await runCheck(due, userId, kind)
			}

			await pause()
		}

		await setState("watchChecks", due)
	})

const forceAll = async () => {
	const targets: ForceTarget[] = [
		...listIds("watched").map((id) => ({ kind: "user" as const, id })),
		...listIds("game").map((id) => ({ kind: "game" as const, id })),
		...listIds("group").map((id) => ({ kind: "group" as const, id })),
	]

	forcingAll = true

	try {
		for (let i = 0; i < targets.length; i++) {
			await saveProgress({ done: i, total: targets.length, running: true })
			await waitOutHold()

			const target = targets[i] as { kind: "user" | "game" | "group"; id: number }
			lastForced.set(`${target.kind}:${target.id}`, Date.now())
			await (target.kind === "user" ? forceUser(target.id) : forceTrackedCheck(target.kind, target.id))
			await pause()
		}
	} finally {
		forcingAll = false
		await saveProgress({ done: targets.length, total: targets.length, running: false, at: Date.now() })
	}
}

/** "all" answers as soon as it starts and reports progress in storage; others once done. */
const forceCheck = async (target: ForceTarget) => {
	if (!SETTINGS.get("profile.lastSeen")) {
		return { ok: false, reason: "off" }
	}

	const key = target.kind === "all" ? "all" : `${target.kind}:${target.id}`
	const wait = (target.kind === "all" ? FORCE_ALL : FORCE_EACH) - (Date.now() - (lastForced.get(key) ?? 0))

	if (wait > 0 || (target.kind === "all" && forcingAll)) {
		return { ok: false, wait: Math.max(wait, 0) }
	}

	lastForced.set(key, Date.now())

	if (target.kind === "all") {
		void forceAll()
		return { ok: true, started: true }
	}

	if (target.kind === "user") {
		ownUserId ??= (await orNull(api.users.authenticated()))?.id ?? null

		if (!listIds("watched").includes(target.id) && target.id !== ownUserId) {
			return { ok: false, reason: "not watched" }
		}

		await forceUser(target.id)
		return { ok: true }
	}

	return { ok: await forceTrackedCheck(target.kind, target.id) }
}

export const startWatching = (): void => {
	everyMinute(() => void tick())

	contentScript.listen("activityRefresh", (userId) => void refresh(userId))

	contentScript.listen("activityForceCheck", async (target, respond) => {
		respond(await forceCheck(target).catch(() => ({ ok: false })))
	})

	contentScript.listen("activityChecks", async (userId, respond) => {
		const due = (await getState<WatchChecks>("watchChecks")) ?? {}
		const tried = due[userId] ?? {}
		const times = checkTimes(tried, ((await answeredChecks()) ?? due)[userId] ?? {})

		if (listIds("watched").includes(userId)) {
			if (presenceAnswered) {
				times.presence = presenceAnswered
			}

			if (lastPresence > presenceAnswered) {
				times.failedAt = Math.max(times.failedAt ?? 0, lastPresence)
			}
		}

		respond(times)
	})

	SETTINGS.load(() => {
		void tick()
		// Someone just added is looked at straight away.
		SETTINGS.onChange("profile.watchedUsers", () => void tick())
	})
}
