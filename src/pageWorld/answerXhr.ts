import { readUnknown } from "@/util/unknown"

export interface Answer {
	status: number
	statusText: string
	headers: string
	body: string
}

/** What a finished XHR answered. Null if it failed or its body isn't text or JSON. */
export const answerOf = (xhr: XMLHttpRequest): Answer | null => {
	const { status, statusText, responseType } = xhr

	const body =
		status <= 0
			? null
			: responseType === "json"
				? JSON.stringify(readUnknown(xhr, "response"))
				: responseType === "" || responseType === "text"
					? xhr.responseText
					: null

	return body === null ? null : { status, statusText, headers: xhr.getAllResponseHeaders(), body }
}

/** Fakes the XHR completing with this answer, without sending it. */
export const answerWith = (xhr: XMLHttpRequest, url: string, answer: Answer) => {
	let response: unknown = answer.body

	if (xhr.responseType === "json") {
		try {
			response = JSON.parse(answer.body)
		} catch {
			response = null
		}
	}

	const values: Record<string, unknown> = {
		readyState: 4,
		status: answer.status,
		statusText: answer.statusText,
		responseURL: url,
		responseText: answer.body,
		response,
	}

	for (const [name, value] of Object.entries(values)) {
		Object.defineProperty(xhr, name, { configurable: true, get: () => value })
	}

	const headers = new Map<string, string>()

	for (const line of answer.headers.split(/\r?\n/)) {
		const colon = line.indexOf(":")
		if (colon > 0) {
			headers.set(line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim())
		}
	}

	xhr.getAllResponseHeaders = () => answer.headers
	xhr.getResponseHeader = (name: string) => headers.get(String(name).toLowerCase()) ?? null

	// Async, as a real answer would be, once the page is done sending. Hidden tabs slow timers to a second.
	queueMicrotask(() => {
		xhr.dispatchEvent(new Event("readystatechange"))
		xhr.dispatchEvent(new ProgressEvent("load"))
		xhr.dispatchEvent(new ProgressEvent("loadend"))
	})
}
