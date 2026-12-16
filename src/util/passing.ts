import { isApiError, type ApiError } from "@/api/request"
import { HttpStatus, isRateLimited, isServerError } from "@/api/http"
import { getUnknown } from "@/util/unknown"

// Failures that pass by themselves: a rate limit, a busy Roblox, no connection, a page left mid-request.

/** Thrown where a request got no usable answer this time. */
export class PassingError extends Error {}

const isPassingAnswer = ({ kind, status }: ApiError): boolean =>
	kind === "status"
		? status === HttpStatus.Unauthorized || isRateLimited(status) || isServerError(status)
		: kind !== "invalid"

const PASSING_NAMES: readonly unknown[] = ["AbortError", "TimeoutError"]

// What Chrome, Firefox and Safari say when fetch gets no answer, and Chrome once the extension has updated.
const PASSING_MESSAGES =
	/^(?:Failed to fetch|NetworkError when attempting to fetch resource\.?|Load failed|Extension context invalidated\.?)$/

export const isPassing = (error: unknown): boolean => {
	if (typeof error !== "object" || error === null) {
		return false
	}

	if (isApiError(error)) {
		return isPassingAnswer(error)
	}

	const message = getUnknown(error, "message")

	return (
		error instanceof PassingError ||
		PASSING_NAMES.includes(getUnknown(error, "name")) ||
		(typeof message === "string" && PASSING_MESSAGES.test(message))
	)
}
