import { SECOND } from "@/util/time"

// No other imports, so the page world can use these too.

export const HttpStatus = {
	Ok: 200,
	PartialContent: 206,
	BadRequest: 400,
	Unauthorized: 401,
	Forbidden: 403,
	NotFound: 404,
	TooManyRequests: 429,
	InternalServerError: 500,
	BadGateway: 502,
	ServiceUnavailable: 503,
	GatewayTimeout: 504,
} as const satisfies Record<string, number>

export type HttpStatus = (typeof HttpStatus)[keyof typeof HttpStatus]

export const isRateLimited = (status: number | null | undefined): boolean =>
	status === HttpStatus.TooManyRequests

export const isSuccess = (status: number): boolean => status >= 200 && status < 300

export const isClientError = (status: number): boolean =>
	status >= HttpStatus.BadRequest && status < HttpStatus.InternalServerError

export const isServerError = (status: number): boolean => status >= HttpStatus.InternalServerError

/** Ms to wait from a Retry-After value: seconds, or an HTTP date. Null when there is none. Callers cap it. */
export const parseRetryAfter = (value: unknown, now: number): number | null => {
	if (typeof value !== "string" && typeof value !== "number") {
		return null
	}

	const seconds = Number(value)

	if (Number.isFinite(seconds)) {
		return seconds * SECOND
	}

	const at = Date.parse(String(value))
	return Number.isFinite(at) ? at - now : null
}
