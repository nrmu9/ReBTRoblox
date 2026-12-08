import { arrayOf, bool, str } from "@/api/check"
import { isId, isRecord } from "@/platform/pageInput"
import { ASSET_TYPES, groupOfType, type ItemGroup } from "@/features/avatar/itemTypes"
import { AvatarItemType, CreatorType } from "@/api/enums"
import type { CatalogItem } from "@/api/endpoints/catalog"
import { assertNever } from "@/util/never"

export type InventorySort = "recentAdded" | "recentEquipped" | "name"

export const SORT_LABELS: Record<InventorySort, string> = {
	recentAdded: "Recently added",
	recentEquipped: "Recently worn",
	name: "Name",
}

export interface OutfitAsset {
	id: number
	assetType: { id: number; name: string }
}

export interface InventoryAsset {
	kind: "Asset"
	id: number
	name: string
	assetTypeId: number
}

/** A bundle, which the editor wears as an outfit. */
export interface InventoryOutfit {
	kind: "Bundle"
	id: number
	name: string
	/** What it puts on, which the editor takes off again on a second click. */
	assets: OutfitAsset[]
}

export type InventoryItem = InventoryAsset | InventoryOutfit

/** From catalog item details, for the filters only it can answer. */
export interface ItemFacts {
	creator: string
	limited: boolean
	ugc: boolean
	offsale: boolean
}

export type ShowFilter = "all" | "limited" | "ugc" | "offsale" | "onsale"

export const SHOW_LABELS: Record<ShowFilter, string> = {
	all: "All items",
	limited: "Limited",
	ugc: "UGC",
	offsale: "Off sale",
	onsale: "For sale",
}

export interface InventoryQuery {
	text: string
	/** "" for all, "group:<name>", "type:<id>" or "bundles". */
	type: string
	show: ShowFilter
	creator: string
}

// Roblox's own account, which makes everything that isn't UGC.
const ROBLOX_USER = 1

const outfitAssets = (detail: unknown): OutfitAsset[] =>
	isRecord(detail) && Array.isArray(detail["assets"])
		? detail["assets"].flatMap((asset: unknown) =>
				isRecord(asset) &&
				isId(asset["id"]) &&
				isRecord(asset["assetType"]) &&
				isId(asset["assetType"]["id"])
					? [
							{
								id: asset["id"],
								assetType: {
									id: asset["assetType"]["id"],
									name: String(asset["assetType"]["name"] ?? ""),
								},
							},
						]
					: [],
			)
		: []

/** Item type 1 is an asset. Type 2 is a bundle the editor wears as an outfit. */
export const parseInventoryItem = (entry: unknown): InventoryItem | null => {
	if (!isRecord(entry) || !isId(entry["itemId"]) || !isRecord(entry["itemCategory"])) {
		return null
	}

	const name = typeof entry["itemName"] === "string" ? entry["itemName"] : ""
	const { itemType, itemSubType } = entry["itemCategory"]

	if (itemType === AvatarItemType.Asset && isId(itemSubType)) {
		return { id: entry["itemId"], name, kind: "Asset", assetTypeId: itemSubType }
	}

	if (itemType === AvatarItemType.Bundle) {
		return { id: entry["itemId"], name, kind: "Bundle", assets: outfitAssets(entry["outfitDetail"]) }
	}

	return null
}

export const parseItemFacts = (detail: CatalogItem): [number, ItemFacts] => {
	const limited = ["Limited", "LimitedUnique", "Collectible"].some((name) =>
		detail.itemRestrictions.includes(name),
	)

	return [
		detail.id,
		{
			creator: detail.creatorName,
			limited,
			ugc: !(detail.creatorType === CreatorType.User && detail.creatorTargetId === ROBLOX_USER),
			// A limited is off sale but still resold, as RoValra also counts it.
			offsale: !limited && (detail.isOffSale || detail.priceStatus === "Off Sale"),
		},
	]
}

const readOutfitAsset = (value: unknown): OutfitAsset | null =>
	isRecord(value) &&
	isId(value["id"]) &&
	isRecord(value["assetType"]) &&
	isId(value["assetType"]["id"]) &&
	typeof value["assetType"]["name"] === "string"
		? { id: value["id"], assetType: { id: value["assetType"]["id"], name: value["assetType"]["name"] } }
		: null

/** An item as the session cache keeps it. */
export const readCachedItem = (value: unknown): InventoryItem | null => {
	if (!isRecord(value) || !isId(value["id"]) || typeof value["name"] !== "string") {
		return null
	}

	if (value["kind"] === "Asset" && isId(value["assetTypeId"])) {
		return { id: value["id"], name: value["name"], kind: "Asset", assetTypeId: value["assetTypeId"] }
	}

	if (value["kind"] === "Bundle") {
		return {
			id: value["id"],
			name: value["name"],
			kind: "Bundle",
			assets: arrayOf(value["assets"], readOutfitAsset) ?? [],
		}
	}

	return null
}

/** An `[id, facts]` pair as the session cache keeps it. */
export const readCachedFacts = (value: unknown): [number, ItemFacts] | null => {
	if (!Array.isArray(value) || !isId(value[0]) || !isRecord(value[1])) {
		return null
	}

	const facts = value[1]
	const creator = str(facts["creator"])
	const limited = bool(facts["limited"])
	const ugc = bool(facts["ugc"])
	const offsale = bool(facts["offsale"])

	return creator !== null && limited !== null && ugc !== null && offsale !== null
		? [value[0], { creator, limited, ugc, offsale }]
		: null
}

export const groupOfItem = (item: InventoryItem): ItemGroup | "bundles" => {
	switch (item.kind) {
		case "Asset":
			return groupOfType(item.assetTypeId)
		case "Bundle":
			return "bundles"
		default:
			return assertNever(item, "inventory item")
	}
}

const matchesType = (item: InventoryItem, type: string): boolean => {
	if (!type) {
		return true
	}

	if (type === "bundles") {
		return item.kind === "Bundle"
	}

	if (item.kind !== "Asset") {
		return false
	}

	return type.startsWith("group:")
		? groupOfItem(item) === type.slice(6)
		: `type:${item.assetTypeId}` === type
}

const matchesShow = (facts: ItemFacts, show: ShowFilter): boolean => {
	switch (show) {
		case "limited":
			return facts.limited
		case "ugc":
			return facts.ugc
		case "offsale":
			return facts.offsale
		case "onsale":
			return !facts.offsale
		default:
			return true
	}
}

/** Whether the query needs catalog details, which avatar-inventory doesn't have. */
export const needsFacts = (query: InventoryQuery): boolean => query.show !== "all" || !!query.creator.trim()

export const isFiltering = (query: InventoryQuery): boolean =>
	!!query.text.trim() || !!query.type || needsFacts(query)

export const filterItems = (
	items: readonly InventoryItem[],
	query: InventoryQuery,
	facts: ReadonlyMap<number, ItemFacts>,
): InventoryItem[] => {
	const words = query.text.toLowerCase().split(/\s+/).filter(Boolean)
	const creator = query.creator.trim().toLowerCase()

	return items.filter((item) => {
		const name = item.name.toLowerCase()

		if (!words.every((word) => name.includes(word)) || !matchesType(item, query.type)) {
			return false
		}

		if (!needsFacts(query)) {
			return true
		}

		const known = item.kind === "Asset" ? facts.get(item.id) : undefined

		return (
			!!known &&
			matchesShow(known, query.show) &&
			(!creator || known.creator.toLowerCase().includes(creator))
		)
	})
}

/** Only name order re-sorts the list. The other sorts keep the order Roblox gave. */
export const sortItems = (items: readonly InventoryItem[], sort: InventorySort): InventoryItem[] =>
	sort === "name"
		? items.toSorted((a, b) =>
				a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true }),
			)
		: [...items]

/** Items in the order last worn, then the never worn ones in the order they were added. */
export const wornFirst = (
	worn: readonly InventoryItem[],
	added: readonly InventoryItem[],
): InventoryItem[] => {
	const key = (item: InventoryItem) => `${item.kind}:${item.id}`
	const seen = new Set(worn.map(key))
	return [...worn, ...added.filter((item) => !seen.has(key(item)))]
}

/** The type choices for the items owned, grouped like the editor's tabs. */
export const typeChoices = (items: readonly InventoryItem[]): Map<ItemGroup, number[]> => {
	const owned = new Set(
		items.filter((item): item is InventoryAsset => item.kind === "Asset").map((item) => item.assetTypeId),
	)
	const choices = new Map<ItemGroup, number[]>()

	for (const [id, info] of Object.entries(ASSET_TYPES)) {
		if (owned.has(Number(id))) {
			choices.set(info.group, [...(choices.get(info.group) ?? []), Number(id)])
		}
	}

	return choices
}
