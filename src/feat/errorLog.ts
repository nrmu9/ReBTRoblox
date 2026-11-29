import { IS_BACKGROUND_PAGE } from "@/core/env"
import { backgroundScript, contentScript, injectScript } from "@/core/messaging"
import { isKey, isText } from "@/core/pageInput"

// The last few things that went wrong in the extension, kept on this device
// for a bug report. Only our own failures count: errors whose stack is in our
// files, and what our code logs as an error. Pages are kept without their
// query, stacks without the extension's id, which is unique to each install,
// and nothing leaves the browser unless it is copied.

export interface ErrorEntry {
	at: number
	/** Which side of the extension: content, page or background. */
	where: string
	message: string
	stack?: string
	/** The page's path, without its query. */
	page?: string
	/** How many times it happened, as repeats are kept as one. */
	count: number
	/** When it first happened, for one that happened more than once. */
	first?: number
	version: string
}

/** One error as a world reports it, before the log counts it and adds the version. */
export type ErrorReport = Omit<ErrorEntry, "count" | "version" | "first">

/** One error with every time it happened, and the versions it happened in, oldest first. */
export interface ErrorGroup extends ErrorEntry {
	first: number
	versions: string[]
}

const KEY = "errorLog"
const LIMIT = 50

// Through callbacks: Firefox's chrome namespace under MV2 returns no promises.
const load = () =>
	new Promise<ErrorEntry[]>((resolve) =>
		chrome.storage.local.get(KEY, (data) => resolve(Array.isArray(data?.[KEY]) ? data[KEY] : [])),
	)

const save = (log: ErrorEntry[] | null) =>
	new Promise<void>((resolve) =>
		log
			? chrome.storage.local.set({ [KEY]: log }, () => resolve())
			: chrome.storage.local.remove(KEY, () => resolve()),
	)

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text)

/** A stack without the extension's address, which says which install it came from. */
export const cleanStack = (stack: string) =>
	clip(stack.replace(/(?:moz|chrome)-extension:\/\/[^/\s)]+\//g, "ext/"), 1500)

/** Whether a stack runs through our own files. */
const ours = (stack: string | undefined) => !!stack && /(?:moz|chrome)-extension:\/\//.test(stack)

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

/**
 * What makes two errors the same one: where it happened, its message, and the
 * functions it went through. Line numbers are left out, as every release moves
 * them, and so is the page, as the same failure happens on many.
 */
export const errorKey = (entry: Pick<ErrorEntry, "where" | "message" | "stack">) =>
	[entry.where, entry.message, (entry.stack ?? "").replace(/:\d+:\d+/g, "").replace(/\s+/g, " ")].join("|")

/**
 * The first function in a stack with a real name, which tells apart the same
 * message from different places. Minified one and two letter names say
 * nothing, so they are skipped.
 */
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

/** Each error once, with how often, the first and last time, and its versions. Newest first. */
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

			// A repeat, however long after the last one, only adds to the count and
			// moves to the end, so the log keeps one entry per error.
			if (index !== -1) {
				const [same] = log.splice(index, 1)
				log.push({ ...same, ...entry, count: same.count + 1, first: same.first ?? same.at, version })
			} else {
				log.push({ ...entry, count: 1, version })
			}

			await save(log.slice(-LIMIT))
		})
		// One failed write must not stop every later one.
		.catch(() => {})
}

// Set while an error is being sent, so one that sending causes is not sent too.
let busy = false

/** Sends an error to the log, from whichever side this is. */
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

const send = (where: string, value: unknown) => {
	const { message, stack } = describe(value)

	const entry: ErrorReport = {
		at: Date.now(),
		where,
		message: clip(message, 500),
		...(stack ? { stack: cleanStack(stack) } : {}),
		...(typeof location === "object" && !IS_BACKGROUND_PAGE ? { page: location.pathname } : {}),
	}

	if (IS_BACKGROUND_PAGE) {
		record(entry)
	} else {
		backgroundScript.send("errorLog", entry)
	}
}

/** Starts catching errors on this side of the extension. */
export const startErrorLog = (where: "content" | "background") => {
	// What our code logs as an error, passed on as before.
	const original = console.error.bind(console)

	console.error = (...args: unknown[]) => {
		original(...args)

		try {
			const error = args.find((arg) => arg instanceof Error) ?? args.map(String).join(" ")
			logError(where, error)
		} catch {}
	}

	// Uncaught ones, but only ours: the page's own errors reach these too.
	addEventListener("error", (event) => {
		if (ours(event.error?.stack) || /(?:moz|chrome)-extension:\/\//.test(event.filename ?? "")) {
			logError(where, event.error ?? event.message)
		}
	})

	addEventListener("unhandledrejection", (event) => {
		if (ours((event.reason as Error | undefined)?.stack)) {
			logError(where, event.reason)
		}
	})

	// Page side hooks that fail, which only the content script hears about.
	if (where === "content") {
		injectScript.listen("injectError", (name: unknown, stack: unknown) => {
			if (isKey(name) && isText(stack, 2000)) {
				const error = new Error(`${name} failed`)
				error.stack = stack
				logError("page", error)
			}
		})
	}

	if (IS_BACKGROUND_PAGE) {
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

/**
 * The log as text for a bug report: version and browser, then each error once,
 * newest first, with how often and when it happened, and in which versions.
 */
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

/** The browser and its major version, as a bug report asks for it. */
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

// Only the version and browser go in the address. The report itself is
// pasted, so nothing about the pages visited ends up in a link.
export const bugReportUrl = (version: string, userAgent: string) =>
	`https://github.com/nrmu9/ReBTRoblox/issues/new?${new URLSearchParams({
		template: "bug_report.yml",
		version,
		browser: browserName(userAgent),
	})}`
