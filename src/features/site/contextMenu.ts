import { setImmediate } from "@/dom/util"
import { IS_CHROME } from "@/platform/env"
import { backgroundScript, contentScript } from "@/platform/messaging"
import type { ContextMenuItems } from "@/platform/messages"
import { SETTINGS } from "@/platform/settings"
import { off, on } from "@/dom/events"
import {
	createProps,
	menuItems,
	planMenu,
	readMenuId,
	type MenuContext,
	type MenuProps,
} from "@/features/site/contextMenuPlan"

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

/** Firefox's menus API, which can rebuild a menu while it's open. */
interface FirefoxMenus {
	onShown: { addListener(listener: (info: unknown, tab?: chrome.tabs.Tab) => void): void }
	refresh(): void
}

const copyValue = (menuId: string, data: unknown, linkUrl: string): unknown => {
	switch (menuId.replace(/_page$/, "")) {
		case "assetLink":
		case "bundleLink":
		case "badgeLink":
		case "gamepassLink":
		case "pluginLink":
		case "productLink":
			return (
				data ??
				linkUrl.replace(
					/^.*(?:[&?]id=|\/(?:catalog|library|bundles|badges|game-pass|passes|developer-products|plugins|places|marketplace(?:\/asset)?|store(?:\/asset)?)\/(?:refer\/)?)(\d+).*$/i,
					"$1",
				)
			)
		case "placeLink":
			return data ?? linkUrl.replace(/^.*(?:[&?]placeid=|\/games\/|\/places\/)(\d+).*$/i, "$1")
		case "userLink":
			return data ?? linkUrl.replace(/^.*(?:\/users\/)(\d+).*$/i, "$1")
		case "groupLink":
			return (
				data ??
				linkUrl.replace(/^.*(?:groups?.aspx.*[?&]gid=|\/groups\/|\/communities\/)(\d+).*$/i, "$1")
			)
		case "universeLink":
			return data ?? linkUrl.replace(/^.*(?:[&?]id=|\/experiences\/)(\d+).*$/i, "$1")
		case "roleId":
		case "roleRank":
		case "instanceId":
			return data
		default:
			return undefined
	}
}

const startBackgroundMenu = () => {
	const items = menuItems()
	const canCopy = !!navigator.clipboard?.writeText
	const ignoreError = () => void chrome.runtime.lastError

	/** What each tab's hovered elements add, by tab id. */
	const byTab = new Map<number, ContextMenuItems>()
	let shownTab: number | null = null

	// The fixed items are made once, then only shown or hidden; page values come and go as their own items.
	const visible = new Map<string, boolean>()
	let custom: MenuProps[] = []
	let built: Promise<void> | null = null
	let ready = false

	const build = () =>
		(built ??= new Promise<void>((resolve) => {
			chrome.contextMenus.removeAll(() => {
				ignoreError()

				for (const item of items) {
					chrome.contextMenus.create({ ...createProps(item, canCopy), visible: false }, ignoreError)
					visible.set(item.id, false)
				}

				resolve()
			})
		}))

	const apply = () => {
		const plan = planMenu(
			items,
			SETTINGS.get("general.enableContextMenus"),
			shownTab === null ? null : (byTab.get(shownTab) ?? null),
			canCopy,
		)

		for (const [id, show] of Object.entries(plan.visible)) {
			if (visible.get(id) !== show) {
				visible.set(id, show)
				chrome.contextMenus.update(id, { visible: show }, ignoreError)
			}
		}

		const key = (props: MenuProps) => JSON.stringify(props)
		const wanted = new Set(plan.custom.map(key))
		const had = new Set(custom.map(key))

		for (const props of custom) {
			if (!wanted.has(key(props))) {
				chrome.contextMenus.remove(props.id, ignoreError)
			}
		}

		for (const props of plan.custom) {
			if (!had.has(key(props))) {
				chrome.contextMenus.create(props, ignoreError)
			}
		}

		custom = plan.custom
	}

	let queued = false
	const sync = () => {
		if (queued) {
			return
		}

		queued = true
		void Promise.all([build(), new Promise<void>((resolve) => SETTINGS.load(resolve))]).then(() => {
			queued = false
			ready = true
			apply()
		})
	}

	chrome.contextMenus.onClicked.addListener((info, tab) => {
		const { id, data } = readMenuId(info.menuItemId)
		const value = copyValue(id, data, info.linkUrl ?? info.pageUrl ?? "")

		if (value === undefined || value === null) {
			return
		}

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
	})

	SETTINGS.onChange("general.enableContextMenus", sync)

	if (IS_CHROME) {
		// The menu outlives the worker, so a new worker only builds it again when it's asked to.
		chrome.runtime.onInstalled.addListener(sync)
		chrome.runtime.onStartup.addListener(sync)
	} else {
		sync()

		// Built for the tab it opened in, so another tab's last hover never shows here.
		const menus = (chrome as unknown as { menus?: FirefoxMenus }).menus
		menus?.onShown.addListener((_, tab) => {
			if (ready && tab?.id !== undefined && tab.id !== shownTab) {
				shownTab = tab.id
				apply()
				menus.refresh()
			}
		})
	}

	contentScript.listenAll({
		setCustomContextMenuItems(found, _, port) {
			const tabId = port.sender?.tab?.id ?? -1

			if (found) {
				byTab.set(tabId, found)
			} else {
				byTab.delete(tabId)
			}

			shownTab = tabId
			sync()
		},
	})
}

const createPageMenu = () => {
	const menu = {
		customContextMenus: new WeakMap<Element, PageEntry>(),
		activeContextMenus: new Set<PageEntry>(),

		initialized: false,
		needsUpdate: false,
		hasFocus: false,
		sentItems: false,

		update() {
			this.needsUpdate = false
			this.prune()
			let menuItems: ContextMenuItems | null = null

			if (this.activeContextMenus.size > 0 && this.hasFocus && !document.hidden) {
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

			// Each message can wake the background, so an empty menu is only sent once.
			if (menuItems || this.sentItems) {
				this.sentItems = !!menuItems
				backgroundScript.send("setCustomContextMenuItems", menuItems)
			}
		},

		scheduleUpdate() {
			if (!this.needsUpdate) {
				this.needsUpdate = true
				setImmediate(() => this.update())
			}
		},

		/** React can swap a hovered element out without a mouseleave, which would leave its items up. */
		prune() {
			for (const entry of this.activeContextMenus) {
				if (!entry.element.isConnected) {
					entry.kill()
				}
			}
		},

		onFocus() {
			if (!this.hasFocus) {
				this.hasFocus = true
				this.scheduleUpdate()
			}
		},

		onFocusLost() {
			if (this.hasFocus) {
				this.hasFocus = false
				this.update()
			}
		},

		init() {
			if (this.initialized) {
				return
			}

			this.initialized = true
			const root = document.documentElement

			on(root, "mouseenter", () => this.onFocus())
			on(root, "mouseleave", () => this.onFocusLost())
			on(document, "visibilitychange", () => (document.hidden ? this.onFocusLost() : undefined))
			document.addEventListener(
				"mouseover",
				() => {
					if (this.activeContextMenus.size > 0) {
						this.prune()
					}
				},
				{ capture: true, passive: true },
			)

			if (root.matches(":hover")) {
				this.onFocus()
			}
		},

		getCustomContextMenu(element: Element) {
			return this.customContextMenus.get(element)
		},

		setCustomContextMenu(element: Element, items: MenuValues) {
			this.init()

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
					this.scheduleUpdate()
				},

				onHoverEnd: () => {
					// Not checking entry.alive, so a killed entry still leaves the menu.
					if (!entry.hoverState) {
						return
					}
					entry.hoverState = false

					this.activeContextMenus.delete(entry)
					this.scheduleUpdate()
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
	}

	return menu
}

/** In a page, where its elements add to the menu; null in the background, which builds the menu. */
export const ContextMenu = __BACKGROUND__ ? null : createPageMenu()

if (__BACKGROUND__) {
	startBackgroundMenu()
}
