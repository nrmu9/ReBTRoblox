// Shared by the page world, which drops hidden games and items from Roblox's answers, and the content script.

import { isId, isRecord } from "@/api/check"
import { must } from "@/util"

export type HideKind = "game" | "asset" | "bundle" | "user" | "group"

export type CreatorKind = Extract<HideKind, "user" | "group">

export interface HideEntry {
	kind: HideKind
	id: number
}

// Stored as a letter and id, comma separated and newest first. Games use "e" for experience and communities "c".
const PREFIXES = { game: "e", asset: "a", bundle: "b", user: "u", group: "c" } as const satisfies Record<
	HideKind,
	string
>

const KINDS: Readonly<Record<string, HideKind>> = {
	e: "game",
	a: "asset",
	b: "bundle",
	u: "user",
	c: "group",
}

/** Settings sync holds about 90 KB in all. At about 12 characters each, these stay well under it. */
export const MOST_HIDDEN = 1500
export const MOST_SHOWN = 300
export const MOST_KEYWORDS = 100
export const KEYWORD_LENGTH = 100

/** Longer names are cut, which also bounds how long a pattern can run. */
const NAME_LENGTH = 200
/** A pattern slower than this on one name is set aside for the rest of the page. */
const SLOW_MS = 20

export const entryKey = (entry: HideEntry): string => `${PREFIXES[entry.kind]}${entry.id}`

export const parseEntry = (token: string): HideEntry | null => {
	const kind = KINDS[token.charAt(0)]
	const digits = token.slice(1)
	const id = Number(digits)

	return kind && /^\d{1,16}$/.test(digits) && isId(id) ? { kind, id } : null
}

export const isCreator = (entry: HideEntry): entry is HideEntry & { kind: CreatorKind } =>
	entry.kind === "user" || entry.kind === "group"

export const parseEntries = (value: unknown, most = MOST_HIDDEN): HideEntry[] => {
	const seen = new Set<string>()
	const entries: HideEntry[] = []

	for (const token of typeof value === "string" ? value.split(",") : []) {
		const entry = parseEntry(token.trim())

		if (entry && !seen.has(entryKey(entry)) && entries.length < most) {
			seen.add(entryKey(entry))
			entries.push(entry)
		}
	}

	return entries
}

export const serializeEntries = (list: readonly HideEntry[]): string => list.map(entryKey).join(",")

export const hasEntry = (list: readonly HideEntry[], entry: HideEntry): boolean =>
	list.some((item) => item.kind === entry.kind && item.id === entry.id)

export const withoutEntry = (list: readonly HideEntry[], entry: HideEntry): HideEntry[] =>
	list.filter((item) => item.kind !== entry.kind || item.id !== entry.id)

/** Adds it at the front. Null when the list is full. */
export const withEntry = (list: readonly HideEntry[], entry: HideEntry, most: number): HideEntry[] | null => {
	const rest = withoutEntry(list, entry)
	return rest.length < most ? [entry, ...rest] : null
}

export const parseKeywords = (value: unknown): string[] => {
	const seen = new Set<string>()
	const keywords: string[] = []

	for (const line of typeof value === "string" ? value.split("\n") : []) {
		const text = line.trim().slice(0, KEYWORD_LENGTH)

		if (text && !seen.has(text) && keywords.length < MOST_KEYWORDS) {
			seen.add(text)
			keywords.push(text)
		}
	}

	return keywords
}

export const serializeKeywords = (list: readonly string[]): string => list.join("\n")

export interface Keyword {
	text: string
	/** Why it can't be used, shown in the settings panel. A keyword with a problem matches nothing. */
	problem: string | null
	matches(name: string): boolean
}

const REPEATS = /^(?:[*+]|\{\d+(?:,\d*)?\})/

/**
 * True for a pattern that could take very long on some names. That is a backreference, or a repeated
 * group that itself repeats or has alternatives, like (a+)+ or (a|ab)*.
 */
export const isRiskyPattern = (source: string): boolean => {
	if (/\\[1-9]|\\k</.test(source)) {
		return true
	}

	const groups: { repeats: boolean; alternates: boolean }[] = [{ repeats: false, alternates: false }]
	let inClass = false

	for (let i = 0; i < source.length; i++) {
		const char = source[i]
		const top = must(groups.at(-1), "group")

		if (char === "\\") {
			i++
			continue
		}

		if (inClass) {
			inClass = char !== "]"
			continue
		}

		if (char === "[") {
			inClass = true
		} else if (char === "(") {
			groups.push({ repeats: false, alternates: false })
		} else if (char === ")" && groups.length > 1) {
			const group = must(groups.pop(), "group")
			const parent = must(groups.at(-1), "group")
			const repeated = REPEATS.test(source.slice(i + 1))

			if (repeated && (group.repeats || group.alternates)) {
				return true
			}

			parent.repeats ||= group.repeats || repeated
		} else if (char === "|") {
			top.alternates = true
		} else if (REPEATS.test(source.slice(i))) {
			top.repeats = true
		}
	}

	return false
}

const NEVER = () => false

const problem = (text: string, why: string): Keyword => ({ text, problem: why, matches: NEVER })

/** Plain text matches anywhere in a name, ignoring case. /pattern/flags is a regular expression. */
export const compileKeyword = (text: string): Keyword => {
	const pattern = /^\/(.+)\/([a-z]*)$/s.exec(text)

	if (!pattern) {
		const needle = text.toLowerCase()
		return { text, problem: null, matches: (name) => name.toLowerCase().includes(needle) }
	}

	const [, source = "", written = ""] = pattern
	// g and y would make each test start where the last one stopped.
	const flags = [...new Set(written.replace(/[gy]/g, ""))].join("")

	if (/[^imsuv]/.test(flags)) {
		return problem(text, `Unknown flag in ${written}`)
	}

	let regex: RegExp

	try {
		regex = new RegExp(source, flags)
	} catch {
		return problem(text, "Not a valid pattern")
	}

	if (isRiskyPattern(source)) {
		return problem(text, "Could be too slow, so it's left out")
	}

	let slow = false

	return {
		text,
		problem: null,
		matches: (name) => {
			if (slow) {
				return false
			}

			const start = performance.now()
			const found = regex.test(name.slice(0, NAME_LENGTH))
			slow = performance.now() - start > SLOW_MS
			return found
		},
	}
}

export interface HideRules {
	/** Entry keys. */
	hidden: ReadonlySet<string>
	shown: ReadonlySet<string>
	keywords: readonly Keyword[]
	/** A game's creator, as the key of the hidden or shown creator whose games list has it. */
	creatorOf: ReadonlyMap<number, string>
}

/** Each listed creator's public games by entry key, kept in the page's storage. */
export type CreatorGames = Record<string, [at: number, universeIds: number[]]>

export const parseCreatorGames = (value: unknown): CreatorGames => {
	let json: unknown = value

	if (typeof value === "string") {
		try {
			json = JSON.parse(value || "{}")
		} catch {
			return {}
		}
	}

	const games: CreatorGames = {}

	if (!isRecord(json)) {
		return games
	}

	for (const [key, entry] of Object.entries(json)) {
		if (
			parseEntry(key) &&
			Array.isArray(entry) &&
			typeof entry[0] === "number" &&
			Array.isArray(entry[1])
		) {
			games[key] = [entry[0], (entry[1] as unknown[]).filter(isId)]
		}
	}

	return games
}

export interface HideLists {
	hidden: unknown
	keywords: unknown
	shown: unknown
	creatorGames: unknown
}

/** Null when there is nothing to hide. */
export const buildRules = (lists: HideLists): HideRules | null => {
	const hidden = new Set(parseEntries(lists.hidden).map(entryKey))
	const shown = new Set(parseEntries(lists.shown, MOST_SHOWN).map(entryKey))
	const keywords = parseKeywords(lists.keywords).map(compileKeyword)

	if (!hidden.size && !keywords.some((keyword) => !keyword.problem)) {
		return null
	}

	const creatorOf = new Map<number, string>()

	for (const [key, [, universeIds]] of Object.entries(parseCreatorGames(lists.creatorGames))) {
		if (hidden.has(key) || shown.has(key)) {
			for (const universeId of universeIds) {
				creatorOf.set(universeId, key)
			}
		}
	}

	return { hidden, shown, keywords, creatorOf }
}

export interface HideSubject {
	kind: "game" | "asset" | "bundle"
	id: number
	name?: string | null
	creator?: HideEntry | null
}

/** Hidden by id first, then kept by the always-shown list, then hidden by creator or keyword. */
export const isHidden = (rules: HideRules, subject: HideSubject): boolean => {
	const own = entryKey(subject)

	if (rules.hidden.has(own)) {
		return true
	}

	if (rules.shown.has(own)) {
		return false
	}

	const creators: string[] = []

	if (subject.creator) {
		creators.push(entryKey(subject.creator))
	}

	const listed = subject.kind === "game" ? rules.creatorOf.get(subject.id) : undefined

	if (listed) {
		creators.push(listed)
	}

	if (creators.some((key) => rules.shown.has(key))) {
		return false
	}

	if (creators.some((key) => rules.hidden.has(key))) {
		return true
	}

	const name = subject.name

	return !!name && rules.keywords.some((keyword) => keyword.matches(name))
}

const creatorFrom = (id: unknown, type: unknown): HideEntry | null => {
	const kind = typeof type === "string" ? type.toLowerCase() : ""

	return isId(id) && (kind === "user" || kind === "group") ? { kind, id } : null
}

const nameFrom = (value: unknown): string | null => (typeof value === "string" ? value : null)

/** A game as Roblox's lists describe one: Home, Charts, search and a game page's recommendations. */
export const gameSubject = (game: unknown): HideSubject | null => {
	if (!isRecord(game)) {
		return null
	}

	const id = game["universeId"] ?? (game["contentType"] === "Game" ? game["contentId"] : null)

	return isId(id)
		? {
				kind: "game",
				id,
				name: nameFrom(game["name"]),
				creator: creatorFrom(game["creatorId"], game["creatorType"]),
			}
		: null
}

/** A Marketplace item as the catalog describes one. */
export const itemSubject = (item: unknown): HideSubject | null => {
	if (!isRecord(item) || !isId(item["id"])) {
		return null
	}

	const type = String(item["itemType"] ?? "").toLowerCase()

	return type === "asset" || type === "bundle"
		? {
				kind: type,
				id: item["id"],
				name: nameFrom(item["name"]),
				creator: creatorFrom(item["creatorTargetId"], item["creatorType"]),
			}
		: null
}
