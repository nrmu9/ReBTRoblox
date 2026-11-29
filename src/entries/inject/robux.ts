import { noteBlocked, writesBlockedNow } from "@/api/guard"
import type { InjectedTable } from "@/entries/inject/functions"
import { contentScript } from "@/entries/inject/messaging"
import { isTransferPostUrl } from "@/feat/robux/transfer"

// Only Roblox's own HTTP client adds the CSRF and hardware-bound tokens and verification.

interface HttpAnswer {
	status?: unknown
	data?: unknown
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
		if (typeof url !== "string" || !isTransferPostUrl(url)) {
			answer(requestId, 0, { errorMessage: "Not a transfer address" })
			return
		}

		// The content side asks the guard first; this covers a page-world switch too.
		if (writesBlockedNow()) {
			noteBlocked("transfer", "a Robux transfer step", url)
			answer(requestId, 0, { errorMessage: "Writes are blocked" })
			return
		}

		const http = (window as any).CoreUtilities?.httpService

		if (typeof http?.post !== "function") {
			answer(requestId, -1, null)
			return
		}

		http.post({ url, withCredentials: true }, body).then(
			(res: HttpAnswer) => answer(requestId, Number(res?.status) || 200, res?.data),
			// A closed or failed verification rejects with an error that has no status.
			(err: HttpAnswer) => answer(requestId, Number(err?.status) || 0, err?.data),
		)
	},
} satisfies InjectedTable
