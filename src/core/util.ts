export function assert(value: unknown, ...args: unknown[]): asserts value {
	if (!value) {
		throw new Error(args.map(String).join(" "))
	}
}

export const assertWarn = <T>(value: T, ...args: unknown[]): T => {
	if (!value) {
		console.warn(...args)
	}
	return value
}

export const hashString = (str: string): string => {
	let hash = 0

	for (let index = 0, len = str.length; index < len; index++) {
		hash = ((hash << 5) - hash + str.charCodeAt(index)) | 0
	}

	return (hash >>> 0).toString(16).toUpperCase()
}

export const stringToBuffer = (str: string): ArrayBuffer => {
	const buffer = new ArrayBuffer(str.length)
	const view = new Uint8Array(buffer)

	for (let index = str.length; index--;) {
		view[index] = str.charCodeAt(index)
	}

	return buffer
}

export const bufferToString = (source: ArrayBuffer | Uint8Array): string => {
	const view = source instanceof ArrayBuffer ? new Uint8Array(source) : source
	const parts: string[] = []

	for (let index = 0; index < view.length; index += 0x8000) {
		parts.push(String.fromCharCode(...view.subarray(index, index + 0x8000)))
	}

	return parts.join("")
}

export const ready = (fn: () => void): void => {
	if (document.readyState !== "loading") {
		fn()
	} else {
		document.addEventListener("DOMContentLoaded", fn, { once: true })
	}
}

export const formatFileName = (name: string, fallback: string): string => {
	const cleaned = name
		.normalize("NFKD")
		// accents split off by NFKD, plus the variation and keycap marks that trail emoji
		.replace(/\p{M}/gu, "")
		.replace(/\p{Extended_Pictographic}/gu, "")
		// control and format codepoints
		.replace(/\p{C}/gu, "")
		// reserved in filenames on Windows
		.replace(/[<>:"/\\|?*]/g, "")
		// so the name survives a shell unquoted
		.replace(/\s+/g, "_")
		// a leading or trailing dot makes a hidden or malformed file
		.replace(/^[_.\s]+|[_.\s]+$/g, "")

	// Reserved device names still resolve even with an extension appended.
	if (!cleaned || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(cleaned)) {
		return fallback
	}

	return cleaned.slice(0, 100)
}

export const onceFn = <T extends (...args: any[]) => any>(fn: T): T => {
	let called = false
	let result: any

	return function (this: any, ...args: any[]) {
		if (!called) {
			called = true
			result = fn.apply(this, args)
		}

		return result
	} as T
}

/** Rejects with the signal's reason if it aborts first. */
export const delay = (ms: number, signal?: AbortSignal | null): Promise<void> =>
	new Promise((resolve, reject) => {
		if (signal?.aborted) {
			reject(signal.reason)
			return
		}

		const timer = setTimeout(() => {
			signal?.removeEventListener("abort", onAbort)
			resolve()
		}, ms)

		const onAbort = () => {
			clearTimeout(timer)
			reject(signal!.reason)
		}

		signal?.addEventListener("abort", onAbort, { once: true })
	})

export const getJson = <T = any>(url: string): Promise<T | null> =>
	fetch(url, { credentials: "include" })
		.then((res) => (res.ok ? res.json() : null))
		.catch(() => null)

/** 1234567.5 becomes 1,234,567.5. */
export const formatNumber = (num: number | string) =>
	String(num).replace(/(\d\d*?)(?=(?:\d{3})+(?:\.|$))/gy, "$1,")
