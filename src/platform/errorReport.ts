import { errorKey, type ErrorEntry } from "@/platform/errorLog"

export interface ErrorGroup extends ErrorEntry {
	first: number
	versions: string[]
}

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
