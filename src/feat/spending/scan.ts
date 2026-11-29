import type { Responder } from "@/core/messages"
import { IS_BACKGROUND_PAGE, STORAGE } from "@/core/env"
import { everyMinute } from "@/core/everyMinute"
import { contentScript } from "@/core/messaging"
import { delay, getJson } from "@/core/util"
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
	type SpendKind,
	type SpendRecord,
} from "@/feat/spending/data"
import { getRecords, getScanState, putRecords, setScanState, type ScanState } from "@/feat/spending/store"
import { SETTINGS } from "@/feat/settings"

// One scan of your transaction history, for all three spending features, run
// by the background so it carries on with no Roblox tab open and only ever
// runs once at a time. The first run reads the whole history, newest first, a
// page at a time; later ones read only what is new, stopping at the first
// transaction they already have. A run cut short, by the browser closing or
// Chrome stopping the background, picks up where it left off.

/** The settings that use the scan; it runs while any of them is on. */
const SPENDING_SETTINGS = ["transactions.totalSpent", "transactions.spendingBreakdown"] as const

const PAGE_SIZE = 100
// The time between pages, as reading many thousands of purchases quickly would
// soon run into Roblox's rate limits for the whole extension.
const PAGE_GAP = 5e3
// How often each kind looks for new transactions. Purchases change most, and
// opening the transactions page or a game page checks them sooner.
const CHECK_EVERY: Record<SpendKind, number> = {
	Purchase: 10 * 60e3,
	CurrencyPurchase: 60 * 60e3,
	PremiumStipend: 60 * 60e3,
	TradeRobux: 24 * 60 * 60e3,
}
// A page asking for fresh numbers gets them if the last check is older than this.
const REFRESH_AFTER = 60e3
// How long a scan that Roblox refused or kept failing waits before trying again.
const RETRY_AFTER = 5 * 60e3
// Roblox's history sometimes fails deep into it with 500s. Each failure waits
// longer, up to a point; enough in a row end the run, to try again later, and
// enough runs failing at the same place end the scan there.
const ERROR_WAIT = 5e3
const LONGEST_ERROR_WAIT = 60e3
const ERRORS_PER_RUN = 5
const FAILED_RUNS = 3
// Roblox's error code for paging further back than it allows.
const PAST_PAGING_LIMIT = 29

const isSpendingEnabled = (): boolean =>
	SPENDING_SETTINGS.some((path) => SETTINGS.get(path)) ||
	(SETTINGS.get("gamedetails.enabled") && SETTINGS.get("gamedetails.totalSpent"))

const historyUrl = (userId: number, kind: SpendKind, cursor: string) =>
	`https://apis.roblox.com/transaction-records/v1/users/${userId}/transactions?limit=${PAGE_SIZE}&transactionType=${kind}&itemPricingType=PaidAndLimited${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`

type PageResult =
	| { type: "page"; data: unknown[]; next: string | null }
	| { type: "end" }
	| { type: "serverError" }
	| { type: "failed" }

const fetchPage = async (userId: number, kind: SpendKind, cursor: string): Promise<PageResult> => {
	const res = await fetch(historyUrl(userId, kind, cursor), { credentials: "include" }).catch(() => null)

	if (!res) {
		return { type: "failed" }
	}

	if (res.status >= 500) {
		return { type: "serverError" }
	}

	const json = await res.json().catch(() => null)

	if (res.status === 400 && json?.errors?.some((error: any) => error?.code === PAST_PAGING_LIMIT)) {
		return { type: "end" }
	}

	if (!res.ok || !Array.isArray(json?.data)) {
		return { type: "failed" }
	}

	return {
		type: "page",
		data: json.data,
		next: typeof json.nextPageCursor === "string" && json.nextPageCursor ? json.nextPageCursor : null,
	}
}

// Status

let scanningUser: number | null = null

const statusOf = async (userId: number): Promise<ScanStatus> => {
	const purchases = await getScanState(userId, "Purchase")
	const records = await getRecords(userId)

	return {
		userId,
		scanning: scanningUser === userId,
		complete: purchases.complete,
		reachedLimit: purchases.reachedLimit,
		purchases: records.filter((record) => record.kind === "Purchase").length,
		at: Date.now(),
	}
}

// Also what keeps Chrome's background running through a long scan: it stops
// after 30 seconds with no extension calls.
const announce = async (userId: number) => STORAGE.set({ [SCAN_STATUS_KEY]: await statusOf(userId) })

// Scanning

/**
 * One run of a kind: from where the last one stopped, or from the newest
 * transaction. Ends at the end of the history, at a transaction it already
 * has when catching up, or when Roblox keeps failing, saving where it got to
 * after every page.
 */
const scanKind = async (userId: number, kind: SpendKind): Promise<void> => {
	const state = await getScanState(userId, kind)
	const startedAt = state.cursor
	const catchingUp = state.cursor !== null ? state.catchingUp : state.complete
	let cursor = state.cursor ?? ""
	let errors = 0

	const save = (changes: Partial<ScanState>) => setScanState(userId, kind, Object.assign(state, changes))
	const finish = (changes: Partial<ScanState> = {}) =>
		save({ cursor: null, catchingUp: false, checkedAt: Date.now(), failedRuns: 0, ...changes })

	while (isSpendingEnabled()) {
		const page = await fetchPage(userId, kind, cursor)

		if (page.type === "failed") {
			// Signed out, or Roblox refused: tried again a little later.
			await save({ cursor: cursor || null, catchingUp, checkedAt: Date.now() })
			return
		}

		if (page.type === "end") {
			await finish({ complete: true, reachedLimit: true })
			return
		}

		if (page.type === "serverError") {
			errors++

			if (errors < ERRORS_PER_RUN) {
				await delay(Math.min(ERROR_WAIT * 2 ** (errors - 1), LONGEST_ERROR_WAIT))
				continue
			}

			const failedRuns = cursor && startedAt === cursor ? state.failedRuns + 1 : 1

			if (failedRuns >= FAILED_RUNS) {
				await finish({ complete: true, reachedLimit: true })
			} else {
				await save({ cursor: cursor || null, catchingUp, checkedAt: Date.now(), failedRuns })
			}

			return
		}

		errors = 0
		const records = page.data
			.map((raw) => parseTransaction(raw, kind, userId))
			.filter((record): record is SpendRecord => !!record)
		const known = await putRecords(records)
		const more = !!page.next && !(catchingUp && known > 0)

		if (page.next && more) {
			cursor = page.next
			await save({ cursor, catchingUp, failedRuns: 0 })
		} else {
			await finish(page.next ? {} : { complete: true })
		}

		if (kind === "Purchase") {
			await announce(userId)
		}

		if (!more) {
			return
		}

		await delay(PAGE_GAP)
	}
}

// Waited before asking who is signed in again, after finding no one was.
const SIGNED_OUT_WAIT = 10 * 60e3

let lastUserId: number | null = null
let signedOutAt = 0
let running: Promise<void> | null = null
// Kinds a page asked to check now, rather than when they're next due.
const wanted = new Set<SpendKind>()

// An unfinished scan goes on at the next check, unless its last run ended on
// Roblox failing, which is given this long first. checkedAt only changes when
// a run ends, so one cut short by the background stopping goes on at once.
const isDue = (state: ScanState, kind: SpendKind) =>
	wanted.has(kind) ||
	Date.now() - state.checkedAt >=
		(state.cursor !== null || !state.complete ? RETRY_AFTER : CHECK_EVERY[kind])

const dueKinds = async (userId: number): Promise<SpendKind[]> => {
	const due: SpendKind[] = []

	for (const kind of SPEND_KINDS) {
		if (isDue(await getScanState(userId, kind), kind)) {
			due.push(kind)
		}
	}

	return due
}

const scanAll = async () => {
	// Who is signed in is only asked when there may be something to do for them,
	// and while signed out, only now and then.
	if (lastUserId !== null && !(await dueKinds(lastUserId)).length) {
		return
	}

	if (Date.now() - signedOutAt < SIGNED_OUT_WAIT) {
		return
	}

	const me = await getJson("https://users.roblox.com/v1/users/authenticated")
	const userId = Number.isSafeInteger(me?.id) ? (me.id as number) : null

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

			if (!isSpendingEnabled()) {
				break
			}

			await scanKind(userId, kind)
		}
	} finally {
		scanningUser = null
		await announce(userId)
	}
}

/** Starts a scan if one isn't running and something is due. */
const runScan = (): void => {
	if (!running && isSpendingEnabled()) {
		running = scanAll()
			.catch((err) => console.error(err))
			.finally(() => {
				running = null
			})
	}
}

/** Checks for new purchases now, unless that was done in the last minute. */
const refresh = async (userId: number) => {
	const state = await getScanState(userId, "Purchase")

	// A page signed in as someone else: the scan asks who it is again.
	if (userId !== lastUserId) {
		lastUserId = null
		signedOutAt = 0
	}

	if (Date.now() - state.checkedAt >= REFRESH_AFTER) {
		wanted.add("Purchase")
		runScan()
	}
}

// Answers for pages

export interface SpendingSummary {
	status: ScanStatus
	spent: { robux: number; count: number }
	trades: { robux: number; count: number }
	types: ReturnType<typeof byItemType>
	months: ReturnType<typeof byMonth>
	/** When the first purchase was, or null for none. */
	since: number | null
	/** Robux bought and Premium Robux, for working out the money spent. */
	robuxIn: SpendRecord[]
}

const purchasesOf = async (userId: number) =>
	(await getRecords(userId)).filter((record) => record.kind === "Purchase")

const summaryOf = async (userId: number): Promise<SpendingSummary> => {
	const records = await getRecords(userId)
	const purchases = records.filter((record) => record.kind === "Purchase")

	return {
		status: await statusOf(userId),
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

if (IS_BACKGROUND_PAGE) {
	SETTINGS.load(() => {
		everyMinute(runScan)
		runScan()

		// Turning a spending setting on starts the scan rather than waiting a minute.
		for (const path of [...SPENDING_SETTINGS, "gamedetails.totalSpent", "gamedetails.enabled"]) {
			SETTINGS.onChange(path, runScan)
		}
	})

	// A database that fails answers null, rather than leaving the page waiting.
	const answer = <T>(promise: Promise<T>, respond: Responder<T | null>) =>
		promise.then(
			(result) => respond(result),
			(err) => {
				console.error(err)
				respond(null)
			},
		)

	contentScript.listenAll({
		spendingRefresh(userId, respond) {
			answer(refresh(userId), respond)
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
		spendingGame({ userId, universeId }, respond) {
			answer(
				Promise.all([purchasesOf(userId), getScanState(userId, "Purchase")]).then(
					([purchases, state]) => {
						const inGame = purchases.filter((record) => record.universeId === universeId)
						return {
							...totalOf(inGame),
							last: inGame.at(-1)?.at ?? null,
							complete: state.complete,
						}
					},
				),
				respond,
			)
		},
	})
}
