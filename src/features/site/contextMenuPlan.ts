import type { ContextMenuItems } from "@/platform/messages"

export type MenuContext = "link" | "page"

export type MenuId =
	| "copyParent"
	| "assetLink"
	| "bundleLink"
	| "badgeLink"
	| "pluginLink"
	| "gamepassLink"
	| "productLink"
	| "groupLink"
	| "placeLink"
	| "universeLink"
	| "userLink"
	| "instanceId"
	| "roleParent"
	| "roleRank"
	| "roleId"

/** Ends the id of an item's twin for the page. */
export const PAGE_SUFFIX = "_page"

export type MenuItemId = MenuId | `${MenuId}${typeof PAGE_SUFFIX}`

/** One entry of the menu, as chrome.contextMenus.create takes it, plus when it shows. */
export interface MenuItem {
	id: MenuItemId
	title: string
	contexts: [MenuContext]
	targetUrlPatterns?: string[]
	documentUrlPatterns?: string[]
	parentId?: MenuItemId
	disabledByDefault?: boolean
	isParent?: boolean
}

/** Items carrying a page's value have an id of their own. */
export type MenuProps = Omit<MenuItem, "id" | "disabledByDefault" | "isParent"> & { id: string }

const LINK_ITEMS: (MenuItem & { id: MenuId })[] = [
	{
		id: "copyParent",
		title: "Copy…",
		contexts: ["link"],
		disabledByDefault: true,
		isParent: true,
	},
	{
		id: "assetLink",
		title: "Copy asset ID",
		contexts: ["link"],
		targetUrlPatterns: [
			"*://*.roblox.com/*-item?*id=*",
			"*://*.roblox.com/catalog/*",
			"*://*.roblox.com/library/*",
			"*://*.roblox.com/My/Item.aspx*ID=*",
			"*://create.roblox.com/dashboard/creations/catalog/*",
			"*://create.roblox.com/dashboard/creations/marketplace/*",
			"*://create.roblox.com/dashboard/creations/store/*",
			"*://create.roblox.com/marketplace/asset/*",
			"*://create.roblox.com/store/asset/*",
		],
	},
	{
		id: "bundleLink",
		title: "Copy bundle ID",
		contexts: ["link"],
		targetUrlPatterns: ["*://*.roblox.com/bundles/*/*"],
	},
	{
		id: "badgeLink",
		title: "Copy badge ID",
		contexts: ["link"],
		targetUrlPatterns: ["*://*.roblox.com/badges/*/*"],
	},
	{
		id: "pluginLink",
		title: "Copy plugin ID",
		contexts: ["link"],
		targetUrlPatterns: ["*://*.roblox.com/plugins/*/*"],
	},
	{
		id: "gamepassLink",
		title: "Copy game pass ID",
		contexts: ["link"],
		targetUrlPatterns: [
			"*://*.roblox.com/game-pass/*/*",
			"*://create.roblox.com/dashboard/creations/experiences/*/passes/*",
		],
	},
	{
		id: "productLink",
		title: "Copy product ID",
		contexts: ["link"],
		targetUrlPatterns: ["*://create.roblox.com/dashboard/creations/experiences/*/developer-products/*"],
	},
	{
		id: "groupLink",
		title: "Copy community ID",
		contexts: ["link"],
		targetUrlPatterns: [
			"*://*.roblox.com/*roup.aspx*gid=*",
			"*://*.roblox.com/*roups.aspx*gid=*",
			"*://*.roblox.com/groups/*/*",
			"*://*.roblox.com/communities/*/*",
		],
	},
	{
		id: "placeLink",
		title: "Copy place ID",
		contexts: ["link"],
		targetUrlPatterns: [
			"*://*.roblox.com/games/*/*",
			"*://*.roblox.com/refer?*PlaceId=*",
			"*://*.roblox.com/games/refer?*PlaceId=*",
			"*://create.roblox.com/dashboard/creations/experiences/*/places/*",
		],
	},
	{
		id: "universeLink",
		title: "Copy game ID",
		contexts: ["link"],
		targetUrlPatterns: [
			"*://*.roblox.com/universes/*id=*",
			"*://create.roblox.com/dashboard/creations/experiences/*/overview",
		],
	},
	{
		id: "userLink",
		title: "Copy user ID",
		contexts: ["link"],
		targetUrlPatterns: ["*://*.roblox.com/users/*/*"],
	},
	{
		id: "instanceId",
		title: "Copy server ID",
		contexts: ["link"],
		disabledByDefault: true,
	},
	{
		id: "roleParent",
		title: "Copy role…",
		contexts: ["link"],
		disabledByDefault: true,
		isParent: true,
	},
	{
		id: "roleRank",
		title: "Copy role rank",
		contexts: ["link"],
		disabledByDefault: true,
	},
	{
		id: "roleId",
		title: "Copy role ID",
		contexts: ["link"],
		disabledByDefault: true,
	},
]

const ROBLOX_PAGES = ["*://*.roblox.com/*", "*://*.rbxcdn.com/*"]

/** The item for links that an item id belongs to. */
export const menuIdOf = (id: string): MenuId | null => {
	const base = id.endsWith(PAGE_SUFFIX) ? id.slice(0, -PAGE_SUFFIX.length) : id
	return LINK_ITEMS.find((item) => item.id === base)?.id ?? null
}

/** Every item for links, then the same for the page, with ids ending in PAGE_SUFFIX. */
export const menuItems = (): MenuItem[] => {
	const items = structuredClone(LINK_ITEMS)

	for (const item of items) {
		// Also matches language-prefixed paths such as roblox.com/de/games/….
		item.targetUrlPatterns &&= item.targetUrlPatterns.flatMap((pattern) => {
			const at = pattern.indexOf(".roblox.com/")
			return at === -1
				? [pattern]
				: [pattern, `${pattern.slice(0, at + 11)}/*${pattern.slice(at + 11)}`]
		})
	}

	const pageItems = items.map((item): MenuItem => {
		const { targetUrlPatterns, documentUrlPatterns: _, ...rest } = item
		return {
			...rest,
			id: `${item.id}${PAGE_SUFFIX}`,
			contexts: ["page"],
			...(targetUrlPatterns && { documentUrlPatterns: targetUrlPatterns }),
		}
	})

	return [...items, ...pageItems]
}

/** Roblox pages only, unless the background can copy by itself. */
export const createProps = (
	item: MenuProps & Pick<MenuItem, "disabledByDefault" | "isParent">,
	canCopy: boolean,
): MenuProps => {
	const { disabledByDefault: _, isParent: __, ...props } = item

	if (!props.documentUrlPatterns && !(props.contexts[0] === "link" && canCopy)) {
		props.documentUrlPatterns = ROBLOX_PAGES
	}

	return props
}

export interface MenuPlan {
	visible: Record<string, boolean>
	/** Items carrying a page's value in their id. */
	custom: MenuProps[]
}

const CUSTOM_ID = /^custom!([^!]+)!(.*)$/

export const customId = (id: MenuItemId, value: unknown) => `custom!${id}!${JSON.stringify(value)}`

export const readMenuId = (menuItemId: string | number): { id: string; data: unknown } => {
	const custom = CUSTOM_ID.exec(String(menuItemId))
	return custom
		? { id: custom[1] ?? "", data: JSON.parse(custom[2] ?? "") }
		: { id: String(menuItemId), data: null }
}

export const planMenu = (
	items: readonly MenuItem[],
	enabled: boolean,
	custom: ContextMenuItems | null,
	canCopy: boolean,
): MenuPlan => {
	const plan: MenuPlan = { visible: {}, custom: [] }
	const values: [MenuItem, unknown][] = []

	for (const item of items) {
		let show = enabled && !item.disabledByDefault

		if (enabled && custom) {
			const value = custom.items[item.id]

			if (value !== null && value !== undefined && value !== false) {
				if (item.isParent) {
					show = true
				} else {
					show = false
					values.push([item, value])
				}
			} else {
				show = show && value !== false && !custom.types.includes(item.contexts[0])
			}
		}

		plan.visible[item.id] = show
	}

	for (const [item, value] of values) {
		const suffix = item.contexts[0] === "page" ? PAGE_SUFFIX : ""
		const parentId: MenuItemId = item.id.startsWith("role")
			? `roleParent${suffix}`
			: `copyParent${suffix}`
		const { targetUrlPatterns: _, documentUrlPatterns: __, ...rest } = item

		plan.custom.push(
			createProps(
				{ ...rest, id: customId(item.id, value), ...(plan.visible[parentId] && { parentId }) },
				canCopy,
			),
		)
	}

	return plan
}
