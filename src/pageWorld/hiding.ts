import type { InjectedTable } from "@/pageWorld/functions"
import { settings } from "@/pageWorld/state"
import { hijackXHR, type PageRequest } from "@/pageWorld/hooks"
import { answerChanged } from "@/pageWorld/shape"
import { reactHook } from "@/pageWorld/react"
import { fields } from "@/pageWorld/types"
import {
	buildRules,
	gameSubject,
	isHidden,
	itemSubject,
	type HideRules,
	type HideSubject,
} from "@/features/hiding/rules"
import { packCells } from "@/features/hiding/gridCells"
import { pageValue } from "@/pageWorld/localValues"

const REREAD_STORAGE = 1000

let built: {
	general: object
	creatorGames: string
	readAt: number
	rules: HideRules | null
} | null = null

/** Read per answer, so changes apply to the next one. Null when nothing is hidden. */
export const hidingRules = (): HideRules | null => {
	const general = settings.general

	if (!general?.hiding) {
		return null
	}

	const now = Date.now()

	if (built?.general === general && now - built.readAt < REREAD_STORAGE) {
		return built.rules
	}

	const creatorGames = JSON.stringify(pageValue("hiddenCreatorGames") ?? {})

	if (built?.general !== general || built.creatorGames !== creatorGames) {
		const rules = buildRules({
			hidden: general.hiddenThings ?? "",
			keywords: general.hiddenKeywords ?? "",
			shown: general.alwaysShown ?? "",
			creatorGames,
		})
		built = { general, creatorGames, readAt: now, rules }
	}

	built.readAt = now
	return built.rules
}

const checker =
	(read: (value: unknown) => HideSubject | null) => (): ((value: unknown) => boolean) | null => {
		const rules = hidingRules()

		if (!rules) {
			return null
		}

		return (value) => {
			const subject = read(value)
			return !!subject && isHidden(rules, subject)
		}
	}

/** Whether a game as Roblox lists it is hidden. */
export const hiddenGame = checker(gameSubject)

/** Whether a Marketplace item as the catalog describes it is hidden. */
export const hiddenItem = checker(itemSubject)

const SEARCH = /^https:\/\/catalog\.roblox\.com\/v\d+\/search\/items/i
const RECOMMENDED = /^https:\/\/catalog\.roblox\.com\/v\d+\/recommendations\/(assets|bundles)/i
const WIDGETS = /^https:\/\/apis\.roblox\.com\/marketplace-widgets\//i

// Inventories and the avatar editor draw the same cards. There users see what they own.
const CARD_PAGES = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:catalog|bundles|home|discover)(?:\/|$)/i

const filterData = (json: unknown, request: PageRequest, keep: (item: unknown) => boolean) => {
	const answer = fields(json)
	const data = answer?.["data"]

	if (answer && Array.isArray(data)) {
		answer["data"] = data.filter(keep)
	} else {
		answerChanged(request, "filterItems", "catalog item list")
	}
}

export const hidingFunctions = {
	// Search's games come as a protobuf stream, so they're left out where its grid lays them out.
	filterSearchGames: () => {
		reactHook.hijackConstructor<Record<string, unknown>>(
			// SDUI collection grid
			(props) => "collectionItemSize" in props && Array.isArray(fields(props["items"])?.["configs"]),
			(target, thisArg, args) => {
				const hidden = hiddenGame()
				const items = fields(args[0]["items"])
				const configs = items?.["configs"]

				if (hidden && items && Array.isArray(configs)) {
					const kept = configs.filter((config) => {
						const props = fields(fields(config)?.["props"])
						const universeId = Number(props?.["universeId"])
						return !props || !universeId || !hidden({ universeId, name: props["titleText"] })
					})

					if (kept.length !== configs.length) {
						const layout = fields(items["poolLayout"])
						const packed = layout ? packCells(kept, Number(layout["columnCount"])) : null

						args[0] = {
							...args[0],
							items:
								packed && layout
									? {
											...items,
											configs: packed.configs,
											poolLayout: {
												...layout,
												rowCount: Math.min(
													Number(layout["rowCount"]) || Infinity,
													packed.rows,
												),
											},
										}
									: { ...items, configs: kept },
						}
					}
				}

				return target.apply(thisArg, args)
			},
		)
	},
	filterItems: () => {
		hijackXHR((request) => {
			const url = request.url
			const recommended = RECOMMENDED.exec(url)?.[1]?.toLowerCase()

			if (SEARCH.test(url)) {
				// Search answers with each item's details, or with ids only.
				request.onResponse.push((json) => {
					const hidden = hiddenItem()

					if (hidden) {
						filterData(json, request, (item) => !hidden(item))
					}
				})
			} else if (recommended) {
				// Only ids: other hidden ones are left to the cards, once their details come.
				request.onResponse.push((json) => {
					const hidden = hiddenItem()
					const itemType = recommended === "bundles" ? "Bundle" : "Asset"

					if (hidden) {
						filterData(json, request, (id) => !hidden({ id, itemType }))
					}
				})
			} else if (WIDGETS.test(url)) {
				request.onResponse.push((json) => {
					const hidden = hiddenItem()
					const widgets = fields(fields(json)?.["widgets"])

					if (!hidden || !widgets) {
						return
					}

					for (const widget of Object.values(widgets)) {
						const entry = fields(widget)
						const content = entry?.["content"]

						if (entry && Array.isArray(content)) {
							entry["content"] = content.filter(
								(item) =>
									!hidden({ id: fields(item)?.["id"], itemType: fields(item)?.["type"] }),
							)
						}
					}
				})
			}
		})

		// Cards whose list came as ids are drawn from details asked for later, which may hide them.
		reactHook.hijackConstructor<Record<string, unknown>>(
			// ItemCard
			(props) => "unitsAvailableForConsumption" in props && "id" in props,
			(target, thisArg, args) => {
				const result = target.apply(thisArg, args)
				const hidden = CARD_PAGES.test(location.pathname) ? hiddenItem() : null

				// A mark rather than nothing, so the row's own box around the card can go too.
				return hidden?.({ ...args[0], itemType: args[0]["itemType"] ?? args[0]["type"] })
					? reactHook.createElement("span", { className: "btr-hidden-card" })
					: result
			},
		)
	},
} satisfies InjectedTable
