import { SERIALIZE_SRC, serialize } from "@/dev/serialize"
import { SECOND } from "@/util/time"
import { isFunction } from "@/util/unknown"
import { isRecord } from "@/platform/pageInput"

const BRIDGE = "http://127.0.0.1:8787"
const TAB_MATCHES = ["*://www.roblox.com/*", "*://web.roblox.com/*", "*://create.roblox.com/*"]

type Result = {
	ok: boolean
	value?: unknown
	error?: string
	tab?: { id?: number | undefined; url?: string | undefined }
}
type Job = { id: number; target: string; code: string; idle?: boolean }

const post = (path: string, data: unknown) =>
	fetch(BRIDGE + path, {
		method: "POST",
		body: typeof data === "string" ? data : JSON.stringify(data),
	})

// Expression bodies get their value returned. Statement bodies must return their own value.
const bodyOf = (code: string): string => {
	try {
		Function(`return (${code})`)
		return `return (${code})`
	} catch (err) {
		return code
	}
}

// Firefox MV2's chrome.* is callback based and can't be awaited directly.
const call = <T>(run: (done: (result: T) => void) => void): Promise<T> => new Promise(run)

const findTab = async (): Promise<chrome.tabs.Tab | null> => {
	const query = (info: chrome.tabs.QueryInfo) =>
		call<chrome.tabs.Tab[]>((done) => chrome.tabs.query(info, done))

	const active = await query({ url: TAB_MATCHES, active: true })
	if (active?.length) {
		return active[0] ?? null
	}

	const any = await query({ url: TAB_MATCHES })
	return any?.[0] ?? null
}

const runInTab = async (code: string): Promise<Result> => {
	const tab = await findTab()
	const tabId = tab?.id

	if (!tabId) {
		return { ok: false, error: "no roblox tab open" }
	}

	const wrapped = `(async () => {
		const __ser = ${SERIALIZE_SRC}
		try {
			const value = await (async () => { ${bodyOf(code)} })()
			return JSON.stringify({ ok: true, value: __ser(value) })
		} catch(err) {
			return JSON.stringify({ ok: false, error: String(err && err.stack || err) })
		}
	})()`

	const executeScript = (
		chrome.tabs as typeof chrome.tabs & {
			executeScript?: (id: number, details: { code: string }, cb?: (results: unknown[]) => void) => void
		}
	).executeScript?.bind(chrome.tabs)

	if (!executeScript) {
		return { ok: false, error: "tabs.executeScript unavailable (mv3?)" }
	}

	try {
		const results = await call<unknown[]>((done) => executeScript(tabId, { code: wrapped }, done))
		const raw = results?.[0]

		if (typeof raw !== "string") {
			return { ok: false, error: "no result from tab" }
		}

		const result = JSON.parse(raw) as Result
		result.tab = { id: tab.id, url: tab.url }
		return result
	} catch (err) {
		return { ok: false, error: String(err) }
	}
}

const runInBackground = async (code: string): Promise<Result> => {
	try {
		const run = new Function(`return (async () => { ${bodyOf(code)} })()`)
		const value: unknown = isFunction(run) ? await run() : undefined
		return { ok: true, value: serialize(value) }
	} catch (err) {
		return { ok: false, error: String(err instanceof Error ? err.stack : err) }
	}
}

const poll = async (): Promise<void> => {
	for (;;) {
		try {
			const job = (await (await fetch(`${BRIDGE}/poll`)).json()) as Job
			if (job.idle) {
				continue
			}

			// A job whose tab navigated away never settles and would otherwise kill the bridge loop.
			const run = job.target === "bg" ? runInBackground(job.code) : runInTab(job.code)
			const result = await Promise.race([
				run,
				new Promise<Result>((resolve) =>
					setTimeout(() => resolve({ ok: false, error: "job did not settle" }), 28 * SECOND),
				),
			])

			await post("/result", { id: job.id, ...result })
		} catch (err) {
			await new Promise((resolve) => setTimeout(resolve, 1000))
		}
	}
}

export const startDevBridge = (): void => {
	chrome.runtime.onMessage.addListener((msg: unknown) => {
		const log = isRecord(msg) ? msg["btrDevLog"] : undefined

		if (log) {
			post("/log", log)
		}
	})

	void poll()
}
