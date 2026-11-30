import { defineFeature } from "@/runtime/define"
import { profileViewer } from "@/features/profile/viewer"
import { observe, watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { field, isId, isRecord } from "@/api/check"
import { findAll } from "@/dom/query"
import { getJson } from "@/util"
import {
	EMOTE_TYPE,
	GROUP_LABELS,
	GROUP_ORDER,
	groupOfBundle,
	groupOfType,
	type ItemGroup,
} from "@/features/avatar/itemTypes"
import { getThumb } from "@/features/search/sources"

interface Card {
	key: string
	kind: "asset" | "bundle"
	id: number
	element: HTMLElement
}

// Lookups for the odd item the avatar doesn't list, such as a profile background.
const MOST_LOOKUPS = 10
const REBUILD_DEBOUNCE = 100

const cardsIn = (carousel: Element): Card[] =>
	findAll<HTMLElement>(carousel, ".item-card").flatMap((element) => {
		const href = element.querySelector<HTMLAnchorElement>("a[href]")?.href ?? ""
		const match = href.match(/\/(catalog|bundles)\/(\d+)/)
		const id = Number(match?.[2])

		return match && isId(id)
			? [{ key: `${match[1]}:${id}`, kind: match[1] === "bundles" ? "bundle" : "asset", id, element }]
			: []
	})

/** What the avatar API says is worn, by asset id. */
const wornTypes = async (userId: number): Promise<Map<number, number>> => {
	const json = await getJson(`https://avatar.roblox.com/v2/avatar/users/${userId}/avatar`)
	const types = new Map<number, number>()

	const assets = field(json, "assets")
	const emotes = field(json, "emotes")

	for (const asset of Array.isArray(assets) ? assets : []) {
		if (
			isRecord(asset) &&
			isId(asset["id"]) &&
			isRecord(asset["assetType"]) &&
			isId(asset["assetType"]["id"])
		) {
			types.set(asset["id"], asset["assetType"]["id"])
		}
	}

	for (const emote of Array.isArray(emotes) ? emotes : []) {
		if (isRecord(emote) && isId(emote["assetId"])) {
			types.set(emote["assetId"], EMOTE_TYPE)
		}
	}

	return types
}

const assetGroup = async (id: number): Promise<ItemGroup> => {
	const json = await getJson(`https://economy.roblox.com/v2/assets/${id}/details`)
	const type = field(json, "AssetTypeId")
	return isId(type) ? groupOfType(type) : "other"
}

const bundleGroups = async (ids: number[]): Promise<Map<number, ItemGroup>> => {
	const groups = new Map<number, ItemGroup>()

	if (!ids.length) {
		return groups
	}

	const json = await getJson(
		`https://catalog.roblox.com/v1/bundles/details?${ids.map((id) => `bundleIds=${id}`).join("&")}`,
	)

	for (const bundle of Array.isArray(json) ? json : []) {
		if (isRecord(bundle) && isId(bundle["id"]) && typeof bundle["bundleType"] === "string") {
			groups.set(bundle["id"], groupOfBundle(bundle["bundleType"]))
		}
	}

	return groups
}

// The copy may be of a card still loading its picture, which then never arrives.
const fillThumb = (copy: HTMLElement, card: Card) => {
	const holder = copy.querySelector(".thumbnail-2d-container")

	if (!holder || holder.querySelector("img[src]")) {
		return
	}

	void getThumb(card.kind === "asset" ? "Asset" : "BundleThumbnail", card.id).then((url) => {
		if (url) {
			const image = document.createElement("img")
			image.src = url
			image.alt = ""
			holder.classList.remove("shimmer")
			holder.replaceChildren(image)
		}
	})
}

export const initWearingGroups = (userId: number, signal: AbortSignal): void => {
	let types: Promise<Map<number, number>> | null = null
	const groups = new Map<string, Promise<ItemGroup>>()

	const groupOf = (
		card: Card,
		lookups: { count: number },
		bundles: Promise<Map<number, ItemGroup>>,
	): Promise<ItemGroup> => {
		let group = groups.get(card.key)

		if (!group) {
			if (card.kind === "bundle") {
				group = bundles.then((found) => found.get(card.id) ?? "body")
			} else {
				group = types!.then((known) => {
					const type = known.get(card.id)

					if (type) {
						return groupOfType(type)
					}

					return lookups.count++ < MOST_LOOKUPS ? assetGroup(card.id) : "other"
				})
			}

			groups.set(card.key, group)
		}

		return group
	}

	watch(
		".profile-currently-wearing .profile-carousel",
		(carousel) => {
			const section = carousel.parentElement

			if (!section || section.querySelector(".btr-wearing-groups")) {
				return
			}

			types ??= wornTypes(userId)

			const container = html`<div class="btr-wearing-groups"></div>`
			let shown = ""
			let timer: ReturnType<typeof setTimeout> | undefined
			let building = 0

			const build = async () => {
				const cards = cardsIn(carousel)
				const signature = cards.map((card) => card.key).join()

				if (signature === shown) {
					return
				}

				shown = signature
				const run = ++building
				const lookups = { count: 0 }
				// All new bundles in one request.
				const bundles = bundleGroups(
					cards
						.filter((card) => card.kind === "bundle" && !groups.has(card.key))
						.map((card) => card.id),
				)
				const found = await Promise.all(cards.map((card) => groupOf(card, lookups, bundles)))

				if (run !== building || signal.aborted) {
					return
				}

				const sections = GROUP_ORDER.flatMap((group) => {
					const inGroup = cards.filter((_, index) => found[index] === group)

					if (!inGroup.length) {
						return []
					}

					const grid = html`<div class="btr-wearing-grid"></div>`

					for (const card of inGroup) {
						const copy = card.element.cloneNode(true) as HTMLElement
						fillThumb(copy, card)

						grid.append(html`<div class="btr-wearing-item"></div>`)
						grid.lastElementChild!.append(copy)
					}

					const block = html`<section class="btr-wearing-group">
						<h3 class="text-title-medium content-default btr-wearing-heading">
							${GROUP_LABELS[group]}
						</h3>
					</section>`
					block.append(grid)

					return [block]
				})

				container.replaceChildren(...sections)
				section.classList.toggle("btr-wearing-grouped", sections.length > 0)
			}

			const schedule = () => {
				clearTimeout(timer)
				timer = setTimeout(() => void build(), REBUILD_DEBOUNCE)
			}

			// React re-renders the carousel when the list changes, so the copies follow it.
			observe(carousel, { childList: true, subtree: true }, schedule, { signal })

			carousel.after(container)
			void build()

			signal.addEventListener(
				"abort",
				() => {
					clearTimeout(timer)
					container.remove()
					section.classList.remove("btr-wearing-grouped")
				},
				{ once: true },
			)
		},
		{ signal },
	)
}

export const wearingGroupsFeature = defineFeature({
	id: "wearingGroups",
	settings: "profile.wearingGroups",
	pages: "profile",
	async run(ctx) {
		const viewer = await profileViewer(ctx)

		if (viewer) {
			initWearingGroups(viewer.userId, ctx.signal)
		}
	},
})
