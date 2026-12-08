import { storage, type StorageKey } from "@/platform/extensionStorage"
import {
	isOwn,
	isPaced,
	isReadMethod,
	isRobloxHost,
	loadWriteGuard,
	noteBlocked,
	writesBlocked,
} from "@/api/guard"
import { delay } from "@/util/delay"
import { MINUTE, SECOND } from "@/util/time"

// A 429 holds the extension's requests to that host in every world. The page's own are untouched.
// apis.roblox.com is many services with limits of their own, so there it holds only that service.

export const RATE_LIMITS_KEY = "rateLimits" satisfies StorageKey

/** Hold-until epoch ms, by bucketOf. */
export type RateLimits = Record<string, number>

// For a 429 with no wait given. Each one in a row waits longer.
const LONGEST_FALLBACK = 120 * SECOND
const FALLBACK = [10 * SECOND, 30 * SECOND, MINUTE, LONGEST_FALLBACK]
const LONGEST = 5 * MINUTE
// A GET turned away is retried once if the wait is this short.
const RETRY_WITHIN = 30 * SECOND
// Only until the answer begins, since some are large. A hang would stall the activity checks.
export const ANSWER_TIMEOUT = 30 * SECOND

export const retryDelay = (
	retryAfter: string | null,
	ratelimitReset: string | null,
	now: number,
	inARow: number,
): number => {
	const clamp = (ms: number) => Math.min(LONGEST, Math.max(1000, ms))

	if (retryAfter) {
		const seconds = Number(retryAfter)

		if (Number.isFinite(seconds)) {
			return clamp(seconds * SECOND)
		}

		const at = Date.parse(retryAfter)

		if (Number.isFinite(at)) {
			return clamp(at - now)
		}
	}

	const reset = Number(ratelimitReset)

	if (ratelimitReset && Number.isFinite(reset)) {
		return clamp(reset * SECOND)
	}

	return FALLBACK[Math.min(inARow, FALLBACK.length - 1)] ?? LONGEST_FALLBACK
}

let limits: RateLimits = {}
const listeners = new Set<(limits: RateLimits) => void>()
let turnedAway = 0

/** 429s handed back to callers in this world so a caller can tell if its requests met one. */
export const turnedAwayCount = () => turnedAway

/** When the last hold on Roblox ends, or 0. */
export const heldUntil = (now = Date.now()): number =>
	Math.max(0, ...Object.values(limits).filter((until) => until > now))

const setLimits = (next: RateLimits) => {
	limits = next

	for (const listener of listeners) {
		listener(limits)
	}
}

export const onRateLimits = (listener: (limits: RateLimits) => void): void => {
	listeners.add(listener)
	listener(limits)
}

/** Holds only extend, so each bucket keeps its later end. */
export const mergeLimits = (a: RateLimits, b: RateLimits, now: number): RateLimits => {
	const merged: RateLimits = {}

	for (const source of [a, b]) {
		for (const [bucket, until] of Object.entries(source)) {
			if (typeof until === "number" && until > now && until > (merged[bucket] ?? 0)) {
				merged[bucket] = until
			}
		}
	}

	return merged
}

export const hasLaterHold = (mine: RateLimits, other: RateLimits): boolean =>
	Object.entries(mine).some(([bucket, until]) => until > (other[bucket] ?? 0))

const hold = (bucket: string, until: number) => {
	const next = mergeLimits(limits, { [bucket]: until }, Date.now())

	setLimits(next)
	void storage.set(RATE_LIMITS_KEY, next)
}

// Another world's write replaces the whole object.
const onStoredLimits = (stored: RateLimits) => {
	const next = mergeLimits(limits, stored, Date.now())

	setLimits(next)

	if (hasLaterHold(next, stored)) {
		void storage.set(RATE_LIMITS_KEY, next)
	}
}

// Chrome stops an idle MV3 worker after 30 s. Extension calls reset that timer.
const AWAKE_EVERY = 20 * SECOND

const holdOff = async (ms: number, signal: AbortSignal | null) => {
	if (!(__BACKGROUND__ && __MV3__)) {
		return delay(ms, signal)
	}

	for (const end = Date.now() + ms; Date.now() < end;) {
		await delay(Math.min(end - Date.now(), AWAKE_EVERY), signal)
		await storage.get(RATE_LIMITS_KEY)
	}
}

/** Dev only. Holds a made-up host so the notice shows while no real request waits. */
export const devHold = (seconds: number): void => {
	if (__DEV__) {
		hold("dev-test.roblox.com", Date.now() + seconds * SECOND)
	}
}

const SERVICES_HOST = "apis.roblox.com"

/** What one of Roblox's limits is known to cover. That is a host, or one service on the shared host. */
export const bucketOf = (url: URL | null): string =>
	url?.hostname === SERVICES_HOST ? `${SERVICES_HOST}/${url.pathname.split("/")[1]}` : (url?.hostname ?? "")

const urlOf = (input: RequestInfo | URL): URL | null => {
	try {
		return new URL(input instanceof Request ? input.url : String(input), globalThis.location?.href)
	} catch {
		return null
	}
}

/** Once per world, before anything fetches. */
export const installRateLimit = (): void => {
	const fetchNow = globalThis.fetch.bind(globalThis)
	const inARow = new Map<string, number>()

	const fetchInTime = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
		const controller = new AbortController()
		const timer = setTimeout(
			() => controller.abort(new DOMException("Roblox didn't answer in time", "TimeoutError")),
			ANSWER_TIMEOUT,
		)
		const own = init?.signal ?? (input instanceof Request ? input.signal : null)

		try {
			return await fetchNow(input, {
				...init,
				signal: own ? AbortSignal.any([own, controller.signal]) : controller.signal,
			})
		} finally {
			clearTimeout(timer)
		}
	}

	void loadWriteGuard()
	void storage
		.get(RATE_LIMITS_KEY)
		.then((data) => setLimits(mergeLimits(data[RATE_LIMITS_KEY] ?? {}, limits, Date.now())))
	storage.onChanged(RATE_LIMITS_KEY, (changes) => onStoredLimits(changes[RATE_LIMITS_KEY]?.newValue ?? {}))

	globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
		const address = urlOf(input)

		if (!isRobloxHost(address?.hostname ?? "")) {
			return fetchNow(input, init)
		}

		const bucket = bucketOf(address)

		const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase()

		// Every write should go through a registered endpoint. This catches any that doesn't.
		if (!isReadMethod(method) && !isOwn(init)) {
			const url = urlOf(input)?.href ?? ""

			if (await writesBlocked()) {
				noteBlocked(null, `raw ${method}`, url)
				throw new DOMException(`Write blocked: ${method} ${url}`, "NotAllowedError")
			}

			if (__DEV__) {
				console.warn(`[btr] raw ${method} ${url} bypasses the api client`)
			}
		}

		const signal = init?.signal ?? (input instanceof Request ? input.signal : null)
		const wait = (limits[bucket] ?? 0) - Date.now()
		const paced = isPaced(init)

		// A held write is turned away, not sent minutes later after whoever asked has stopped.
		if (wait > 0 && (paced || !isReadMethod(method))) {
			turnedAway += paced ? 0 : 1
			return new Response(null, {
				status: 429,
				headers: { "retry-after": String(Math.ceil(wait / 1000)) },
			})
		}

		if (wait > 0) {
			await holdOff(Math.min(wait, LONGEST), signal)
		}

		const res = await fetchInTime(input, init)

		if (res.status !== 429) {
			inARow.delete(bucket)
			return res
		}

		if (paced) {
			return res
		}

		const turnAway = (answer: Response) => {
			const count = inARow.get(bucket) ?? 0
			inARow.set(bucket, count + 1)

			const ms = retryDelay(
				answer.headers.get("retry-after"),
				answer.headers.get("x-ratelimit-reset"),
				Date.now(),
				count,
			)
			hold(bucket, Date.now() + ms)
			return ms
		}

		const ms = turnAway(res)

		// Retrying a read changes nothing on Roblox's side.
		if (method === "GET" && ms <= RETRY_WITHIN && !(input instanceof Request)) {
			await holdOff(ms, signal)
			const again = await fetchInTime(input, init)

			if (again.status !== 429) {
				inARow.delete(bucket)
				return again
			}

			turnAway(again)
			turnedAway++
			return again
		}

		turnedAway++
		return res
	}
}
