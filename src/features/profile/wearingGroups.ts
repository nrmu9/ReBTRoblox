import { defineFeature } from "@/runtime/define"
import { avatarOf } from "@/features/profile/userData"
import { profileViewer } from "@/features/profile/viewer"
import { observe, watch } from "@/dom/watch"
import { cloneOf, html } from "@/dom/html"
import { must } from "@/util"
import { isId } from "@/api/check"
import { find, findAll } from "@/dom/query"
import { api, orNull } from "@/api"
import { assetDetails } from "@/api/cache"
import {
	GROUP_LABELS,
	GROUP_ORDER,
	groupOfBundle,
	groupOfType,
	type ItemGroup,
} from "@/features/avatar/itemTypes"
import { getThumb } from "@/features/search/sources"
import { AssetType } from "@/api/enums"
import { type AssetId, type BundleId, toAssetId, toBundleId, type UserId } from "@/api/ids"

type Card = { key: string; element: HTMLElement } & (
	{ kind: "asset"; id: AssetId } | { kind: "bundle"; id: BundleId }
)

// Lookups for the odd item the avatar doesn't list, such as a profile background.
const MOST_LOOKUPS = 10
const REBUILD_DEBOUNCE = 100

const cardsIn = (carousel: Element): Card[] =>
	findAll(carousel, ".item-card").flatMap((element) => {
		const href = find(element, "a[href]")?.href ?? ""
		const match = href.match(/\/(catalog|bundles)\/(\d+)/)
		const id = Number(match?.[2])

		if (!match || !isId(id)) {
			return []
		}

		const key = `${match[1]}:${id}`
		return [
			match[1] === "bundles"
				? { key, kind: "bundle", id: toBundleId(id), element }
				: { key, kind: "asset", id: toAssetId(id), element },
		]
	})

/** What the avatar API says is worn, by asset id. */
const wornTypes = async (userId: UserId): Promise<Map<number, number>> => {
	const avatar = await avatarOf(userId)
	const types = new Map<number, number>()

	for (const asset of avatar?.assets ?? []) {
		types.set(asset.id, asset.assetType.id)
	}

	for (const emote of avatar?.emotes ?? []) {
		types.set(emote.assetId, AssetType.EmoteAnimation)
	}

	return types
}

const assetGroup = async (id: AssetId): Promise<ItemGroup> => {
	const type = (await assetDetails.get(id))?.AssetTypeId
	return type ? groupOfType(type) : "other"
}

const bundleGroups = async (ids: BundleId[]): Promise<Map<number, ItemGroup>> => {
	const groups = new Map<number, ItemGroup>()

	if (!ids.length) {
		return groups
	}

	for (const bundle of (await orNull(api.catalog.bundles({ bundleIds: ids }))) ?? []) {
		if (bundle.bundleType !== null) {
			groups.set(bundle.id, groupOfBundle(bundle.bundleType))
		}
	}

	return groups
}

// The copy may be of a card still loading its picture, which then never arrives.
const fillThumb = (copy: HTMLElement, card: Card) => {
	const holder = copy.querySelector(".thumbnail-2d-container")

	// Roblox hides a picture with this class until it loads, and only clears it on its own card.
	holder?.querySelector("img.loading")?.classList.remove("loading")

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

export const initWearingGroups = (userId: UserId, signal: AbortSignal): void => {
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
				group = must(types, "worn types").then((known) => {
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
					cards.flatMap((card) =>
						card.kind === "bundle" && !groups.has(card.key) ? [card.id] : [],
					),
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
						const copy = cloneOf(card.element)
						fillThumb(copy, card)

						const item = html`<div class="btr-wearing-item"></div>`
						item.append(copy)
						grid.append(item)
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
