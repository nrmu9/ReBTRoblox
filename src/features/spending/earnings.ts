import { netRefunds } from "@/features/spending/data"
import { api } from "@/api"
import { contentScript } from "@/platform/messaging"
import { delay } from "@/util"
import {
	byMonth,
	inRange,
	type GroupTotal,
	type ScanStatus,
	totalOf,
	type SpendRecord,
	type Total,
} from "@/features/spending/data"
import { withGroupNames } from "@/features/spending/groupNames"
import {
	byBuyer,
	byItem,
	byPayer,
	bySaleExperience,
	bySource,
	EARN_SOURCES,
	holdFrom,
	isEarned,
	isGroupPayout,
	isIn,
	isReceived,
	isSale,
	mergeHold,
	PENDING_KINDS,
	pendingSoon,
	readPendingPage,
	type EarnKind,
	type Hold,
	type PendingPage,
	type PendingSoon,
	type SourceTotal,
} from "@/features/spending/earnData"
import {
	announce,
	answer,
	earnKindsOf,
	fetchPage,
	getScanStatus,
	isEarningEnabled,
	refreshForPage,
} from "@/features/spending/scan"
import { getPendingState, getRecords, setPendingState } from "@/features/spending/store"
import type { TransactionOwner } from "@/api/endpoints/economy"
import type { GroupId, UserId } from "@/api/ids"

export interface EarningsSummary {
	status: ScanStatus
	earned: Total
	received: Total
	sources: SourceTotal[]
	receivedSources: SourceTotal[]
	months: ReturnType<typeof byMonth>
	since: number | null
	sales: number
}

export interface EarningsGroups {
	total: Total
	sales: number
	items: GroupTotal[]
	experiences: GroupTotal[]
	buyers: GroupTotal[]
	/** Null if no community has ever paid. */
	communities: GroupTotal[] | null
}

export interface PendingAnswer extends PendingSoon {
	/** When the pending sales were last read, or 0 if never. */
	checkedAt: number
	checking: boolean
}

const earnedOf = async (userId: UserId) => netRefunds(await getRecords(userId)).filter(isEarned)

const summaryOf = async (userId: UserId): Promise<EarningsSummary> => {
	const records = netRefunds(await getRecords(userId))
	const earned = records.filter(isEarned)
	const received = records.filter(isReceived)

	return {
		status: await getScanStatus(userId),
		earned: totalOf(earned),
		received: totalOf(received),
		sources: bySource(earned),
		receivedSources: bySource(received),
		months: byMonth(earned),
		since: earned[0]?.at ?? null,
		sales: earned.filter(isSale).length,
	}
}

const groupsOf = async (userId: UserId, from?: number, to?: number): Promise<EarningsGroups> => {
	const earned = await earnedOf(userId)
	const shown = inRange(earned, from, to)

	return {
		total: totalOf(shown),
		sales: shown.filter(isSale).length,
		items: byItem(shown),
		experiences: bySaleExperience(shown),
		buyers: byBuyer(shown),
		communities: earned.some(isGroupPayout) ? await withGroupNames(byPayer(shown)) : null,
	}
}

// Pending sales are the newest, so reading stops this many pages after the last one.
const PAGES_PAST_PENDING = 2
// Across all kinds, per check.
const MAX_PENDING_PAGES = 50
const PENDING_GAP = 2e3
const PENDING_REFRESH = 30 * 60e3

// Uses the economy host like RoValra does, so it doesn't wait behind the history scan's rate limit.
const pendingPage = (owner: TransactionOwner, kind: EarnKind, cursor: string) =>
	api.economy.transactions({ ...owner, transactionType: EARN_SOURCES[kind].type, cursor })

/** Reads the pending sales of each kind and the newest released ones. Null if Roblox refused. */
const readPending = async (
	owner: TransactionOwner,
	kinds: readonly EarnKind[],
	hold: Hold | null | undefined,
): Promise<PendingPage | null> => {
	const result: PendingPage = { pending: [], seen: [] }
	const readAt = Date.now()
	const longest = hold?.max ?? null
	let pages = 0

	for (const kind of kinds) {
		let cursor = ""
		let quiet = 0

		while (pages < MAX_PENDING_PAGES) {
			if (pages++ > 0) {
				await delay(PENDING_GAP)
			}

			const page = await fetchPage(pendingPage(owner, kind, cursor))

			if (page.type === "end") {
				break
			}

			if (page.type !== "page") {
				return null
			}

			const read = readPendingPage(page.data, kind, readAt)
			result.pending.push(...read.pending)
			result.seen.push(...read.seen)
			quiet = read.pending.length ? 0 : quiet + 1
			const released =
				longest !== null && read.seen.length > 0 && read.seen.every((seen) => seen.age > longest)

			if (!page.next || quiet >= PAGES_PAST_PENDING || released) {
				break
			}

			cursor = page.next
		}
	}

	return result
}

const userRuns = new Map<number, Promise<void>>()

const checkUserPending = (userId: UserId): void => {
	if (userRuns.has(userId)) {
		return
	}

	const run = (async () => {
		const state = await getPendingState(userId)

		if (Date.now() - state.checkedAt < PENDING_REFRESH) {
			return
		}

		const had = await earnKindsOf(userId)

		if (!had) {
			return
		}

		const kinds = PENDING_KINDS.filter((kind) => had.includes(kind))
		const read = kinds.length
			? await readPending({ owner: "users", id: userId }, kinds, state.hold)
			: { pending: [], seen: [] }

		if (read) {
			await setPendingState(userId, {
				checkedAt: Date.now(),
				hold: mergeHold(state.hold, holdFrom(read.seen)),
				pending: read.pending,
			})
		}
	})()
		.catch((err) => console.error(err))
		.finally(() => {
			userRuns.delete(userId)
			void announce(userId, true)
		})

	userRuns.set(userId, run)
}

const userPending = async (userId: UserId, refresh: boolean): Promise<PendingAnswer> => {
	if (refresh) {
		checkUserPending(userId)
	}

	const state = await getPendingState(userId)

	return {
		...pendingSoon(state.pending, state.hold, Date.now()),
		checkedAt: state.checkedAt,
		checking: userRuns.has(userId),
	}
}

interface GroupPending {
	checkedAt: number
	hold: Hold | null
	page: PendingPage
}

// Communities are read only while their revenue page is open, so this lives as long as the background.
const groupCache = new Map<number, GroupPending>()
const groupRuns = new Map<number, Promise<GroupPending | null>>()

const groupPending = async (groupId: GroupId): Promise<PendingSoon | null> => {
	let cached = groupCache.get(groupId)

	if (!cached || Date.now() - cached.checkedAt >= PENDING_REFRESH) {
		let run = groupRuns.get(groupId)

		if (!run) {
			run = readPending({ owner: "groups", id: groupId }, ["Sale"], cached?.hold)
				.then((page) => {
					if (!page) {
						return null
					}

					const entry = {
						checkedAt: Date.now(),
						hold: mergeHold(groupCache.get(groupId)?.hold, holdFrom(page.seen)),
						page,
					}
					groupCache.set(groupId, entry)
					return entry
				})
				.finally(() => groupRuns.delete(groupId))
			groupRuns.set(groupId, run)
		}

		cached = (await run) ?? undefined
	}

	return cached ? pendingSoon(cached.page.pending, cached.hold, Date.now()) : null
}

if (__BACKGROUND__) {
	contentScript.listenAll({
		earningsRefresh(userId, respond) {
			answer(isEarningEnabled() ? refreshForPage(userId, "Sale") : Promise.resolve(), respond)
		},
		earningsSummary(userId, respond) {
			answer(summaryOf(userId), respond)
		},
		earningsGroups({ userId, from, to }, respond) {
			answer(groupsOf(userId, from, to), respond)
		},
		earningsRecords({ userId, list, key, from, to }, respond) {
			answer(
				earnedOf(userId).then((records: SpendRecord[]) =>
					inRange(records, from, to)
						.filter((record) => isIn(record, list, key))
						.toReversed(),
				),
				respond,
			)
		},
		earningsPending({ userId, refresh }, respond) {
			answer(userPending(userId, refresh), respond)
		},
		groupPending(groupId, respond) {
			answer<PendingSoon | null>(groupPending(groupId), respond)
		},
	})
}
