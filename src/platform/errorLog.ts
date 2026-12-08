import { storage } from "@/platform/extensionStorage"
import { backgroundScript, contentScript, injectScript } from "@/platform/messaging"
import { isKey, isText } from "@/platform/pageInput"
import { MINUTE } from "@/util/time"
import { getUnknown, readUnknown } from "@/util/unknown"

export interface ErrorEntry {
	at: number
	/** Which side of the extension: content, page or background. */
	where: string
	message: string
	stack?: string
	/** The page's path, without its query. */
	page?: string
	count: number
	first?: number
	version: string
}

export type ErrorReport = Omit<ErrorEntry, "count" | "version" | "first">

export interface ErrorGroup extends ErrorEntry {
	first: number
	versions: string[]
}

const LIMIT = 50

const load = async (): Promise<ErrorEntry[]> => {
	const { errorLog } = await storage.get("errorLog")
	return errorLog ?? []
}

const save = (log: ErrorEntry[] | null) => (log ? storage.set("errorLog", log) : storage.remove("errorLog"))

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text)

/** Strips the extension's address, which identifies the install. */
export const cleanStack = (stack: string) =>
	clip(stack.replace(/(?:moz|chrome)-extension:\/\/[^/\s)]+\//g, "ext/"), 1500)

const ours = (stack: unknown) => typeof stack === "string" && /(?:moz|chrome)-extension:\/\//.test(stack)

const stackOf = (error: unknown): unknown =>
	typeof error === "object" && error !== null ? getUnknown(error, "stack") : undefined

const describe = (value: unknown): { message: string; stack?: string } => {
	if (value instanceof Error) {
		return { message: `${value.name}: ${value.message}`, ...(value.stack ? { stack: value.stack } : {}) }
	}

	if (typeof value === "string") {
		return { message: value }
	}

	try {
		return { message: JSON.stringify(value) ?? String(value) }
	} catch {
		return { message: String(value) }
	}
}

/** Leaves out line numbers because every release moves them. Leaves out the page because one failure happens on many. */
export const errorKey = (entry: Pick<ErrorEntry, "where" | "message" | "stack">) =>
	[entry.where, entry.message, (entry.stack ?? "").replace(/:\d+:\d+/g, "").replace(/\s+/g, " ")].join("|")

/** Minified one and two letter names say nothing, so they are skipped. */
export const stackFunction = (stack: string | undefined): string | null => {
	for (const line of (stack ?? "").split("\n")) {
		// Firefox writes name@file, Chrome "at name (file)".
		const name = /^\s*at\s+([^\s(]+)\s+\(/.exec(line)?.[1] ?? /^([^@\s]+)@/.exec(line)?.[1]
		const clean = name?.replace(/[/<]+$/, "").replace(/^.*[./]/, "")

		if (clean && clean.length > 2 && clean !== "async" && clean !== "anonymous") {
			return clean
		}
	}

	return null
}

/** Newest first. */
export const groupErrors = (log: ErrorEntry[]): ErrorGroup[] => {
	const groups = new Map<string, ErrorGroup>()

	for (const entry of log.toSorted((a, b) => a.at - b.at)) {
		const key = errorKey(entry)
		const group = groups.get(key)

		if (!group) {
			groups.set(key, { ...entry, first: entry.first ?? entry.at, versions: [entry.version] })
			continue
		}

		// The newest occurrence says where and in which version it last happened.
		group.count += entry.count
		group.first = Math.min(group.first, entry.first ?? entry.at)
		group.at = entry.at
		group.version = entry.version
		if (entry.page) {
			group.page = entry.page
		}

		if (entry.stack) {
			group.stack = entry.stack
		}

		if (!group.versions.includes(entry.version)) {
			group.versions.push(entry.version)
		}
	}

	return [...groups.values()].toSorted((a, b) => b.at - a.at)
}

// The background keeps the log, one write at a time.
let writing: Promise<void> = Promise.resolve()

const record = (entry: ErrorReport) => {
	writing = writing
		.then(async () => {
			const log = await load()
			const version = chrome.runtime.getManifest().version
			const key = errorKey(entry)
			const index = log.findIndex((other) => errorKey(other) === key)

			// A repeat only adds to the count and moves to the end, however long after.
			const same = index === -1 ? undefined : log.splice(index, 1)[0]

			if (same) {
				log.push({ ...same, ...entry, count: same.count + 1, first: same.first ?? same.at, version })
			} else {
				log.push({ ...entry, count: 1, version })
			}

			await save(log.slice(-LIMIT))
		})
		// One failed write must not stop every later one.
		.catch(() => {})
}

// Set while an error is being sent so an error caused by sending isn't sent too.
let busy = false

export const logError = (where: string, value: unknown) => {
	if (busy) {
		return
	}

	busy = true

	try {
		send(where, value)
	} finally {
		busy = false
	}
}

// Each report is a storage read and write, so an error repeating on every change is sent once a minute.
const REPEAT_GAP = MINUTE
const lastSent = new Map<string, number>()

const send = (where: string, value: unknown) => {
	const { message, stack } = describe(value)

	const entry: ErrorReport = {
		at: Date.now(),
		where,
		message: clip(message, 500),
		...(stack ? { stack: cleanStack(stack) } : {}),
		...(typeof location === "object" && !__BACKGROUND__ ? { page: location.pathname } : {}),
	}

	const key = errorKey(entry)

	if (entry.at - (lastSent.get(key) ?? 0) < REPEAT_GAP) {
		return
	}

	lastSent.set(key, entry.at)

	if (__BACKGROUND__) {
		record(entry)
	} else {
		backgroundScript.send("errorLog", entry)
	}
}

export const startErrorLog = (where: "content" | "background") => {
	const original = console.error.bind(console)

	console.error = (...args: unknown[]) => {
		original(...args)

		try {
			const error = args.find((arg) => arg instanceof Error) ?? args.map(String).join(" ")
			logError(where, error)
		} catch {}
	}

	// Uncaught errors from the extension only. The page's own errors reach these too.
	addEventListener("error", (event) => {
		const error = readUnknown(event, "error")

		if (ours(stackOf(error)) || /(?:moz|chrome)-extension:\/\//.test(event.filename ?? "")) {
			logError(where, error ?? event.message)
		}
	})

	addEventListener("unhandledrejection", (event) => {
		const reason = readUnknown(event, "reason")

		if (ours(stackOf(reason))) {
			logError(where, reason)
		}
	})

	// Only the content script hears about page side hooks that fail.
	if (where === "content") {
		injectScript.listen("injectError", (name: unknown, stack: unknown) => {
			if (isKey(name) && isText(stack, 2000)) {
				const error = new Error(`${name} failed`)
				error.stack = stack
				logError("page", error)
			}
		})
	}

	if (__BACKGROUND__) {
		contentScript.listen("errorLog", (entry) => {
			if (entry && typeof entry.message === "string" && typeof entry.where === "string") {
				record({
					at: Date.now(),
					where: clip(entry.where, 20),
					message: clip(entry.message, 500),
					...(typeof entry.stack === "string" ? { stack: clip(entry.stack, 1500) } : {}),
					...(typeof entry.page === "string" ? { page: clip(entry.page, 200) } : {}),
				})
			}
		})

		contentScript.listen("errorLogClear", () => {
			writing = writing.then(() => save(null))
		})
	}
}

export const readErrorLog = (): Promise<ErrorEntry[]> => load()

export const clearErrorLog = () => backgroundScript.send("errorLogClear")

const minute = (at: number) => new Date(at).toISOString().slice(0, 16).replace("T", " ")

export const errorReport = (log: ErrorEntry[]) =>
	[
		`ReBTRoblox ${chrome.runtime.getManifest().version} · ${navigator.userAgent}`,
		"",
		...groupErrors(log).map((group) =>
			[
				[
					`[${group.where}]${group.page ? ` ${group.page}` : ""}`,
					group.count === 1
						? minute(group.at)
						: group.first === group.at
							? `×${group.count}, ${minute(group.at)}`
							: `×${group.count}, ${minute(group.first)} to ${minute(group.at)}`,
					group.versions.join(", "),
				].join(" · "),
				group.message,
				group.stack ?? "",
			]
				.filter(Boolean)
				.join("\n"),
		),
	].join("\n\n")

export const browserName = (userAgent: string) => {
	for (const [name, pattern] of [
		["Firefox", /Firefox\/(\d+)/],
		["Edge", /Edg\/(\d+)/],
		["Opera", /OPR\/(\d+)/],
		["Chrome", /Chrome\/(\d+)/],
	] as const) {
		const match = userAgent.match(pattern)

		if (match) {
			return `${name} ${match[1]}`
		}
	}

	return ""
}

// Only the version and browser go in the address. The report itself is pasted.
export const bugReportUrl = (version: string, userAgent: string) =>
	`https://github.com/nrmu9/ReBTRoblox/issues/new?${new URLSearchParams({
		template: "bug_report.yml",
		version,
		browser: browserName(userAgent),
	})}`
