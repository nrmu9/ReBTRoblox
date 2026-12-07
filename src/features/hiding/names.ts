import { api, orNull } from "@/api"
import { games as gameCache, groups as groupCache, users as userCache } from "@/api/cache"
import { BATCH, chunks } from "@/api/helpers"
import { btrLocalStorage } from "@/platform/localStorage"
import { entryKey, type HideEntry, type HideKind } from "@/features/hiding/rules"

// Names are kept across pages, so the settings panel names most entries without asking Roblox.

const STORE_KEY = "hiddenNames"
const KEEP_MAX = 2500
const NAME_LENGTH = 100

/** The name, and for a game its root place, which its link needs. */
export type KnownName = [name: string, placeId?: number]

const read = (): Record<string, KnownName> => {
	const raw = btrLocalStorage.getItem<unknown>(STORE_KEY)
	return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, KnownName>) : {}
}

const save = (names: Record<string, KnownName>) => {
	const entries = Object.entries(names)
	btrLocalStorage.setItem(
		STORE_KEY,
		Object.fromEntries(entries.slice(Math.max(0, entries.length - KEEP_MAX))),
	)
}

export const rememberName = (entry: HideEntry, name: string, placeId?: number): void => {
	if (!name) {
		return
	}

	const names = read()
	const key = entryKey(entry)
	// Moved to the end, which is the newest.
	delete names[key]
	names[key] = placeId ? [name.slice(0, NAME_LENGTH), placeId] : [name.slice(0, NAME_LENGTH)]
	save(names)
}

const ask = async (kind: HideKind, ids: number[]): Promise<Map<number, KnownName>> => {
	const found = new Map<number, KnownName>()

	if (kind === "game") {
		for (const game of await gameCache.list(ids)) {
			found.set(game.id, [game.name, game.rootPlaceId])
		}
	} else if (kind === "user") {
		for (const user of await userCache.list(ids)) {
			found.set(user.id, [user.displayName || user.name])
		}
	} else if (kind === "group") {
		for (const group of await groupCache.list(ids)) {
			found.set(group.id, [group.name])
		}
	} else {
		const itemType = kind === "bundle" ? "Bundle" : "Asset"

		for (const batch of chunks(ids, BATCH.catalogItems)) {
			const items = await orNull(
				api.catalog.itemDetails({ items: batch.map((id) => ({ itemType, id })) }),
			)

			for (const item of items ?? []) {
				if (typeof item["name"] === "string") {
					found.set(item.id, [item["name"]])
				}
			}
		}
	}

	return found
}

/** Names by entry key; ones not known yet are asked for, and kept. */
export const namesFor = async (entries: readonly HideEntry[]): Promise<Map<string, KnownName>> => {
	const names = read()
	const result = new Map<string, KnownName>()
	const missing = new Map<HideKind, number[]>()

	for (const entry of entries) {
		const known = names[entryKey(entry)]

		if (Array.isArray(known) && typeof known[0] === "string") {
			result.set(entryKey(entry), known)
		} else {
			missing.set(entry.kind, [...(missing.get(entry.kind) ?? []), entry.id])
		}
	}

	if (!missing.size) {
		return result
	}

	const answers = await Promise.all(
		[...missing].map(async ([kind, ids]) => [kind, await ask(kind, ids).catch(() => null)] as const),
	)
	const latest = read()

	for (const [kind, found] of answers) {
		for (const [id, known] of found ?? []) {
			const key = entryKey({ kind, id })
			result.set(key, known)
			latest[key] = known
		}
	}

	save(latest)
	return result
}

/** Where an entry's page is, if it has one. */
export const hrefFor = (entry: HideEntry, known?: KnownName): string | null => {
	switch (entry.kind) {
		case "game":
			return known?.[1] ? `/games/${known[1]}/` : null
		case "asset":
			return `/catalog/${entry.id}/`
		case "bundle":
			return `/bundles/${entry.id}/`
		case "user":
			return `/users/${entry.id}/profile`
		case "group":
			return `/communities/${entry.id}/`
	}
}
