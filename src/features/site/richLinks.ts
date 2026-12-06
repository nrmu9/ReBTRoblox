import { defineFeature } from "@/runtime/define"
import { html } from "@/dom/html"
import { api, orNull } from "@/api"
import type { CatalogItemType } from "@/api/endpoints/catalog"
import { groups as groupCache, thumbnails, users as userCache, type ThumbType } from "@/api/cache"
import type { ThumbnailSize } from "@/api/endpoints/thumbnails"
import { getPlaceInfo } from "@/features/quickPlay/details"
import { BATCH, chunks } from "@/api/helpers"
import { parseRobloxLink, type LinkKind, type RobloxLink } from "@/features/social/parse"
import { req } from "@/dom/query"
import { btrLocalStorage } from "@/platform/localStorage"

interface Found {
	name: string
	icon: string
}

interface Lookup {
	names: (ids: number[]) => Promise<Map<number, string>>
	icons: (ids: number[]) => Promise<Map<number, string>>
}

const iconsFrom = (type: ThumbType, ids: number[], size: ThumbnailSize = "150x150") =>
	thumbnails.getMany(type, ids, size, { format: "Webp", placeholders: true })

const itemNames = async (itemType: CatalogItemType, ids: number[]) =>
	new Map(
		((await orNull(api.catalog.itemDetails({ items: ids.map((id) => ({ itemType, id })) }))) ?? []).map(
			(item) => [item.id, String(item["name"] ?? "")],
		),
	)

const LOOKUPS: Record<LinkKind, Lookup> = {
	user: {
		names: async (ids) =>
			new Map((await userCache.list(ids)).map((user) => [user.id, user.displayName || user.name])),
		icons: (ids) => iconsFrom("AvatarHeadShot", ids, "48x48"),
	},
	group: {
		names: async (ids) => new Map((await groupCache.list(ids)).map((group) => [group.id, group.name])),
		icons: (ids) => iconsFrom("GroupIcon", ids),
	},
	place: {
		names: async (ids) =>
			new Map(
				(await Promise.all(ids.map((id) => getPlaceInfo(id)))).flatMap((place) =>
					place ? [[place.placeId, place.name] as const] : [],
				),
			),
		icons: (ids) => iconsFrom("PlaceIcon", ids),
	},
	asset: { names: (ids) => itemNames("Asset", ids), icons: (ids) => iconsFrom("Asset", ids) },
	bundle: { names: (ids) => itemNames("Bundle", ids), icons: (ids) => iconsFrom("BundleThumbnail", ids) },
}

// Links that show up together, as in one description, go in one request per kind.
const BATCH_SIZE: Record<LinkKind, number> = {
	user: BATCH.users,
	group: BATCH.groups,
	place: BATCH.games,
	asset: BATCH.catalogItems,
	bundle: BATCH.catalogItems,
}

// Kept across pages, so a link seen before shows at once, and checked again in the background once a while old.
const STORE_KEY = "richLinks"
const KEEP_MS = 7 * 24 * 3600e3
const CHECK_MS = 15 * 60e3
const KEEP_MAX = 400

type Kept = [name: string, icon: string, at: number]

let kept: Record<string, Kept> | null = null
let saveTimer: ReturnType<typeof setTimeout> | null = null
const forgotten = new Set<string>()

const readKept = (): Record<string, Kept> => {
	const raw = btrLocalStorage.getItem<unknown>(STORE_KEY)
	return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, Kept>) : {}
}

const keptLinks = (): Record<string, Kept> => (kept ??= readKept())

const save = () => {
	saveTimer = null
	const now = Date.now()
	// Merged with what other tabs kept meanwhile, the newer of each winning.
	const merged = readKept()
	for (const [key, entry] of Object.entries(keptLinks())) {
		if ((merged[key]?.[2] ?? 0) < entry[2]) {
			merged[key] = entry
		}
	}
	for (const key of forgotten) {
		delete merged[key]
	}
	forgotten.clear()

	const fresh = Object.entries(merged)
		.filter(([, entry]) => Array.isArray(entry) && now - entry[2] < KEEP_MS)
		.toSorted(([, a], [, b]) => b[2] - a[2])
		.slice(0, KEEP_MAX)

	kept = Object.fromEntries(fresh)
	btrLocalStorage.setItem(STORE_KEY, kept)
}

const keep = (key: string, found: Found | null) => {
	if (found) {
		keptLinks()[key] = [found.name, found.icon, Date.now()]
		forgotten.delete(key)
	} else {
		delete keptLinks()[key]
		forgotten.add(key)
	}
	saveTimer ??= setTimeout(save, 200)
}

const recall = (key: string): (Found & { at: number }) | null => {
	const entry: unknown = keptLinks()[key]

	if (
		!Array.isArray(entry) ||
		typeof entry[0] !== "string" ||
		!entry[0] ||
		typeof entry[1] !== "string" ||
		typeof entry[2] !== "number" ||
		Date.now() - entry[2] >= KEEP_MS
	) {
		return null
	}

	return { name: entry[0], icon: entry[1], at: entry[2] }
}

interface Pending {
	name: Promise<string | null>
	icon: Promise<string>
}

interface Asked {
	name: (name: string | null) => void
	icon: (icon: string) => void
}

const known = new Map<string, Pending>()
const waiting = new Map<LinkKind, Map<number, Asked>>()
let timer: ReturnType<typeof setTimeout> | null = null

const flush = () => {
	timer = null

	for (const [kind, asked] of waiting) {
		waiting.delete(kind)

		for (const ids of chunks([...asked.keys()], BATCH_SIZE[kind])) {
			const names = LOOKUPS[kind].names(ids).catch(() => new Map<number, string>())
			const icons = LOOKUPS[kind].icons(ids).catch(() => new Map<number, string>())

			void names.then((found) => ids.forEach((id) => asked.get(id)?.name(found.get(id) || null)))
			void icons.then((found) => ids.forEach((id) => asked.get(id)?.icon(found.get(id) ?? "")))

			// Kept only when complete, so a thumbnail still being made is asked for again next time.
			void Promise.all([names, icons]).then(([foundNames, foundIcons]) => {
				for (const id of ids) {
					const name = foundNames.get(id)
					const icon = foundIcons.get(id)
					if (name && icon) {
						keep(`${kind}:${id}`, { name, icon })
					}
				}
			})
		}
	}
}

const lookUp = (link: RobloxLink, key: string): Pending => {
	let pending = known.get(key)

	if (!pending) {
		const asked = {} as Asked
		pending = {
			name: new Promise((resolve) => (asked.name = resolve)),
			icon: new Promise((resolve) => (asked.icon = resolve)),
		}

		const ofKind = waiting.get(link.kind) ?? new Map<number, Asked>()
		ofKind.set(link.id, asked)
		waiting.set(link.kind, ofKind)

		known.set(key, pending)
		timer ??= setTimeout(flush)
	}

	return pending
}

const showChip = (anchor: HTMLAnchorElement, link: RobloxLink, name: string): HTMLImageElement => {
	const chip = html`<span class="btr-rich-link btr-rich-link-${link.kind}"
		><img class="btr-rich-link-icon" alt="" /><span class="btr-rich-link-name">${name}</span></span
	>`

	anchor.title ||= anchor.href
	anchor.classList.add("btr-rich-link-anchor")
	anchor.replaceChildren(chip)

	return req<HTMLImageElement>(chip, "img")
}

const setIcon = (icon: HTMLImageElement, url: string, onFail?: () => void) => {
	if (!url) {
		icon.hidden = true
		return
	}

	icon.addEventListener(
		"error",
		() => {
			icon.hidden = true
			onFail?.()
		},
		{ once: true },
	)
	icon.src = url
}

const enrich = (anchor: HTMLAnchorElement) => {
	const link = parseRobloxLink(anchor.href, anchor.textContent ?? "")

	if (!link || anchor.querySelector(".btr-rich-link")) {
		return
	}

	const key = `${link.kind}:${link.id}`
	const found = recall(key)

	if (found) {
		// A kept icon url Roblox has since dropped is forgotten, to be asked for again.
		const icon = showChip(anchor, link, found.name)
		setIcon(icon, found.icon, () => keep(key, null))

		// A rename or a new icon since shows once the lookup answers.
		if (Date.now() - found.at >= CHECK_MS) {
			const pending = lookUp(link, key)
			void pending.name.then((name) => {
				const label = icon.nextElementSibling
				if (name && label && label.textContent !== name) {
					label.textContent = name
				}
			})
			void pending.icon.then((url) => {
				if (url && url !== found.icon) {
					icon.hidden = false
					setIcon(icon, url)
				}
			})
		}
		return
	}

	const pending = lookUp(link, key)

	// The name goes up as soon as it's known; the icon can take seconds while Roblox makes it.
	void pending.name.then((name) => {
		if (!name || !anchor.isConnected || anchor.querySelector(".btr-rich-link")) {
			return
		}

		const icon = showChip(anchor, link, name)
		void pending.icon.then((url) => setIcon(icon, url))
	})
}

export const richLinksFeature = defineFeature({
	id: "richLinks",
	settings: "general.richLinks",
	pages: "www",
	// Roblox marks the links it makes from text in descriptions with this class.
	run: (ctx) => ctx.watch("a.text-link[href]", enrich),
})
