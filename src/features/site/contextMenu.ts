import { onDomChanged, setImmediate } from "@/dom/util"
import { IS_BACKGROUND_PAGE, IS_CHROME } from "@/platform/env"
import { backgroundScript, contentScript } from "@/platform/messaging"
import type { ContextMenuItems } from "@/platform/messages"
import { SETTINGS } from "@/platform/settings"
import { off, on } from "@/dom/events"

type MenuContext = "link" | "page"

/** One entry of the menu, as chrome.contextMenus.create takes it, plus when it shows. */
interface MenuItem {
	id: string
	title: string
	contexts: [MenuContext]
	targetUrlPatterns?: string[]
	documentUrlPatterns?: string[]
	parentId?: string
	disabledByDefault?: boolean
	isParent?: boolean
}

/** What a page element adds to the menu, by item id: true to show it, or the value it copies. */
export type MenuValues = Record<string, unknown>

interface PageEntry {
	type: MenuContext
	element: Element
	items: MenuValues
	hoverState: boolean
	alive: boolean
	onHover: () => void
	onHoverEnd: () => void
	onContextMenu: (event: Event) => void
	kill: () => void
}

const sameItem = (item: MenuItem, last: MenuItem) => {
	const lastValues = new Map<string, unknown>(Object.entries(last))

	return Object.entries(item).every(([key, value]) => {
		const lastValue = lastValues.get(key)

		return Array.isArray(value) && Array.isArray(lastValue) && value.length === lastValue.length
			? value.every((entry, index) => lastValue[index] === entry)
			: value === lastValue
	})
}

const startBackgroundMenu = () => {
	const menu = {
		applying: false,
		updating: false,
		lastEnabledItems: null as MenuItem[] | null,
		customContextMenuItems: null as ContextMenuItems | null,

		items: [
			{
				id: "copyParent",
				title: "Copy...",
				contexts: ["link"],
				disabledByDefault: true,
				isParent: true,
			},
			{
				id: "assetLink",
				title: "Copy asset id",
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
				title: "Copy bundle id",
				contexts: ["link"],
				targetUrlPatterns: ["*://*.roblox.com/bundles/*/*"],
			},
			{
				id: "badgeLink",
				title: "Copy badge id",
				contexts: ["link"],
				targetUrlPatterns: ["*://*.roblox.com/badges/*/*"],
			},
			{
				id: "pluginLink",
				title: "Copy plugin id",
				contexts: ["link"],
				targetUrlPatterns: ["*://*.roblox.com/plugins/*/*"],
			},
			{
				id: "gamepassLink",
				title: "Copy game pass id",
				contexts: ["link"],
				targetUrlPatterns: [
					"*://*.roblox.com/game-pass/*/*",
					"*://create.roblox.com/dashboard/creations/experiences/*/passes/*",
				],
			},
			{
				id: "productLink",
				title: "Copy product id",
				contexts: ["link"],
				targetUrlPatterns: [
					"*://create.roblox.com/dashboard/creations/experiences/*/developer-products/*",
				],
			},
			{
				id: "groupLink",
				title: "Copy group id",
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
				title: "Copy place id",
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
				title: "Copy game id",
				contexts: ["link"],
				targetUrlPatterns: [
					"*://*.roblox.com/universes/*id=*",
					"*://create.roblox.com/dashboard/creations/experiences/*/overview",
				],
			},
			{
				id: "userLink",
				title: "Copy user id",
				contexts: ["link"],
				targetUrlPatterns: ["*://*.roblox.com/users/*/*"],
			},

			{
				id: "instanceId",
				title: "Copy instance id",
				contexts: ["link"],
				disabledByDefault: true,
			},

			{
				id: "roleParent",
				title: "Copy role...",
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
				title: "Copy role id",
				contexts: ["link"],
				disabledByDefault: true,
			},
		] as MenuItem[],

		onClick(info: chrome.contextMenus.OnClickData, tab?: chrome.tabs.Tab) {
			const copyToClipboard = (value: unknown) => {
				const text = String(value)

				if (navigator.clipboard?.writeText) {
					void navigator.clipboard.writeText(text)
				} else if (tab?.id !== undefined) {
					void chrome.scripting.executeScript({
						target: { tabId: tab.id, frameIds: [info.frameId ?? 0] },
						func: (text) => navigator.clipboard.writeText(text),
						args: [text],
					})
				}
			}

			const linkUrl = info.linkUrl ?? info.pageUrl ?? ""

			let menuId = String(info.menuItemId)
			let data: unknown = null

			const custom = /^custom!([^!]+)!(.*)$/.exec(menuId)

			if (menuId.startsWith("custom!") && custom) {
				menuId = custom[1] ?? ""
				data = JSON.parse(custom[2] ?? "")
			}

			switch (menuId.replace(/_page$/, "")) {
				case "assetLink":
				case "bundleLink":
				case "badgeLink":
				case "gamepassLink":
				case "pluginLink":
				case "productLink": {
					const assetId =
						data ??
						linkUrl.replace(
							/^.*(?:[&?]id=|\/(?:catalog|library|bundles|badges|game-pass|passes|developer-products|plugins|places|marketplace(?:\/asset)?|store(?:\/asset)?)\/(?:refer\/)?)(\d+).*$/i,
							"$1",
						)
					copyToClipboard(assetId)
					break
				}
				case "placeLink": {
					const placeId =
						data ?? linkUrl.replace(/^.*(?:[&?]placeid=|\/games\/|\/places\/)(\d+).*$/i, "$1")
					copyToClipboard(placeId)
					break
				}
				case "userLink": {
					const userId = data ?? linkUrl.replace(/^.*(?:\/users\/)(\d+).*$/i, "$1")
					copyToClipboard(userId)
					break
				}
				case "groupLink": {
					const groupId =
						data ??
						linkUrl.replace(
							/^.*(?:groups?.aspx.*[?&]gid=|\/groups\/|\/communities\/)(\d+).*$/i,
							"$1",
						)
					copyToClipboard(groupId)
					break
				}
				case "universeLink": {
					const universeId =
						data ?? linkUrl.replace(/^.*(?:[&?]id=|\/experiences\/)(\d+).*$/i, "$1")
					copyToClipboard(universeId)
					break
				}
				case "roleId":
				case "roleRank":
				case "instanceId": {
					copyToClipboard(data)
					break
				}
			}
		},

		apply() {
			if (!this.applying) {
				this.applying = true

				chrome.contextMenus.removeAll(() => {
					this.applying = false

					for (const params of this.lastEnabledItems ?? []) {
						chrome.contextMenus.create(params)
					}
				})
			}
		},

		update() {
			if (this.updating) {
				return
			}
			this.updating = true

			setTimeout(() => {
				SETTINGS.load(() => {
					this.updating = false

					if (!SETTINGS.get("general.enableContextMenus")) {
						this.lastEnabledItems = null
						this.apply()
						return
					}

					const enabledItemsById: Record<string, MenuItem> = {}
					const enabledItems: MenuItem[] = []
					const menuOf = new Map<MenuItem, MenuItem>()

					for (const item of this.items) {
						const params = { ...item }
						menuOf.set(params, item)

						delete params.disabledByDefault
						delete params.isParent

						let enabled = !item.disabledByDefault

						if (this.customContextMenuItems) {
							const value = this.customContextMenuItems.items[item.id]

							if (value !== null && value !== undefined && value !== false) {
								if (!item.isParent) {
									params.id = `custom!${item.id}!${JSON.stringify(value)}`
								}

								delete params.documentUrlPatterns
								delete params.targetUrlPatterns

								enabled = true
							} else {
								enabled =
									enabled &&
									value !== false &&
									!this.customContextMenuItems.types.includes(item.contexts[0])
							}
						}

						if (!params.documentUrlPatterns) {
							if (!(params.contexts[0] === "link" && navigator.clipboard?.writeText)) {
								// Roblox domains only, unless the background can set the clipboard itself.
								params.documentUrlPatterns = ["*://*.roblox.com/*", "*://*.rbxcdn.com/*"]
							}
						}

						if (enabled) {
							enabledItemsById[item.id] = params
							enabledItems.push(params)
						}
					}

					for (const params of enabledItems) {
						const item = menuOf.get(params)
						const suffix = params.contexts[0] === "page" ? "_page" : ""
						const parent =
							!item?.isParent && item?.id.startsWith("role")
								? enabledItemsById["roleParent" + suffix]
								: enabledItemsById["copyParent" + suffix]

						// Left out rather than null for a top level item, which chrome reads the same.
						if (parent && parent !== params) {
							params.parentId = parent.id
						}
					}

					const lastEnabledItems = this.lastEnabledItems
					const identical =
						!!lastEnabledItems &&
						lastEnabledItems.length === enabledItems.length &&
						enabledItems.every((item, i) => {
							const last = lastEnabledItems[i]
							return !!last && sameItem(item, last)
						})

					if (identical) {
						return
					}

					this.lastEnabledItems = enabledItems
					this.apply()
				})
			}, 0)
		},
	}

	for (const entry of menu.items) {
		if (entry.targetUrlPatterns) {
			for (const pattern of entry.targetUrlPatterns.toReversed()) {
				const index = pattern.indexOf(".roblox.com/") + 11

				if (index !== -1) {
					entry.targetUrlPatterns.push(`${pattern.slice(0, index)}/*${pattern.slice(index)}`)
				}
			}
		}
	}

	for (const entry of menu.items.slice()) {
		const pageEntry: MenuItem = { ...entry }

		if (pageEntry.targetUrlPatterns) {
			pageEntry.documentUrlPatterns = pageEntry.targetUrlPatterns
		} else {
			delete pageEntry.documentUrlPatterns
		}

		pageEntry.contexts = ["page"]
		pageEntry.id = pageEntry.id + "_page"

		delete pageEntry.targetUrlPatterns
		menu.items.push(pageEntry)
	}

	chrome.contextMenus.onClicked.addListener((info, tab) => menu.onClick(info, tab))
	SETTINGS.onChange("general.enableContextMenus", () => menu.update())

	if (IS_CHROME) {
		chrome.runtime.onInstalled.addListener(() => menu.update())
		chrome.runtime.onStartup.addListener(() => menu.update())
	} else {
		menu.update()
	}

	contentScript.listenAll({
		setCustomContextMenuItems(items) {
			menu.customContextMenuItems = items
			menu.update()
		},
	})
}

const createPageMenu = () => {
	const menu = {
		customContextMenus: new WeakMap<Element, PageEntry>(),
		activeContextMenus: new Set<PageEntry>(),

		needsUpdate: false,
		hasFocus: false,

		update() {
			this.needsUpdate = false
			let menuItems: ContextMenuItems | null = null

			if (this.activeContextMenus.size > 0) {
				const targets: Partial<Record<MenuContext, PageEntry>> = {}

				for (const entry of this.activeContextMenus) {
					const lastEntry = targets[entry.type]

					if (lastEntry && entry.element.contains(lastEntry.element)) {
						continue
					}

					targets[entry.type] = entry
				}

				const found: ContextMenuItems = { types: [], items: {} }

				for (const entry of Object.values(targets)) {
					found.types.push(entry.type)

					const suffix = entry.type === "page" ? "_page" : ""

					for (const [key, value] of Object.entries(entry.items)) {
						found.items[key + suffix] = value
					}
				}

				menuItems = found
			}

			backgroundScript.send("setCustomContextMenuItems", menuItems)
		},

		onFocus() {
			if (!this.hasFocus) {
				this.hasFocus = true

				if (!this.needsUpdate) {
					this.needsUpdate = true
					setImmediate(() => this.update())
				}
			}
		},

		onFocusLost() {
			if (this.hasFocus) {
				this.hasFocus = false
				this.update()
			}
		},

		getCustomContextMenu(element: Element) {
			return this.customContextMenus.get(element)
		},

		setCustomContextMenu(element: Element, items: MenuValues) {
			const lastEntry = this.customContextMenus.get(element)
			const type = element.nodeName === "A" ? "link" : "page"

			if (lastEntry) {
				const itemsArray = Object.entries(items)
				const lastItemsArray = Object.entries(lastEntry.items)

				const identical =
					lastEntry.type === type &&
					itemsArray.length === lastItemsArray.length &&
					itemsArray.every(([key, value], i) => {
						const last = lastItemsArray[i]
						return !!last && last[0] === key && last[1] === value
					})

				if (identical) {
					return
				}

				lastEntry.kill()
			}

			const entry: PageEntry = {
				type: type,
				element: element,
				items: items,

				hoverState: false,
				alive: true,

				onHover: () => {
					if (!entry.alive || entry.hoverState) {
						return
					}
					entry.hoverState = true

					menu.onFocus()
					this.activeContextMenus.add(entry)

					if (!this.needsUpdate) {
						this.needsUpdate = true
						setImmediate(() => this.update())
					}
				},

				onHoverEnd: () => {
					if (!entry.hoverState) {
						return
					} // intentionally not checking entry.alive
					entry.hoverState = false

					this.activeContextMenus.delete(entry)

					if (!this.needsUpdate) {
						this.needsUpdate = true
						setImmediate(() => this.update())
					}
				},

				onContextMenu: (event: Event) => {
					event.stopImmediatePropagation()
				},

				kill: () => {
					if (entry.alive && this.customContextMenus.get(element) === entry) {
						this.customContextMenus.delete(element)
						entry.alive = false

						off(element, "mouseenter", entry.onHover)
						off(element, "mouseleave", entry.onHoverEnd)
						off(element, "contextmenu", entry.onContextMenu)

						if (entry.hoverState) {
							entry.onHoverEnd()
						}
					}
				},
			}

			on(element, "mouseenter", entry.onHover)
			on(element, "mouseleave", entry.onHoverEnd)
			on(element, "contextmenu", entry.onContextMenu)

			this.customContextMenus.set(element, entry)

			if (element.matches(":hover")) {
				entry.onHover()
			}
		},

		init() {
			on(document.documentElement, "mouseenter", () => menu.onFocus())
			on(document.documentElement, "mouseleave", () => menu.onFocusLost())

			if (document.documentElement.matches(":hover")) {
				menu.onFocus()
			}

			onDomChanged(() => {
				for (const entry of menu.activeContextMenus) {
					if (!document.documentElement.contains(entry.element)) {
						entry.kill()
					}
				}
			})
		},
	}

	return menu
}

/** In a page, where its elements add to the menu; null in the background, which builds the menu. */
export const ContextMenu = IS_BACKGROUND_PAGE ? null : createPageMenu()

if (IS_BACKGROUND_PAGE) {
	startBackgroundMenu()
}
