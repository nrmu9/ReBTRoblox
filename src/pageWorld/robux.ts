import { noteBlocked, writesBlockedNow } from "@/api/guard"
import type { InjectedTable } from "@/pageWorld/functions"
import { contentScript } from "@/pageWorld/messaging"
import { PageStatus, transferStepOf } from "@/features/robux/transfer"
import { HttpStatus } from "@/api/http"
import { getUnknown, isFunction } from "@/util/unknown"
import { isObjectLike } from "@/pageWorld/hooks"
import { fields } from "@/pageWorld/types"

// Only Roblox's own HTTP client adds the CSRF and hardware-bound tokens and verification.

const answer = (requestId: string, status: number, data: unknown) => {
	let json = "null"

	try {
		json = JSON.stringify(data ?? null)
	} catch {}

	contentScript.send("robuxPostAnswer", requestId, status, json)
}

export const robuxFunctions = {
	robuxPost: (requestId: string, url: string, body: unknown) => {
		// Only the transfer endpoints, whatever asks.
		const step = typeof url === "string" ? transferStepOf(url) : null

		if (!step) {
			answer(requestId, PageStatus.NoAnswer, { errorMessage: "Not a transfer address" })
			return
		}

		// The content side asks the guard first. This covers a page-world switch too.
		if (writesBlockedNow()) {
			noteBlocked(`transfer.${step}`, "a Robux transfer step", url)
			answer(requestId, PageStatus.NoAnswer, { errorMessage: "Writes are blocked" })
			return
		}

		const http = window.CoreUtilities?.httpService
		const post = isObjectLike(http) ? getUnknown(http, "post") : undefined

		if (!isFunction(post)) {
			answer(requestId, PageStatus.NoClient, null)
			return
		}

		void Promise.resolve(post.call(http, { url, withCredentials: true }, body)).then(
			(res) =>
				answer(requestId, Number(fields(res)?.["status"]) || HttpStatus.Ok, fields(res)?.["data"]),
			// A closed or failed verification rejects with an error that has no status.
			(err: unknown) =>
				answer(
					requestId,
					Number(fields(err)?.["status"]) || PageStatus.NoAnswer,
					fields(err)?.["data"],
				),
		)
	},
} satisfies InjectedTable
