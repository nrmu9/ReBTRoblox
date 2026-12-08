import { isApiError } from "@/api/request"
import { isRecord, str } from "@/api/check"
import { MINUTE, SECOND } from "@/util/time"
import { isRateLimited } from "@/api/http"
import { ThumbnailState } from "@/api/enums"

// Getting a layered clothing fit from Roblox's renderer: the render, its Pending polls, the obj file.

/** Tries of the whole fit, the first included. */
export const FIT_TRIES = 4
/** Ms the fit may take in all, waits and polls included. */
export const FIT_TIMEOUT = MINUTE
/** Ms for any one request. */
export const FIT_REQUEST_TIMEOUT = 15 * SECOND

const FIRST_RETRY_WAIT = 2 * SECOND
const LONGEST_RETRY_WAIT = 30 * SECOND
const FIRST_POLL_GAP = SECOND
const LONGEST_POLL_GAP = 4 * SECOND

export type FitFailure = "rateLimited" | "refused" | "badAnswer" | "timeout"

export type FitResult =
	| { kind: "done"; hash: string; obj: string }
	| { kind: "failed"; reason: FitFailure }
	/** Roblox named assets it won't render. A request without them may work. */
	| { kind: "invalidAssets" }
	/** The avatar moved on to another request. */
	| { kind: "stale" }

type TryResult =
	Exclude<FitResult, { kind: "failed" }> | { kind: "failed"; reason: FitFailure; retryAfter: number | null }

export interface FitDeps {
	/** The render POST, rejecting with an ApiError when refused. Each variant asks for a fresh render. */
	render: (variant: number) => Promise<unknown>
	fetchFile: (url: string) => Promise<Response>
	objUrl: (hash: string) => string
	wait: (ms: number) => Promise<void>
	now: () => number
	isCurrent: () => boolean
	/** A refused render's errors. True when they named an asset not known to be refused before. */
	noteErrors: (errors: unknown[]) => boolean
	/** The obj hash of an earlier fit of the same request. */
	cachedHash?: string | null
}

/** Ms to wait after try number `tried`: doubling from 2 s, and never less than Roblox asked. */
export const fitRetryDelay = (tried: number, retryAfter: number | null): number =>
	Math.max(Math.min(LONGEST_RETRY_WAIT, FIRST_RETRY_WAIT * 2 ** Math.max(0, tried - 1)), retryAfter ?? 0)

const STALE = { kind: "stale" } as const
const badAnswer = { kind: "failed", reason: "badAnswer", retryAfter: null } as const

const loadObj = async (deps: FitDeps, hash: string): Promise<string | null> => {
	const res = await deps.fetchFile(deps.objUrl(hash))
	return res.ok ? res.text() : null
}

const tryFit = async (
	deps: FitDeps,
	cachedHash: string | null,
	variant: number,
	deadline: number,
): Promise<TryResult> => {
	if (cachedHash) {
		const obj = await loadObj(deps, cachedHash).catch(() => null)

		if (!deps.isCurrent()) {
			return STALE
		}
		if (obj !== null) {
			return { kind: "done", hash: cachedHash, obj }
		}
	}

	let pollGap = FIRST_POLL_GAP
	let imageUrl: string | null

	while (true) {
		let json: unknown
		let refusal: unknown = null

		try {
			json = await deps.render(variant)
		} catch (err) {
			refusal = err
			// A refused render still names the assets it refused.
			json = isApiError(err) ? err.data : null
		}

		if (!deps.isCurrent()) {
			return STALE
		}

		const errors = isRecord(json) ? json["errors"] : null

		if (Array.isArray(errors) && deps.noteErrors(errors)) {
			return { kind: "invalidAssets" }
		}

		if (refusal) {
			const apiError = isApiError(refusal) ? refusal : null

			return {
				kind: "failed",
				reason: isRateLimited(apiError?.status)
					? "rateLimited"
					: apiError?.kind === "timeout"
						? "timeout"
						: "refused",
				retryAfter: apiError?.retryAfter ?? null,
			}
		}

		if (isRecord(json) && json["state"] === ThumbnailState.Pending) {
			if (deps.now() + pollGap > deadline) {
				return { kind: "failed", reason: "timeout", retryAfter: null }
			}

			await deps.wait(pollGap)
			if (!deps.isCurrent()) {
				return STALE
			}

			pollGap = Math.min(LONGEST_POLL_GAP, pollGap * 1.5)
			continue
		}

		imageUrl = isRecord(json) ? str(json["imageUrl"]) : null
		break
	}

	if (!imageUrl) {
		return badAnswer
	}

	// Its CDN answers an expired or missing render with an XML error, not JSON.
	const res = await deps.fetchFile(imageUrl)
	const render: unknown = res.ok ? await res.json().catch(() => null) : null

	if (!deps.isCurrent()) {
		return STALE
	}

	const hash = isRecord(render) ? str(render["obj"]) : null
	const obj = hash ? await loadObj(deps, hash) : null

	if (!deps.isCurrent()) {
		return STALE
	}

	return hash && obj !== null ? { kind: "done", hash, obj } : badAnswer
}

/** Asks for the fit until it comes, with waits that grow, for at most FIT_TRIES tries and FIT_TIMEOUT ms. */
export const fitLayered = async (deps: FitDeps): Promise<FitResult> => {
	const deadline = deps.now() + FIT_TIMEOUT
	let cachedHash = deps.cachedHash ?? null
	let variant = 0

	for (let tried = 1; ; tried++) {
		const result = await tryFit(deps, cachedHash, variant, deadline).catch((): TryResult => ({
			kind: "failed",
			reason: "refused",
			retryAfter: null,
		}))
		cachedHash = null

		if (result.kind !== "failed") {
			return result
		}

		// Roblox can keep answering the same request with the same broken file.
		if (result.reason === "badAnswer") {
			variant += 1
		}

		const wait = fitRetryDelay(tried, result.retryAfter)

		if (tried >= FIT_TRIES || deps.now() + wait > deadline) {
			return { kind: "failed", reason: result.reason }
		}

		await deps.wait(wait)
		if (!deps.isCurrent()) {
			return STALE
		}
	}
}
