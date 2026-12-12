import { type PlaceId, toPlaceId, toUserId, type UserId } from "@/api/ids"
import { storage, type ActivityProgress } from "@/platform/extensionStorage"
import { api, orNull, pages } from "@/api"
import { places as placeDetails } from "@/api/cache"
import type { ForceTarget } from "@/features/activity/data"
import { everyMinute } from "@/platform/everyMinute"
import { must } from "@/util"
import { awakeDelay } from "@/features/activity/awake"
import { pruneOlder } from "@/features/activity/requestStep"
import { announceChange, isFull, newestFirst, openDb } from "@/features/activity/store"
import { keep } from "@/features/activity/kept"
import type { ActivityEvent, PeopleKind, ProfileChange } from "@/features/activity/events"
import {
	deleteState,
	getState,
	setState,
	setStates,
	type FavoriteEntry,
	type FavoritesSnapshot,
	type FollowsSnapshot,
	type StateKey,
} from "@/features/activity/state"
import { compareFriendList, compareRequests } from "@/features/activity/friends"
import { bannedAmong, namesFor, removedBecause, userNames } from "@/features/activity/users"
import { recordPresences } from "@/features/activity/presence"
import { isLive, latestPresence } from "@/features/activity/presenceDb"
import { SETTINGS } from "@/platform/settings"
import type { FollowList } from "@/api/endpoints/friends"
import type { ListedGame } from "@/api/endpoints/games"
import { BATCH, chunks, friendIdsOf, friendListHidden, getPresences, getUsers } from "@/api/helpers"
import { forceTrackedCheck } from "@/features/activity/tracked"
import { listIds, watchedIds } from "@/features/activity/lists"
import { contentScript } from "@/platform/messaging"
import {
	avatarHash,
	countNotShown,
	earnedSince,
	favoriteDiff,
	listDiff,
	newAtTop,
	readableList,
	profileChanges,
	unwatchedSnapshot,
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
import { ThumbnailState } from "@/api/enums"

// Opening someone's profile or activity runs any check older than this.
const REFRESH_OLDER = 10 * 60e3
const REFRESH_FAVORITES_OLDER = 60 * 60e3

// Longer followers lists only have their top checked. Reading them whole is too much.
const FULL_FOLLOW_LIST = 1000

const wearingOf = (userId: UserId): Promise<number[] | null> => orNull(api.avatar.wearing({ userId }))

const itemNames = async (assetIds: number[]): Promise<Map<number, string>> => {
	const names = new Map<number, string>()

	for (const batch of chunks(assetIds, BATCH.catalogItems)) {
		const items = await orNull(
			api.catalog.itemDetails({ items: batch.map((id) => ({ itemType: "Asset", id })) }),
		)

		for (const item of items ?? []) {
			names.set(item.id, item.name)
		}
	}

	return names
}

/** The bio and past usernames are blank when hidden, and the bio is only on the profile now. */
const profileOf = async (userId: UserId): Promise<{ snapshot: ProfileSnapshot; names: string[] } | null> => {
	const [user, avatar, groups, profile] = await Promise.all([
		orNull(api.users.byId({ userId })),
		orNull(api.thumbnails.of({ kind: "users/avatar", ids: [userId], size: "150x150" })),
		orNull(api.groups.rolesOf({ userId, includeLocked: true })),
		orNull(api.profiles.components({ userId, components: ["About"] })),
	])

	if (!user?.name || !groups) {
		return null
	}

	const about = profile?.components.About
	const snapshot: ProfileSnapshot = {
		name: user.name,
		displayName: user.displayName,
		description: about?.description ?? "",
		isBanned: user.isBanned,
		avatar: avatar?.[0]?.state === ThumbnailState.Completed ? avatar[0].imageUrl : null,
		groups: Object.fromEntries(
			groups.map((entry) => [
				entry.group.id,
				{ name: entry.group.name, role: entry.role.name, rank: entry.role.rank },
			]),
		),
	}

	return { snapshot, names: about?.nameHistory ?? [] }
}

// When Roblox stopped sending bios with users, each one logged as cleared.
const FALSE_CLEARS_SINCE = Date.UTC(2026, 11, 1)

/** Removes that clear once the bio is read again, and gives the bio it had. */
const undoFalseClear = async (userId: UserId): Promise<string | null> => {
	const db = await openDb()
	const tx = db.transaction("events", "readwrite")
	const index = tx.store("events").index("userKind")
	const events = await index.getAll(
		IDBKeyRange.bound(
			[userId, "profileChanged", FALSE_CLEARS_SINCE],
			[userId, "profileChanged", Infinity],
		),
	)
	const last = newestFirst(events).find(
		(event) => event.kind === "profileChanged" && event.field === "description",
	)
	const cleared =
		last?.kind === "profileChanged" &&
		last.field === "description" &&
		last.after === "" &&
		last.id !== undefined
			? last
			: null

	if (cleared?.id !== undefined) {
		tx.store("events").delete(cleared.id)
	}

	await tx.committed()
	return cleared?.before ?? null
}

const compareProfile = async (userId: UserId, before: ProfileSnapshot, after: ProfileSnapshot) => {
	const worn = wearingDiff(before, after)
	const names = worn ? await itemNames([...worn.added, ...worn.removed]) : undefined

	await logChanges(userId, profileChanges(before, after, names))
}

const checkProfile = async (userId: UserId) => {
	const read = await profileOf(userId)

	if (!read) {
		return false
	}

	const { snapshot: after, names } = read
	const bio = after.description
	const before = await getState(`profile:${userId}`)

	// A rename seen here is kept even when Roblox hides the list.
	const renamed = before && before.name !== after.name ? [before.name] : []
	await keep(userId, { name: after.name, bio, names: [...renamed, ...names] })

	// A hidden bio reads as none, so a bio is never logged as removed.
	after.description = bio || before?.description || ""

	if (before && !before.description && bio) {
		const restored = await undoFalseClear(userId)

		if (restored !== null) {
			before.description = restored
			announceChange([userId])
		}
	}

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
const quickCheck = async (userIds: UserId[]): Promise<UserId[]> => {
	const changed = new Set<UserId>()

	for (const ids of chunks(userIds, BATCH.users)) {
		const [users, avatars, snapshots] = await Promise.all([
			getUsers(ids),
			orNull(api.thumbnails.of({ kind: "users/avatar", ids, size: "150x150" })),
			Promise.all(ids.map((id) => getState(`profile:${id}`))),
		])

		const before = new Map(ids.map((id, index) => [id, snapshots[index]]))

		for (const user of users) {
			const snapshot = before.get(user.id)

			if (snapshot && (snapshot.name !== user.name || snapshot.displayName !== user.displayName)) {
				changed.add(user.id)
			}
		}

		for (const thumb of avatars ?? []) {
			// Users' avatars were asked for.
			const userId = toUserId(thumb.targetId)
			const snapshot = before.get(userId)

			if (
				thumb.state === ThumbnailState.Completed &&
				snapshot?.avatar &&
				avatarHash(snapshot.avatar) !== avatarHash(thumb.imageUrl)
			) {
				changed.add(userId)
			}
		}
	}

	return [...changed]
}

/** Only awards after the last look count. A deleted badge lets an older one into the 100. */
const checkBadges = async (userId: UserId) => {
	const page = await orNull(api.badges.ofUser({ userId, limit: 100, sortOrder: "Desc" }))
	const badges = page?.items.map((badge) => ({
		id: badge.id,
		name: badge.displayName || badge.name,
		placeId: badge.awarder ? toPlaceId(badge.awarder.id) : null,
	}))

	if (!badges?.length) {
		return !!page
	}

	const before = await getState(`badges:${userId}`)
	const now = Date.now()
	const ids = badges.map((badge) => badge.id)
	const save = () => setState(`badges:${userId}`, { ids, checkedAt: now })
	const fresh = before ? listDiff(before.ids, ids).added : []

	if (!before || !fresh.length || (await isFull())) {
		await save()
		return true
	}

	const dates = await orNull(api.badges.awardedDates({ userId, badgeIds: fresh }))

	// Without their dates the new ones stay new, for the next check to log.
	if (!dates) {
		return false
	}

	await save()

	const awardedAt = new Map<number, number>(
		dates.map((entry) => [entry.badgeId, Date.parse(entry.awardedDate)]),
	)

	const earned = earnedSince(badges, before.ids, awardedAt, before.checkedAt)

	if (!earned.length) {
		return true
	}

	const placeIds = [...new Set(earned.map((badge) => badge.placeId).filter((id): id is PlaceId => !!id))]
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

		tx.store("events").add(event)
	}

	await tx.committed()
	announceChange([userId])
	return true
}

const logChanges = async (userId: UserId, changes: ProfileChange[]) => {
	if (!changes.length || (await isFull())) {
		return
	}

	const at = Date.now()
	const db = await openDb()
	const tx = db.transaction("events", "readwrite")

	for (const change of changes) {
		tx.store("events").add({ userId, at, kind: "profileChanged", ...change })
	}

	await tx.committed()
	announceChange([userId])
}

// Catalog types the profile's favorites list offers. Places are read as games instead.
const FAVORITE_TYPES = [8, 24, 3, 13, 18, 19, 17, 40, 10, 12, 38, 11, 2]
const FAVORITE_GAME_PAGES = 5
const FAVORITE_ITEM_PAGES = 3

const favoriteGame = ({ name, rootPlace }: ListedGame): FavoriteEntry =>
	rootPlace ? { name, placeId: rootPlace.id } : { name }

/** A list that fails to load keeps what was seen, so it never reads as all unfavorited. */
const checkFavorites = async (userId: UserId) => {
	const before = await getState(`favorites:${userId}`)
	const after: FavoritesSnapshot = { games: before?.games ?? {}, items: { ...before?.items } }

	// Lists that filled every page read, so they were cut off at the bottom.
	const capped = new Set<string>()

	const games = await pages(
		api.games.favorites,
		{ userId, limit: 100, sortOrder: "Desc" },
		{ maxPages: FAVORITE_GAME_PAGES },
	)

	if (games) {
		after.games = Object.fromEntries(games.map((game) => [String(game.id), favoriteGame(game)]))

		if (games.length >= FAVORITE_GAME_PAGES * 100) {
			capped.add("games")
		}
	}

	for (const type of FAVORITE_TYPES) {
		const items = await pages(
			api.catalog.favorites,
			{ userId, assetType: type, limit: 100 },
			{ maxPages: FAVORITE_ITEM_PAGES },
		)

		if (items) {
			after.items[type] = Object.fromEntries(
				items.map((item) => [String(item.id), { name: item.name }]),
			)

			if (items.length >= FAVORITE_ITEM_PAGES * 100) {
				capped.add(String(type))
			}
		}
	}

	await setState(`favorites:${userId}`, after)

	if (!before) {
		return games !== null
	}

	const changes: ProfileChange[] = []

	const compare = (
		kind: "game" | "item",
		was: Record<string, FavoriteEntry>,
		now: Record<string, FavoriteEntry>,
		cut: boolean,
	) => {
		const { added, removed } = favoriteDiff(Object.keys(was), Object.keys(now), cut)

		for (const id of added) {
			const entry = now[id]

			if (entry) {
				changes.push({ field: "favoriteAdded", after: { kind, id: Number(id), ...entry } })
			}
		}

		for (const id of removed) {
			const entry = was[id]

			if (entry) {
				changes.push({ field: "favoriteRemoved", before: { kind, id: Number(id), ...entry } })
			}
		}
	}

	compare("game", before.games, after.games, capped.has("games"))

	for (const type of FAVORITE_TYPES) {
		// A type first read now has nothing to compare against.
		if (before.items[type]) {
			compare("item", before.items[type], after.items[type] ?? {}, capped.has(String(type)))
		}
	}

	await logChanges(userId, changes)
	return games !== null
}

/** Null if a page failed. */
const followList = (userId: UserId, list: FollowList, maxPages: number): Promise<UserId[] | null> =>
	pages(api.friends.follows, { userId, list }, { maxPages })

const checkFollows = async (userId: UserId) => {
	const [followersCount, followingsCount] = await Promise.all([
		orNull(api.friends.count({ userId, list: "followers" })),
		orNull(api.friends.count({ userId, list: "followings" })),
	])

	if (followersCount === null || followingsCount === null) {
		return false
	}

	const fullFollowers = followersCount <= FULL_FOLLOW_LIST
	const followers = readableList(
		await followList(userId, "followers", fullFollowers ? 10 : 2),
		followersCount,
	)
	const followings =
		followingsCount <= FULL_FOLLOW_LIST
			? readableList(await followList(userId, "followings", 10), followingsCount)
			: null

	const before = await getState(`follows:${userId}`)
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

	const counts: ProfileChange[] = []

	if (before.followersCount !== followersCount) {
		counts.push({ field: "followers", before: before.followersCount, after: followersCount })
	}

	if (before.followingsCount !== followingsCount) {
		counts.push({ field: "followings", before: before.followingsCount, after: followingsCount })
	}

	await logChanges(userId, counts)

	const people: Array<[PeopleKind, UserId]> = []

	const diff = (was: UserId[], now: UserId[], added: PeopleKind, removed: PeopleKind) => {
		const change = listDiff(was, now)
		people.push(...change.added.map((id): [PeopleKind, UserId] => [added, id]))
		people.push(...change.removed.map((id): [PeopleKind, UserId] => [removed, id]))
	}

	if (followers && before.followers && after.followers) {
		diff(before.followers, after.followers, "followerAdded", "followerRemoved")
	} else if (followers && before.recentFollowers.length) {
		// Only the top of a long list is read. Leaving cannot be seen this way.
		people.push(
			...newAtTop(before.recentFollowers, followers).map((id): [PeopleKind, UserId] => [
				"followerAdded",
				id,
			]),
		)
	}

	if (followings && before.followings) {
		diff(before.followings, followings, "followingAdded", "followingRemoved")
	}

	if (!people.length || (await isFull())) {
		return true
	}

	const names = await userNames(people.map(([, id]) => id))
	const isRemoval = (kind: PeopleKind) => kind === "followerRemoved" || kind === "followingRemoved"
	const banned = await bannedAmong(
		names,
		people.filter(([kind]) => isRemoval(kind)).map(([, id]) => id),
	)
	const at = Date.now()
	const db = await openDb()
	const tx = db.transaction("events", "readwrite")

	for (const [kind, otherId] of people) {
		const why = isRemoval(kind) ? removedBecause(names, banned, otherId) : undefined
		tx.store("events").add({
			userId,
			at,
			kind,
			otherId,
			...(why ? { field: why } : {}),
			...namesFor(names, otherId),
		})
	}

	await tx.committed()
	announceChange([userId])
	return true
}

/** Only a list seen before counts, as someone may have hidden it before being watched. */
const compareHidden = async (userId: UserId, hidden: boolean) => {
	const key = `friendsHidden:${userId}` as const
	const wasHidden = (await getState(key)) === true

	if (hidden === wasHidden || (hidden && !(await getState(`friends:${userId}`)))) {
		return
	}

	if (hidden) {
		await setState(key, true)
	} else {
		await deleteState(key)
	}

	await logChanges(userId, [{ field: "friendsHidden", before: wasHidden, after: hidden }])
}

const checkFriends = async (userId: UserId) => {
	const [ids, total] = await Promise.all([
		friendIdsOf(userId),
		orNull(api.friends.count({ userId, list: "friends" })),
	])
	const readable = ids && readableList(ids, total ?? 0)
	const shown = readable ? await compareFriendList(userId, readable) : null

	if (readable && userId !== ownUserId) {
		await keep(userId, { friends: readable })
	}

	if (userId !== ownUserId && ids) {
		await compareHidden(userId, false)
	} else if (
		userId !== ownUserId &&
		total !== null &&
		!(await getState(`profile:${userId}`))?.isBanned &&
		(await friendListHidden(userId))
	) {
		await compareHidden(userId, true)
	}

	// Only Firefox has a live connection. On Chrome nothing else compares the user's own requests.
	if (userId === ownUserId && SETTINGS.get("profile.friendLog")) {
		await compareRequests(userId)
	}

	if (total !== null) {
		const before = await getState(`friendsCount:${userId}`)
		await setState(`friendsCount:${userId}`, total)

		if (before !== undefined && countNotShown(before, total, shown)) {
			await logChanges(userId, [{ field: "friends", before, after: total }])
		}
	}

	return !!ids || total !== null
}

/** Each says whether Roblox answered, so a failed one doesn't read as checked. */
const CHECKS: Record<CheckKind, (userId: UserId) => Promise<boolean>> = {
	friends: checkFriends,
	profile: checkProfile,
	badges: checkBadges,
	favorites: checkFavorites,
	follows: checkFollows,
}

// Each tick does the few most overdue checks, so a dozen people never means a dozen requests.
// Saved, as Chrome's worker can restart between ticks.
const TIMES_KEY = "watchTimes" satisfies StateKey

// Who is signed in, saved for an hour so it isn't asked on every tick.
const OWN_USER_KEY = "watchOwnUser" satisfies StateKey
const OWN_USER_EVERY = 60 * 60e3
let ownUserId: UserId | null = null

export const ownUser = async (): Promise<UserId | null> => {
	const saved = await getState(OWN_USER_KEY)

	if (saved && Date.now() - saved.at < OWN_USER_EVERY) {
		return (ownUserId = saved.id)
	}

	const id = (await orNull(api.users.authenticated()))?.id ?? null

	if (id) {
		await setState(OWN_USER_KEY, { id, at: Date.now() })
	}

	return (ownUserId = id ?? saved?.id ?? ownUserId)
}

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
const askPresence = async (ids: UserId[]) => {
	const found = await getPresences(ids)
	recordPresences(found, undefined, true)
	return found.length > 0
}

/** When each check last got an answer. "watchChecks" keeps when each last ran, which paces them. */
const ANSWERED = "watchChecksAnswered" satisfies StateKey

const answeredChecks = (): Promise<WatchChecks | undefined> => getState(ANSWERED)

/** When each check last ran and last got an answer. */
interface CheckLog {
	due: WatchChecks
	answered: WatchChecks
}

const readCheckLog = async (): Promise<CheckLog> => {
	const due = (await getState("watchChecks")) ?? {}
	// Data saved before failures were tracked separately counts every past run as answered.
	return { due, answered: (await answeredChecks()) ?? structuredClone(due) }
}

/** Saved before it runs too, so a stopped worker doesn't repeat it. */
const runCheck = async (log: CheckLog, userId: UserId, kind: CheckKind, check = CHECKS[kind]) => {
	const checks = (log.due[userId] ??= {})
	const previous = checks[kind]
	const turnedAway = turnedAwayCount()
	const at = (checks[kind] = Date.now())

	await setState("watchChecks", log.due)
	const answered = await check(userId)

	if (turnedAwayCount() === turnedAway) {
		if (answered) {
			;(log.answered[userId] ??= {})[kind] = at
			await setStates({ watchChecks: log.due, [ANSWERED]: log.answered })
		}

		return true
	}

	if (previous === undefined) {
		delete checks[kind]
	} else {
		checks[kind] = previous
	}

	await setState("watchChecks", log.due)
	return false
}

const waitOutHold = async () => {
	const wait = heldUntil() - Date.now()

	if (wait > 0) {
		await awakeDelay(wait)
	}
}

const tick = async () => {
	const watched = watchedIds()

	// Cooling off until Roblox's hold ends.
	if (busy || !SETTINGS.get("profile.lastSeen") || heldUntil() > Date.now()) {
		return
	}

	await exclusive(async () => {
		await ownUser()

		// Includes the user's own account, so their playtime and recent servers are known.
		const presenceOf = [...new Set([...watched, ...(ownUserId ? [ownUserId] : [])])]
		const times = (await getState(TIMES_KEY)) ?? {}
		const now = Date.now()
		const askNow =
			presenceOf.length > 0 &&
			now - (times.presence ?? 0) >= sharedInterval(PRESENCE_EVERY, globalFactor())
		const quickNow =
			watched.length > 0 && now - (times.quick ?? 0) >= sharedInterval(QUICK_EVERY, globalFactor())

		if (askNow) {
			times.presence = now
		}

		if (quickNow) {
			times.quick = now
		}

		if (askNow || quickNow) {
			await setState(TIMES_KEY, times)
		}

		if (askNow) {
			// Friends' presence comes live while connected, so only the rest are asked for.
			const friends = new Set((isLive() && ownUserId && (await getState(`friends:${ownUserId}`))) || [])
			const ids = presenceOf.filter((id) => !friends.has(id))

			if (!ids.length || (await askPresence(ids))) {
				times.answered = now
				await setState(TIMES_KEY, times)
			}
		}

		const log = await readCheckLog()

		if (quickNow) {
			for (const userId of await quickCheck(watched)) {
				await runCheck(log, userId, "profile")
			}
		}

		let allowed = true

		for (const { userId, kind } of mostOverdue(
			watched,
			log.due,
			latestPresence,
			(userId) => factorOf("user", userId),
			Date.now(),
			checksPerTick(currentLoad().checksPerMinute),
		)) {
			if (!(allowed = await runCheck(log, userId, kind))) {
				break
			}
		}

		// The user's own account too, so the friend log sees unfriends and unfollows.
		if (ownUserId && SETTINGS.get("profile.friendLog") && !watched.includes(ownUserId)) {
			const every = intervalsFor(1, globalFactor())

			for (const kind of OWN_KINDS) {
				if (!allowed) {
					break
				}

				if (Date.now() - (log.due[ownUserId]?.[kind] ?? 0) >= every[kind]) {
					allowed = await runCheck(log, ownUserId, kind)
				}
			}
		}
	})
}

const lastRefresh = new Map<UserId, number>()
const REFRESH_GAP = 3 * 60e3

const refresh = async (userId: UserId) => {
	if (!SETTINGS.get("profile.lastSeen") || !watchedIds().includes(userId)) {
		return
	}

	if (Date.now() - (lastRefresh.get(userId) ?? 0) < REFRESH_GAP) {
		return
	}

	pruneOlder(lastRefresh, Date.now(), REFRESH_GAP)
	lastRefresh.set(userId, Date.now())

	await exclusive(async () => {
		await askPresence([userId])

		const log = await readCheckLog()

		for (const kind of CHECK_KINDS) {
			const older = kind === "favorites" ? REFRESH_FAVORITES_OLDER : REFRESH_OLDER

			if (
				Date.now() - (log.due[userId]?.[kind] ?? 0) >= older &&
				!(await runCheck(log, userId, kind))
			) {
				break
			}
		}
	})
}

// Checks asked for by hand, paused between so a long list is spread out.
const FORCE_EACH = 60e3
const FORCE_ALL = 10 * 60e3
const FORCE_PAUSE = 1500
const lastForced = new Map<string, number>()
let forcingAll = false

const pause = () => awakeDelay(FORCE_PAUSE)

const saveProgress = (value: ActivityProgress) => storage.set("activityForceProgress", value)

// The user's own account isn't watched, but these checks feed the friend log.
const OWN_KINDS = ["friends", "follows"] as const

const forceUser = (userId: UserId) =>
	exclusive(async () => {
		await askPresence([userId])

		const log = await readCheckLog()
		const kinds = userId === ownUserId && !watchedIds().includes(userId) ? OWN_KINDS : CHECK_KINDS

		for (const kind of kinds) {
			if (!(await runCheck(log, userId, kind))) {
				await waitOutHold()
				await runCheck(log, userId, kind)
			}

			await pause()
		}
	})

// A "check all" stopped with the worker goes on if it stopped this recently.
const RESUME_WITHIN = 5 * 60e3

const forceAll = async (from = 0) => {
	const targets: Array<Exclude<ForceTarget, { kind: "all" }>> = [
		...watchedIds().map((id) => ({ kind: "user" as const, id })),
		...listIds("game").map((id) => ({ kind: "game" as const, id })),
		...listIds("group").map((id) => ({ kind: "group" as const, id })),
	]

	forcingAll = true

	try {
		for (let i = from; i < targets.length; i++) {
			await saveProgress({ done: i, total: targets.length, running: true, at: Date.now() })
			await waitOutHold()

			const target = must(targets[i], "target")
			lastForced.set(`${target.kind}:${target.id}`, Date.now())
			await (target.kind === "user" ? forceUser(target.id) : forceTrackedCheck(target.kind, target.id))
			await pause()
		}
	} finally {
		forcingAll = false
		await saveProgress({ done: targets.length, total: targets.length, running: false, at: Date.now() })
	}
}

/** "all" answers as soon as it starts and reports progress in storage. Others answer once done. */
const forceCheck = async (target: ForceTarget) => {
	if (!SETTINGS.get("profile.lastSeen")) {
		return { ok: false, reason: "off" }
	}

	pruneOlder(lastForced, Date.now(), FORCE_ALL)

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
		if (!watchedIds().includes(target.id) && target.id !== (await ownUser())) {
			return { ok: false, reason: "not watched" }
		}

		await forceUser(target.id)
		return { ok: true }
	}

	return { ok: await forceTrackedCheck(target.kind, target.id) }
}

/** So watching someone again starts afresh rather than from an old snapshot. */
const forgetUnwatched = async () => {
	const own = await ownUser()

	// The user's own friends and followers stay for the friend log, so the signed in user must be known.
	if (!own) {
		return
	}

	const keep = new Set([...watchedIds(), own])
	const db = await openDb()
	const tx = db.transaction("state", "readwrite")
	const store = tx.store("state")

	const forget = async () => {
		for (const key of await store.getAllKeys()) {
			if (typeof key === "string" && unwatchedSnapshot(key, keep)) {
				store.delete(key)
			}
		}
	}

	await Promise.all([forget(), tx.committed()])
}

const settingsLoaded = () => new Promise<void>((resolve) => SETTINGS.load(resolve))

export const startWatching = (): void => {
	everyMinute(() => void tick())

	contentScript.listen("activityRefresh", (userId) => void settingsLoaded().then(() => refresh(userId)))

	contentScript.listen("activityForceCheck", async (target, respond) => {
		await settingsLoaded()
		respond(await forceCheck(target).catch(() => ({ ok: false })))
	})

	contentScript.listen("activityChecks", async (userId, respond) => {
		await settingsLoaded()

		const due = (await getState("watchChecks")) ?? {}
		const tried = due[userId] ?? {}
		const times = checkTimes(tried, ((await answeredChecks()) ?? due)[userId] ?? {})
		const { presence = 0, answered = 0 } = (await getState(TIMES_KEY)) ?? {}

		if (watchedIds().includes(userId)) {
			if (answered) {
				times.presence = answered
			}

			if (presence > answered) {
				times.failedAt = Math.max(times.failedAt ?? 0, presence)
			}
		}

		respond(times)
	})

	// The check it stopped on is skipped, in case that check stops the worker every time.
	void storage.get("activityForceProgress").then(({ activityForceProgress: progress }) => {
		if (!progress?.running || forcingAll) {
			return
		}

		if (Date.now() - (progress.at ?? 0) < RESUME_WITHIN && progress.done + 1 < progress.total) {
			void settingsLoaded().then(() => forceAll(progress.done + 1))
		} else {
			void saveProgress({ ...progress, running: false })
		}
	})

	SETTINGS.load(() => {
		void tick()
		// Someone just added is looked at straight away.
		SETTINGS.onChange("profile.watchedUsers", () => void exclusive(forgetUnwatched).then(() => tick()))
	})
}
