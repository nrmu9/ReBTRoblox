import { storage } from "@/platform/extensionStorage"
import { api, isApiError, orNull } from "@/api"
import type { Responder } from "@/platform/messages"
import { everyMinute } from "@/platform/everyMinute"
import { contentScript } from "@/platform/messaging"
import { delay } from "@/util"
import { awakeDelay } from "@/features/activity/awake"
import {
	byCreator,
	byExperience,
	byItemType,
	byMonth,
	creatorKey,
	inRange,
	parseTransaction,
	SCAN_STATUS_KEY,
	SPEND_KINDS,
	type ScanStatus,
	totalOf,
	topItemsOf,
	type SpendKind,
	type SpendRecord,
} from "@/features/spending/data"
import {
	EARN_SOURCES,
	isEarnKind,
	parseEarnTypes,
	parseEarning,
	type EarnKind,
} from "@/features/spending/earnData"
import {
	backupSavedAt,
	caughtUp,
	countKind,
	getRecords,
	getScanState,
	getScanStates,
	isScanKind,
	newScanState,
	pageTimes,
	putRecords,
	saveBackup,
	setScanState,
	stateOf,
	type ScanKind,
	type ScanState,
} from "@/features/spending/store"
import { SETTINGS } from "@/platform/settings"
import { isRecord, type Page } from "@/api/check"
import type { TransactionRecord } from "@/api/endpoints/transactions"
import { insightsFor } from "@/features/spending/insightsSource"
import { createPace } from "@/features/spending/pace"
import {
	MOVE_SOURCES,
	isMoveKind,
	parseMove,
	parseMoveTypes,
	type MoveKind,
	type TransferKind,
} from "@/features/spending/moveData"
import { HttpStatus, isRateLimited, isServerError } from "@/api/http"
import { SECOND } from "@/util/time"
import type { UserId } from "@/api/ids"

// Runs in the background, so it continues with no Roblox tab open and only one run happens at a time.

const SPENDING_SETTINGS = [
	"transactions.totalSpent",
	"transactions.spendingBreakdown",
	"transactions.insights",
] as const
// Pending Robux alone reads only the newest sales, in earnings.ts.
const EARNING_SETTINGS = [
	"transactions.totalEarned",
	"transactions.revenueBreakdown",
	"transactions.insights",
] as const

const PAGE_SIZE = 100
// Opening the transactions page or a game page checks Purchase sooner.
const CHECK_EVERY: Record<SpendKind, number> = {
	Purchase: 30 * 60e3,
	CurrencyPurchase: 60 * 60e3,
	PremiumStipend: 60 * 60e3,
	TradeRobux: 24 * 60 * 60e3,
}
const REFRESH_AFTER = 2 * 60e3
// A kind behind Roblox's totals is read again. One that stays just as far behind is read again less often.
const STALE_REFRESH = 30 * 60e3
const STILL_STALE_REFRESH = 6 * 60 * 60e3
// How long a scan that Roblox refused or kept failing waits before trying again.
const RETRY_AFTER = 5 * 60e3
// Roblox's history sometimes returns 500 deep into it. Errors back off first, then end the run, then the scan.
const ERROR_WAIT = 5e3
const LONGEST_ERROR_WAIT = 60e3
const ERRORS_PER_RUN = 5
const FAILED_RUNS = 3
// Roblox's error code for paging further back than it allows.
const PAST_PAGING_LIMIT = 29
// Which kinds of transactions a history has changes rarely.
const TYPES_EVERY = 6 * 60 * 60e3
const TYPES_RETRY = 10 * 60e3

const isSpendingEnabled = (): boolean =>
	SPENDING_SETTINGS.some((path) => SETTINGS.get(path)) ||
	(SETTINGS.get("gamedetails.enabled") && SETTINGS.get("gamedetails.totalSpent"))

export const isEarningEnabled = (): boolean => EARNING_SETTINGS.some((path) => SETTINGS.get(path))

// DevEx, sent Robux and the like only matter to the balance line.
const isBalanceEnabled = (): boolean => SETTINGS.get("transactions.insights")

const isKindEnabled = (kind: ScanKind): boolean =>
	isMoveKind(kind) ? isBalanceEnabled() : isEarnKind(kind) ? isEarningEnabled() : isSpendingEnabled()

const isScanEnabled = (): boolean => isSpendingEnabled() || isEarningEnabled()

const typeOf = (kind: ScanKind): string =>
	isMoveKind(kind) ? MOVE_SOURCES[kind].type : isEarnKind(kind) ? EARN_SOURCES[kind].type : kind

const isTransfer = (kind: ScanKind): kind is TransferKind =>
	kind === "CurrencyTransfer" || kind === "RobloxSelectTransfer"

// Kinds that now keep more than before are read again once. The additions were who got sent Robux, then transfer ids for refunds.
const KIND_VERSIONS: Partial<Record<ScanKind, number>> = {
	CurrencyTransfer: 3,
	RobloxSelectTransfer: 2,
	IndividualToGroup: 2,
}

const pace = createPace({
	load: async () => (await storage.get("spendingPace")).spendingPace ?? null,
	save: (state) => void storage.set("spendingPace", state),
	stayAwake: () => storage.get("spendingPace"),
	wait: delay,
	now: Date.now,
})

// Not retried here. A failed page is noted and the scan continues later.
const historyPage = (userId: UserId, kind: ScanKind, cursor: string) =>
	api.transactions.list(
		{ userId, transactionType: typeOf(kind), limit: PAGE_SIZE, cursor },
		{ retries: 0, paced: true },
	)

const parseOf = (raw: TransactionRecord, kind: ScanKind, userId: UserId): SpendRecord | null =>
	isMoveKind(kind)
		? parseMove(raw, kind, userId)
		: isEarnKind(kind)
			? (parseEarning(raw, kind, userId) ?? (isTransfer(kind) ? parseMove(raw, kind, userId) : null))
			: parseTransaction(raw, kind, userId)

type PageResult =
	| { type: "page"; data: TransactionRecord[]; next: string | null }
	| { type: "end" }
	| { type: "serverError" }
	/** Roblox's rate limit, to be waited out for at least ms. */
	| { type: "limited"; ms: number }
	| { type: "failed" }

const pastPagingLimit = (data: unknown): boolean => {
	const errors = isRecord(data) ? data["errors"] : null
	return (
		Array.isArray(errors) &&
		errors.some((error) => isRecord(error) && error["code"] === PAST_PAGING_LIMIT)
	)
}

/** Tells a history page apart from its end, a server error and any other failure. */
export const fetchPage = async (answer: Promise<Page<TransactionRecord>>): Promise<PageResult> => {
	try {
		const page = await answer
		return { type: "page", data: page.items, next: page.next || null }
	} catch (err) {
		if (!isApiError(err)) {
			throw err
		}

		if (err.kind === "status" && isServerError(err.status)) {
			return { type: "serverError" }
		}

		if (err.kind === "status" && isRateLimited(err.status)) {
			const reset = Number(err.headers?.get("x-ratelimit-reset"))
			return { type: "limited", ms: Math.max(err.retryAfter ?? 0, (reset || 0) * SECOND) }
		}

		return err.kind === "status" && err.status === HttpStatus.BadRequest && pastPagingLimit(err.data)
			? { type: "end" }
			: { type: "failed" }
	}
}

let historyTypes: { userId: UserId; at: number; flags: Record<string, unknown> } | null = null
let typesAsked: { userId: UserId; at: number; answer: Promise<void> } | null = null

// Stored, as Chrome restarts the background every minute or so.
const typesKept = storage.get("spendingTypes").then((data) => {
	historyTypes ??= data.spendingTypes ?? null
	lastUserId ??= historyTypes?.userId ?? null
})

const askTypes = (userId: UserId): Promise<void> => {
	if (typesAsked?.userId !== userId || Date.now() - typesAsked.at >= TYPES_RETRY) {
		const answer = orNull(api.transactions.types({ userId }, { paced: true })).then((flags) => {
			if (flags) {
				historyTypes = { userId, at: Date.now(), flags }
				void storage.set("spendingTypes", historyTypes)
			}
		})
		typesAsked = { userId, at: Date.now(), answer }
	}

	return typesAsked.answer
}

/** Roblox's flags for which kinds of transactions the history has. Null if unknown. */
const typesOf = async (userId: UserId): Promise<Record<string, unknown> | null> => {
	await typesKept

	if (historyTypes?.userId !== userId) {
		await askTypes(userId)
	} else if (Date.now() - historyTypes.at >= TYPES_EVERY) {
		// The old answer is used until the new one arrives.
		void askTypes(userId)
	}

	return historyTypes?.userId === userId ? historyTypes.flags : null
}

/** The kinds of earnings the history has, so missing kinds cost no requests. Null if unknown. */
export const earnKindsOf = async (userId: UserId): Promise<EarnKind[] | null> => {
	const flags = await typesOf(userId)
	return flags && parseEarnTypes(flags)
}

const moveKindsOf = async (userId: UserId): Promise<MoveKind[]> => {
	const flags = await typesOf(userId)
	return flags ? parseMoveTypes(flags) : []
}

let scanningUser: number | null = null

const statusOf = async (userId: UserId): Promise<ScanStatus> => {
	const [scans, purchaseCount, sales] = await Promise.all([
		getScanStates(userId),
		countKind(userId, "Purchase"),
		countKind(userId, "Sale"),
	])
	const purchases = stateOf(scans, "Purchase")
	const earnKinds = historyTypes?.userId === userId ? parseEarnTypes(historyTypes.flags) : null
	let earningsComplete = earnKinds !== null
	let earningsReachedLimit = false

	for (const kind of earnKinds ?? []) {
		const state = stateOf(scans, kind)
		earningsComplete &&= state.complete
		earningsReachedLimit ||= state.reachedLimit
	}

	return {
		userId,
		scanning: scanningUser === userId,
		complete: purchases.complete,
		reachedLimit: purchases.reachedLimit,
		purchases: purchaseCount,
		earningsComplete,
		earningsReachedLimit,
		sales,
		at: Date.now(),
	}
}

export const getScanStatus = async (userId: UserId): Promise<ScanStatus> => {
	if (isEarningEnabled()) {
		await earnKindsOf(userId)
	}

	return statusOf(userId)
}

let announced = ""

/** Tells open pages when anything they show has changed. */
export const announce = async (userId: UserId, changed = false) => {
	const status = await statusOf(userId)
	const json = JSON.stringify({ ...status, at: 0, scanning: false })

	if (changed || json !== announced) {
		announced = json
		await storage.set(SCAN_STATUS_KEY, status)
	}
}

/** False once Roblox's limit is met, which ends the whole run. */
const scanKind = async (userId: UserId, kind: ScanKind): Promise<boolean> => {
	const state = await getScanState(userId, kind)
	const version = KIND_VERSIONS[kind]

	if (version && (state.version ?? 1) < version) {
		Object.assign(state, newScanState(), { version, seenTo: undefined, runNewest: undefined })
		await setScanState(userId, kind, state)
	}

	const startedAt = state.cursor
	const failedBefore = state.failedRuns
	const catchingUp = state.cursor !== null ? state.catchingUp : state.complete
	let cursor = state.cursor ?? ""
	let errors = 0

	const save = (changes: Partial<ScanState>) => setScanState(userId, kind, Object.assign(state, changes))
	const finish = (changes: Partial<ScanState> = {}) =>
		save({
			cursor: null,
			catchingUp: false,
			checkedAt: Date.now(),
			failedRuns: 0,
			runNewest: undefined,
			...changes,
		})
	// Only a run that read through to known records moves seenTo. A run given up on doesn't.
	const readThrough = (): Partial<ScanState> =>
		state.runNewest !== undefined && state.runNewest > (state.seenTo ?? -Infinity)
			? { seenTo: state.runNewest }
			: {}

	while (isKindEnabled(kind)) {
		await pace.turn()
		const page = await fetchPage(historyPage(userId, kind, cursor))

		if (page.type === "limited") {
			await pace.limited(page.ms)
			await save({ cursor: cursor || null, catchingUp })
			return false
		}

		await pace.answered()

		if (page.type === "failed") {
			// Signed out or refused by Roblox. Tried again a little later.
			await save({ cursor: cursor || null, catchingUp, checkedAt: Date.now() })
			return true
		}

		if (page.type === "end") {
			await finish({ complete: true, reachedLimit: true, ...readThrough() })
			return true
		}

		if (page.type === "serverError") {
			errors++

			// Counted before the wait, as Chrome may stop the background during it.
			if (errors === 1) {
				const failedRuns = cursor && startedAt === cursor ? failedBefore + 1 : 1

				if (failedRuns >= FAILED_RUNS) {
					await finish({ complete: true, reachedLimit: true })
					return true
				}

				await save({ cursor: cursor || null, catchingUp, failedRuns })
			}

			if (errors < ERRORS_PER_RUN) {
				await awakeDelay(Math.min(ERROR_WAIT * 2 ** (errors - 1), LONGEST_ERROR_WAIT))
				continue
			}

			await save({ cursor: cursor || null, catchingUp, checkedAt: Date.now() })
			return true
		}

		errors = 0
		const records = page.data
			.map((raw) => parseOf(raw, kind, userId))
			.filter((record): record is SpendRecord => !!record)
		const { known, changed } = await putRecords(records)

		if (changed) {
			unsaved.add(userId)
		}

		const times = pageTimes(page.data)

		if (times) {
			state.runNewest = Math.max(state.runNewest ?? times.newest, times.newest)
		}

		const more = !!page.next && !(catchingUp && caughtUp(known, times?.oldest, state.seenTo))

		if (page.next && more) {
			cursor = page.next
			await save({ cursor, catchingUp, failedRuns: 0 })
		} else {
			await finish({ ...readThrough(), ...(page.next ? {} : { complete: true }) })
		}

		await announce(userId, changed)

		if (!more) {
			return true
		}
	}

	return true
}

const SIGNED_OUT_WAIT = 10 * 60e3
const BACKUP_EVERY = 10 * 60e3
const FIRST_READ_BACKUP_EVERY = 60 * 60e3

// Users whose new transactions aren't in the backup yet.
const unsaved = new Set<number>()

const backUp = async (userId: UserId) => {
	const savedAt = await backupSavedAt(userId)
	const every = (await getScanState(userId, "Purchase")).complete ? BACKUP_EVERY : FIRST_READ_BACKUP_EVERY

	// A missing backup is saved at once, which covers updating from a version without backups.
	if (savedAt && (!unsaved.has(userId) || Date.now() - savedAt < every)) {
		return
	}

	unsaved.delete(userId)
	await saveBackup(userId).catch((error: unknown) => {
		unsaved.add(userId)
		console.warn("[btr] history backup failed", error)
	})
}

let lastUserId: UserId | null = null
let signedOutAt = 0
let running: Promise<void> | null = null
// Kinds a page asked to check now, rather than when they're next due.
const wanted = new Set<ScanKind>()

const checkEvery = (kind: ScanKind): number =>
	isMoveKind(kind)
		? MOVE_SOURCES[kind].checkEvery
		: isEarnKind(kind)
			? EARN_SOURCES[kind].checkEvery
			: CHECK_EVERY[kind]

// checkedAt only changes when a run ends, so one cut short by the background resumes at once.
const isDue = (state: ScanState, kind: ScanKind) =>
	wanted.has(kind) ||
	Date.now() - state.checkedAt >=
		(state.cursor !== null || !state.complete ? RETRY_AFTER : checkEvery(kind))

const dueKinds = async (userId: UserId): Promise<ScanKind[]> => {
	const kinds: ScanKind[] = [
		...(isSpendingEnabled() ? SPEND_KINDS : []),
		...(isEarningEnabled() ? ((await earnKindsOf(userId)) ?? []) : []),
		...(isBalanceEnabled() ? await moveKindsOf(userId) : []),
	]
	const scans = await getScanStates(userId)
	const due = kinds.filter((kind) => isDue(stateOf(scans, kind), kind))

	// Kinds a page is waiting for go first.
	return due.toSorted((a, b) => Number(wanted.has(b)) - Number(wanted.has(a)))
}

const scanAll = async () => {
	await typesKept

	if ((await pace.resting()) || (lastUserId !== null && !(await dueKinds(lastUserId)).length)) {
		return
	}

	if (Date.now() - signedOutAt < SIGNED_OUT_WAIT) {
		return
	}

	const userId = (await orNull(api.users.authenticated()))?.id ?? null

	if (!userId) {
		signedOutAt = Date.now()
		return
	}

	signedOutAt = 0

	lastUserId = userId
	scanningUser = userId

	try {
		for (const kind of await dueKinds(userId)) {
			wanted.delete(kind)

			if (!isKindEnabled(kind)) {
				continue
			}

			if (!(await scanKind(userId, kind))) {
				wanted.add(kind)
				break
			}
		}
	} finally {
		scanningUser = null
		await announce(userId)
		await backUp(userId)
	}
}

const runScan = (): void => {
	if (!running && isScanEnabled()) {
		running = scanAll()
			.catch((err) => console.error(err))
			.finally(() => {
				running = null
			})
	}
}

/** Checks a kind soon, if it wasn't checked lately. */
const refreshKind = async (userId: UserId, kind: ScanKind, after = REFRESH_AFTER) => {
	const state = await getScanState(userId, kind)

	// A page is signed in as someone else, so the scan asks who it is again.
	if (userId !== lastUserId) {
		lastUserId = null
		signedOutAt = 0
	}

	if (Date.now() - state.checkedAt >= after) {
		wanted.add(kind)
		runScan()
		return true
	}

	return false
}

/** A transactions page shares Roblox's limit, so the scan leaves it room for a while. */
export const refreshForPage = async (userId: UserId, kind: ScanKind): Promise<void> => {
	pace.pageAsked()
	await refreshKind(userId, kind)
}

const readWhileBehind = new Map<string, { by: string; at: number }>()

const refreshStale = async (userId: UserId, behind: Readonly<Record<string, string>>) => {
	for (const [kind, by] of Object.entries(behind)) {
		const last = readWhileBehind.get(kind)

		// Sent transfers and Returned come from the history of another kind in their group.
		if (!isScanKind(kind) || (last?.by === by && Date.now() - last.at < STILL_STALE_REFRESH)) {
			continue
		}

		if (await refreshKind(userId, kind, STALE_REFRESH)) {
			readWhileBehind.set(kind, { by, at: Date.now() })
		}
	}
}

export interface SpendingSummary {
	status: ScanStatus
	spent: { robux: number; count: number }
	trades: { robux: number; count: number }
	types: ReturnType<typeof byItemType>
	months: ReturnType<typeof byMonth>
	since: number | null
	/** Robux bought and Premium Robux, for working out the money spent. */
	robuxIn: SpendRecord[]
}

const purchasesOf = async (userId: UserId) =>
	(await getRecords(userId)).filter((record) => record.kind === "Purchase")

const summaryOf = async (userId: UserId): Promise<SpendingSummary> => {
	const records = await getRecords(userId)
	const purchases = records.filter((record) => record.kind === "Purchase")

	return {
		status: await getScanStatus(userId),
		spent: totalOf(purchases),
		trades: totalOf(records.filter((record) => record.kind === "TradeRobux")),
		types: byItemType(purchases),
		months: byMonth(purchases),
		since: purchases[0]?.at ?? null,
		robuxIn: records.filter(
			(record) => record.kind === "CurrencyPurchase" || record.kind === "PremiumStipend",
		),
	}
}

const isFrom = (record: SpendRecord, creator: string | undefined, universeId: number | undefined) =>
	(!creator ||
		(!!record.creatorType &&
			!!record.creatorId &&
			creatorKey(record.creatorType, record.creatorId) === creator)) &&
	(!universeId || record.universeId === universeId)

// A database that fails answers null, rather than leaving the page waiting.
export const answer = <T>(promise: Promise<T>, respond: Responder<T | null>) =>
	promise.then(
		(result) => respond(result),
		(err) => {
			console.error(err)
			respond(null)
		},
	)

if (__BACKGROUND__) {
	SETTINGS.load(() => {
		everyMinute(runScan)
		runScan()

		for (const path of [
			...SPENDING_SETTINGS,
			...EARNING_SETTINGS,
			"gamedetails.totalSpent",
			"gamedetails.enabled",
		] as const) {
			SETTINGS.onChange(path, runScan)
		}
	})

	contentScript.listenAll({
		spendingRefresh(userId, respond) {
			answer(refreshForPage(userId, "Purchase"), respond)
		},
		spendingSummary(userId, respond) {
			answer(summaryOf(userId), respond)
		},
		spendingGroups({ userId, from, to }, respond) {
			answer(
				purchasesOf(userId).then((purchases) => {
					const shown = inRange(purchases, from, to)
					return {
						total: totalOf(shown),
						creators: byCreator(shown),
						experiences: byExperience(shown),
					}
				}),
				respond,
			)
		},
		spendingPurchases({ userId, creator, universeId, from, to }, respond) {
			answer(
				purchasesOf(userId).then((purchases) =>
					inRange(purchases, from, to)
						.filter((record) => isFrom(record, creator, universeId))
						.toReversed(),
				),
				respond,
			)
		},
		spendingInsights({ userId, range, wait }, respond) {
			answer(
				getScanStatus(userId).then(async (status) => {
					const spending = isSpendingEnabled()
					const earnings = isEarningEnabled()
					const kinds = [
						...(spending ? SPEND_KINDS : []),
						...(earnings ? ((await earnKindsOf(userId)) ?? []) : []),
						...(isBalanceEnabled() ? await moveKindsOf(userId) : []),
					]
					pace.pageAsked()
					const insights = await insightsFor(userId, range, {
						spending,
						earnings,
						kinds,
						status,
						wait: wait === true,
					})

					void refreshStale(userId, insights.stale)
					return insights
				}),
				respond,
			)
		},
		spendingGame({ userId, universeId }, respond) {
			refreshKind(userId, "Purchase").catch((err: unknown) => console.error(err))
			answer(
				Promise.all([purchasesOf(userId), getScanState(userId, "Purchase")]).then(
					([purchases, state]) => {
						const inGame = purchases.filter((record) => record.universeId === universeId)
						return {
							...totalOf(inGame),
							last: inGame.at(-1)?.at ?? null,
							top: topItemsOf(inGame, 3),
							complete: state.complete,
						}
					},
				),
				respond,
			)
		},
	})
}
