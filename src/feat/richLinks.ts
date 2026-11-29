import { defineFeature } from "@/core/features/define"
import { html } from "@/core/html"
import { api, orNull } from "@/api"
import type { CatalogItemType } from "@/api/endpoints/catalog"
import type { ThumbnailKind, ThumbnailSize } from "@/api/endpoints/thumbnails"
import { getJson } from "@/core/util"
import { getPlaceInfo } from "@/feat/quickPlay/details"
import { BATCH, chunks, getUsers } from "@/rbx/requests"
import { parseRobloxLink, type LinkKind, type RobloxLink } from "@/feat/social/parse"

interface Found {
	name: string
	icon: string
}

type Lookup = (ids: number[]) => Promise<Map<number, Found>>

const iconsFrom = async (kind: ThumbnailKind, ids: number[], size: ThumbnailSize = "150x150") => {
	const thumbs = await orNull(api.thumbnails.of({ kind, ids, size, format: "Webp", isCircular: false }))
	return new Map(
		(thumbs ?? []).flatMap((thumb) => (thumb.imageUrl ? [[thumb.targetId, thumb.imageUrl]] : [])),
	)
}

const itemNames = async (itemType: CatalogItemType, ids: number[]) =>
	new Map(
		((await orNull(api.catalog.itemDetails({ items: ids.map((id) => ({ itemType, id })) }))) ?? []).map(
			(item) => [item.id, String(item.name ?? "")],
		),
	)

const join = (names: Map<number, string>, icons: Map<number, string>) =>
	new Map([...names].map(([id, name]) => [id, { name, icon: icons.get(id) ?? "" }]))

const LOOKUPS: Record<LinkKind, Lookup> = {
	user: async (ids) => {
		const [users, icons] = await Promise.all([
			getUsers(ids),
			iconsFrom("users/avatar-headshot", ids, "48x48"),
		])
		return join(new Map(users.map((user) => [user.id, user.displayName || user.name])), icons)
	},
	group: async (ids) => {
		const [groups, icons] = await Promise.all([
			getJson(`https://groups.roblox.com/v2/groups?groupIds=${ids.join(",")}`),
			iconsFrom("groups/icons", ids),
		])
		const names = new Map<number, string>(
			(groups?.data ?? []).map((group: any) => [group?.id, String(group?.name ?? "")]),
		)
		return join(names, icons)
	},
	place: async (ids) => {
		const [places, icons] = await Promise.all([
			Promise.all(ids.map((id) => getPlaceInfo(id))),
			iconsFrom("places/gameicons", ids),
		])
		return join(new Map(places.flatMap((place) => (place ? [[place.placeId, place.name]] : []))), icons)
	},
	asset: async (ids) => {
		const [names, icons] = await Promise.all([itemNames("Asset", ids), iconsFrom("assets", ids)])
		return join(names, icons)
	},
	bundle: async (ids) => {
		const [names, icons] = await Promise.all([
			itemNames("Bundle", ids),
			iconsFrom("bundles/thumbnails", ids),
		])
		return join(names, icons)
	},
}

// Links that show up together, as in one description, go in one request per kind.
const GATHER_MS = 30
const BATCH_SIZE: Record<LinkKind, number> = {
	user: BATCH.users,
	group: BATCH.groups,
	place: BATCH.games,
	asset: BATCH.catalogItems,
	bundle: BATCH.catalogItems,
}

const known = new Map<string, Promise<Found | null>>()
const waiting = new Map<LinkKind, Map<number, (found: Found | null) => void>>()
let timer: ReturnType<typeof setTimeout> | null = null

const flush = () => {
	timer = null

	for (const [kind, asked] of waiting) {
		waiting.delete(kind)

		for (const ids of chunks([...asked.keys()], BATCH_SIZE[kind])) {
			void LOOKUPS[kind](ids)
				.catch(() => new Map<number, Found>())
				.then((found) => {
					for (const id of ids) {
						const entry = found.get(id)
						asked.get(id)?.(entry?.name ? entry : null)
					}
				})
		}
	}
}

const lookUp = (link: RobloxLink): Promise<Found | null> => {
	const key = `${link.kind}:${link.id}`
	let found = known.get(key)

	if (!found) {
		found = new Promise((resolve) => {
			const asked = waiting.get(link.kind) ?? new Map()
			asked.set(link.id, resolve)
			waiting.set(link.kind, asked)
		})

		known.set(key, found)
		timer ??= setTimeout(flush, GATHER_MS)
	}

	return found
}

const enrich = async (anchor: HTMLAnchorElement) => {
	const link = parseRobloxLink(anchor.href, anchor.textContent ?? "")

	if (!link || anchor.querySelector(".btr-rich-link")) {
		return
	}

	const found = await lookUp(link)

	if (!found || !anchor.isConnected) {
		return
	}

	const chip = html`<span class="btr-rich-link btr-rich-link-${link.kind}"
		><img class="btr-rich-link-icon" alt="" hidden /><span class="btr-rich-link-name"
			>${found.name}</span
		></span
	>`

	if (found.icon) {
		const icon = chip.$req<HTMLImageElement>("img")
		icon.src = found.icon
		icon.hidden = false
	}

	anchor.title ||= anchor.href
	anchor.classList.add("btr-rich-link-anchor")
	anchor.replaceChildren(chip)
}

export const richLinksFeature = defineFeature({
	id: "richLinks",
	settings: "general.richLinks",
	pages: "www",
	// Roblox marks the links it makes from text in descriptions with this class.
	run: (ctx) => ctx.watch("a.text-link[href]", (anchor) => void enrich(anchor as HTMLAnchorElement)),
})
