import type { InjectedTable } from "@/entries/inject/functions"
import { contentScript } from "@/entries/inject/messaging"
import { isTransferPostUrl } from "@/feat/robux/transfer"

// Robux transfers post through Roblox's own HTTP client, as only it adds what
// Roblox's security asks of such a request: the CSRF token, the signed
// hardware-bound token, and, when Roblox wants you to verify yourself, its own
// verification dialog, after which it sends the request again.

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

		const http = (window as any).CoreUtilities?.httpService

		if (typeof http?.post !== "function") {
			answer(requestId, -1, null)
			return
		}

		http.post({ url, withCredentials: true }, body).then(
			(res: HttpAnswer) => answer(requestId, Number(res?.status) || 200, res?.data),
			// Roblox's client rejects with the response, or with an error of its
			// own when its verification was closed or failed, which has no status.
			(err: HttpAnswer) => answer(requestId, Number(err?.status) || 0, err?.data),
		)
	},
} satisfies InjectedTable
