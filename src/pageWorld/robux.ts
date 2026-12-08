import { noteBlocked, writesBlockedNow } from "@/api/guard"
import type { InjectedTable } from "@/pageWorld/functions"
import { contentScript } from "@/pageWorld/messaging"
import { transferStepOf } from "@/features/robux/transfer"
import { isFunction } from "@/util/unknown"

// Only Roblox's own HTTP client adds the CSRF and hardware-bound tokens and verification.

interface HttpAnswer {
	status?: unknown
	data?: unknown
}

/** Roblox's CoreUtilities.httpService, unchecked. */
interface HttpService {
	post?: unknown
}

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
			answer(requestId, 0, { errorMessage: "Not a transfer address" })
			return
		}

		// The content side asks the guard first. This covers a page-world switch too.
		if (writesBlockedNow()) {
			noteBlocked(`transfer.${step}`, "a Robux transfer step", url)
			answer(requestId, 0, { errorMessage: "Writes are blocked" })
			return
		}

		const http = window.CoreUtilities?.httpService as HttpService | undefined
		const post = http?.post

		if (!isFunction(post)) {
			answer(requestId, -1, null)
			return
		}

		void (post.call(http, { url, withCredentials: true }, body) as Promise<HttpAnswer | undefined>).then(
			(res) => answer(requestId, Number(res?.status) || 200, res?.data),
			// A closed or failed verification rejects with an error that has no status.
			(err: HttpAnswer | undefined) => answer(requestId, Number(err?.status) || 0, err?.data),
		)
	},
} satisfies InjectedTable
