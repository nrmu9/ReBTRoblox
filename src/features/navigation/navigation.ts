import { watch } from "@/dom/watch"
import type { BlogPost } from "@/platform/messages"
import { dateSince } from "@/util/date"
import { html } from "@/dom/html"
import { expectFound } from "@/dev/health"
import { backgroundScript, injectScript } from "@/platform/messaging"
import { SETTINGS } from "@/platform/settings"
import { SHARED_DATA } from "@/platform/sharedData"
import { loggedInUser, loggedInUserPromise } from "@/runtime/user"
import { defineFeature } from "@/runtime/define"
import { find, findAll, req } from "@/dom/query"
import { heldSpace, keepSpace } from "@/dom/holdSpace"
import { initNavOrder } from "@/features/navigation/navOrder"
import { isNewShell } from "@/dom/hydration"
import { on } from "@/dom/events"

interface NavigationElementInfo {
	label?: string
	/** Watched for, so it survives Roblox re-rendering. */
	selector?: string
	/** Replacement markup, cloned over the matched node. */
	html?: HTMLElement
	enabled?: boolean
	settings?: Record<string, NavigationInfo>
	class?: string
	update?: ((node: HTMLElement) => void) | null
	nodeAdded?: (node: HTMLElement) => void
	init?: () => void
	/** Set on a setting by the element it belongs to. */
	nodeSelector?: string
	parent?: NavigationElement
}

/** What register is given; its methods see the registered element as `this`. */
type NavigationInfo = NavigationElementInfo & ThisType<NavigationElement>

/** Settings are registered as elements too, which is why a parent link lives here. */
export interface NavigationElement extends NavigationElementInfo {
	name: string
	nodeSelector: string
	class: string
	enabled: boolean
	settings: Record<string, NavigationElement>
	enabledByDefault: boolean
	isDefault: boolean
	addNode: (node: HTMLElement) => void
	updateNode: (node: HTMLElement) => void
	updateAll: () => void
	setEnabled: (enabled?: boolean) => void
	saveState: () => void
}

/** A saved state, as true/false in older versions. */
type ElementState = boolean | { enabled?: unknown } | undefined

export const Navigation = {
	elements: {} as Record<string, NavigationElement>,

	getElementStates() {
		const data = SETTINGS.get("navigation.elements")
		let elements: Record<string, ElementState> = {}

		try {
			elements = JSON.parse(data || "[]")
		} catch (ex) {
			console.error(ex)
		}

		return Array.isArray(elements) ? {} : elements
	},

	register(name: string, elementInfo: NavigationInfo) {
		const enabledByDefault = elementInfo.enabled !== false

		const element: NavigationElement = (this.elements[name] = {
			nodeSelector: `.btr-nav-node-${name}`,
			class: name,

			update(node: HTMLElement) {
				node.style.display = this.enabled ? "" : "none"
			},

			...elementInfo,
			settings: {},
			name: name,

			enabledByDefault: enabledByDefault,
			enabled: enabledByDefault,
			isDefault: true,

			saveState() {
				const states = Navigation.getElementStates()
				const prevState = states[this.name]
				let state: { enabled?: boolean } | undefined

				if (!this.isDefault) {
					if (!state) {
						state = {}
					}
					state.enabled = this.enabled
				}

				if (JSON.stringify(prevState) !== JSON.stringify(state)) {
					states[this.name] = state
					SETTINGS.set("navigation.elements", JSON.stringify(states))
				}
			},

			setEnabled(enabled: boolean | undefined) {
				if (typeof enabled === "boolean") {
					this.enabled = enabled
					// Toggled back to the default counts as untouched, so no reset is offered.
					this.isDefault = enabled === this.enabledByDefault
				} else {
					this.enabled = this.enabledByDefault
					this.isDefault = true
				}

				this.saveState()
				this.updateAll()
			},

			updateAll() {
				for (const node of findAll<HTMLElement>(document, this.nodeSelector)) {
					this.updateNode(node)
					this.update?.(node)
				}
			},

			updateNode(node: HTMLElement) {
				let className = this.class
				let enabled = this.enabled

				if (className[0] === "!") {
					className = className.slice(1)
					enabled = !enabled
				}

				node.classList.toggle(`btr-nav-${className}`, enabled)
			},

			addNode(node: HTMLElement) {
				node.classList.add(this.nodeSelector.slice(1))

				this.updateNode(node)
				this.nodeAdded?.(node)
				this.update?.(node)

				for (const setting of Object.values(this.settings)) {
					if (setting.nodeSelector === this.nodeSelector) {
						setting.addNode?.(node)
					}
				}
			},
		})

		if (element.parent) {
			let settingName = element.name

			if (settingName.startsWith(`${element.parent.name}_`)) {
				settingName = settingName.slice(element.parent.name.length + 1)
			}

			;(element.parent.settings ??= {})[settingName] = element
		}

		if (elementInfo.settings) {
			for (const [name, setting] of Object.entries(elementInfo.settings)) {
				setting.nodeSelector = element.nodeSelector
				setting.parent = element
				setting.class ??= name
				setting.update ??= null
				Navigation.register(`${element.name}_${name}`, setting)
			}
		}

		let state = this.getElementStates()[element.name]
		if (typeof state === "boolean") {
			state = { enabled: state }
		}

		if (typeof state?.enabled === "boolean") {
			element.enabled = state.enabled
			element.isDefault = false
		}

		if (SETTINGS.get("navigation.enabled") && location.host !== "create.roblox.com") {
			const attach = async () => {
				if (name !== "header_home" && name !== "header_robux") {
					await loggedInUserPromise
					if (loggedInUser === -1) {
						return
					}
				}

				// Every match: react replaces nav nodes, a sidebar anchor whenever its badge changes.
				if (element.selector) {
					watch<HTMLElement>(element.selector, (node) => {
						if (element.html) {
							const newNode = element.html.cloneNode(true) as HTMLElement
							node.replaceWith(newNode)
							node = newNode
						}

						element.addNode(node)
					})
				}

				try {
					element.init?.()
				} catch (ex) {
					console.error(ex)
				}
			}

			void attach()
		}

		return element
	},

	followChanges() {
		SETTINGS.onChange("navigation.elements", () => {
			const states = Navigation.getElementStates()

			for (const element of Object.values(Navigation.elements) as NavigationElement[]) {
				let state = states[element.name]

				if (typeof state === "boolean") {
					state = { enabled: state }
				}

				const enabled = typeof state?.enabled === "boolean" ? state.enabled : element.enabledByDefault

				if (enabled !== element.enabled) {
					element.enabled = enabled
					element.isDefault = enabled === element.enabledByDefault
					element.updateAll()
				}
			}
		})
	},

	init() {
		this.followChanges()

		// Always on (even when logged out)

		Navigation.register("header_home", {
			label: "Show Home",

			init() {
				// Any header: on a page react takes over from the server's HTML, it renders it again.
				watch<HTMLElement>("#header ul.rbx-navbar", (navbar) => {
					const button = html`<li class=cursor-pointer style="order:-1"><a class="font-header-2 nav-menu-title text-header" href=/home>Home</a></li>`
					navbar.append(button)
					this.addNode(button)
				})
			},
		})

		Navigation.register("header_robux", {
			label: "Show Robux",
			enabled: false,

			init() {
				watch<HTMLElement>("#header ul.rbx-navbar", (navbar) => {
					// Its item, which in the new shell is not the link's own parent.
					const robuxBtn =
						find(
							navbar,
							`.rbx-navbar a[href^="/robux"], .rbx-navbar a[href^="/upgrades/robux"]`,
						)?.closest<HTMLElement>(".rbx-navbar > li") ||
						find(navbar, `#navigation-robux-container, #navigation-robux-mobile-container`)

					if (robuxBtn) {
						this.addNode(robuxBtn)
					}
				})
			},
		})

		Navigation.register("header_agebracket", {
			label: "Show Age Bracket",
			selector: ".age-bracket-label",
			enabled: false,
		})

		Navigation.register("header_notifications", {
			label: "Show Notifications",
			selector: "#navbar-stream",
			enabled: true,
		})

		const FRIENDS_LINK = `nav a[href*="/users/friends"]`
		const MESSAGES_LINK = `nav a[href*="/my/messages"]`
		// Roblox's badge before and after it turned into the smaller blue one.
		const NOTIF_BADGE = ".foundation-web-status-indicator, .foundation-web-badge"

		const mirrorNavItem = (node: HTMLElement, linkSelector: string): void => {
			const orig = find<HTMLAnchorElement>(document, linkSelector)
			const origNotif = orig && find(orig, NOTIF_BADGE)

			const notif = req(node, ".btr-nav-notif")
			const link = req<HTMLAnchorElement>(node, "a")

			if (orig) {
				link.href = orig.href
			}
			notif.textContent = origNotif?.textContent?.trim() ?? ""
			notif.style.display = origNotif ? "" : "none"
		}

		/** React replaces the menu anchor when its badge count arrives, so an ancestor is watched. */
		const observedNavSources = new Map<string, Node>()

		const observeNavSource = (node: HTMLElement, elementName: string): void => {
			const update = () => Navigation.elements[elementName]?.updateAll()
			const root = node.closest(".left-nav") ?? node.parentElement ?? node

			// Each replaced anchor comes through here again; one observer per root is enough.
			if (observedNavSources.get(elementName) === root) {
				update()
				return
			}

			observedNavSources.set(elementName, root)

			new MutationObserver(update).observe(root, {
				childList: true,
				subtree: true,
				characterData: true,
				attributeFilter: ["href"],
			})

			update()
		}

		/** If a Roblox rename leaves an icon without its mask, the item falls back to our own. */
		const NAV_BUTTON_CLASS = "btn-navigation-nav-settings-md"
		const navIconClass = (name: string) =>
			`btr-nav-icon grow-0 shrink-0 basis-auto icon icon-regular-${name} size-[var(--icon-size-xlarge)] [vertical-align:middle]`

		const checkNavIcon = (node: HTMLElement, fallbackClass: string): void => {
			const check = () => {
				const icon = find<HTMLElement>(node, ".btr-nav-icon")
				if (!icon?.isConnected) {
					return
				}

				const style = getComputedStyle(icon)
				const mask = style.maskImage || style.getPropertyValue("-webkit-mask-image")

				if (!mask || mask === "none") {
					icon.className = `btr-nav-icon ${fallbackClass}`
				}
			}

			if (document.readyState === "complete") {
				check()
			} else {
				window.addEventListener("load", check, { once: true })
			}
		}

		Navigation.register("header_friends", {
			label: "Show Friends",

			settings: {
				show_notifs: { label: "Show Requests", enabled: true, class: "!hide_notifs" },
			},

			selector: "#btr-placeholder-friends",
			html: html` <li id="btr-navbar-friends" class="navbar-icon-item">
				<a class="${NAV_BUTTON_CLASS}" href="/users/friends" aria-label="Friends">
					<span class="${navIconClass("two-people")}" aria-hidden="true"></span>
					<span class="btr-nav-notif" style="display:none;"></span>
				</a>
			</li>`,

			update(node: HTMLElement) {
				node.style.display = this.enabled ? "" : "none"
				if (!this.enabled) {
					return
				}

				mirrorNavItem(node, FRIENDS_LINK)
			},

			nodeAdded(node: HTMLElement) {
				checkNavIcon(node, "icon-nav-friend-btr")
			},
		})

		Navigation.register("header_messages", {
			label: "Show Messages",

			settings: {
				show_notifs: { label: "Show Unread", enabled: true, class: "!hide_notifs" },
			},

			selector: "#btr-placeholder-messages",
			html: html` <li id="btr-navbar-messages" class="navbar-icon-item">
				<a class="${NAV_BUTTON_CLASS}" href="/my/messages" aria-label="Messages">
					<span class="${navIconClass("speech-bubble-align-center")}" aria-hidden="true"></span>
					<span class="btr-nav-notif" style="display:none;"></span>
				</a>
			</li>`,

			update(node: HTMLElement) {
				node.style.display = this.enabled ? "" : "none"
				if (!this.enabled) {
					return
				}

				mirrorNavItem(node, MESSAGES_LINK)
			},

			nodeAdded(node: HTMLElement) {
				checkNavIcon(node, "icon-nav-message-btr")
			},
		})

		// Hidden by a rule keyed on a class here, not the node: react can recreate the node.
		Navigation.register("sidebar_referral", {
			label: "Show Plus Referral Banner",
			enabled: false,

			init() {
				this.addNode(document.documentElement)
			},

			update() {},
		})

		// Roblox's sidebar items carry no ids or keys, so they are found by where they point.
		const SIDEBAR_ITEM = ".left-nav nav li"
		// Links on this site are absolute in the old shell, and just the path in the new one.
		const sidebarLink = (path: string) =>
			path.startsWith("roblox.com/")
				? `${SIDEBAR_ITEM} > a:is([href*="${path}"], [href="${path.slice(10)}"])`
				: `${SIDEBAR_ITEM} > a[href*="${path}"]`

		// A server-rendered sidebar shows long before it can be changed, so CSS does it until then.
		const root = document.documentElement
		const attached = SETTINGS.get("navigation.enabled") && location.host !== "create.roblox.com"
		let signedOut = false

		const hideEarly = (name: string) => {
			root.classList.toggle(
				`btr-hide-${name}`,
				attached && !signedOut && !Navigation.elements[name]?.enabled,
			)
		}

		/** Keeps the place of an item that can only be added later. */
		const holdSidebarItem = (name: string) => {
			root.classList.toggle(
				`btr-hold-${name}`,
				attached && !signedOut && !!Navigation.elements[name]?.enabled,
			)
		}

		const hideSidebarItem = (name: string, label: string, selector: string, enabled = true) => {
			Navigation.register(name, {
				label,
				selector,
				enabled,

				update(node: HTMLElement) {
					hideEarly(name)
					;(node.parentElement ?? node).style.display = this.enabled ? "" : "none"
				},
			})
		}

		/** React can render the list again without the copy, so it goes back in each time. */
		const addSidebarItem = (
			element: NavigationElement,
			after: string,
			make: (anchor: HTMLAnchorElement) => HTMLElement,
		) => {
			const nodeClass = element.nodeSelector.slice(1)

			watch<HTMLAnchorElement>(after, (anchor) => {
				const item = anchor.parentElement

				if (!item || item.nextElementSibling?.classList.contains(nodeClass)) {
					return
				}

				const node = make(anchor)
				item.after(node)
				element.addNode(node)
			})
		}

		const copySidebarLink = (anchor: HTMLAnchorElement, href: string, text: string, icon: string) => {
			const item = html`<li></li>`
			const link = anchor.cloneNode(true) as HTMLAnchorElement

			link.href = href
			// Roblox marks the page you are on with this; the copy is a page of its own.
			link.classList.toggle("bg-shift-200", location.pathname.toLowerCase().startsWith(href))
			const label = expectFound("a sidebar link's label", find(link, ".text-truncate-end"))
			if (label) {
				label.textContent = text
			}

			const iconNode = find(link, "[data-testid=foundation-web-icon]")
			if (iconNode) {
				iconNode.className = iconNode.className.replace(
					/\bicon-regular-[\w-]+/,
					`icon-regular-${icon}`,
				)
			}

			item.append(link)
			return item
		}

		hideSidebarItem("sidebar_home", "Show Home", sidebarLink("roblox.com/home"), false)
		hideSidebarItem("sidebar_trade", "Show Trade", sidebarLink("/trades"))
		// The link itself, not the Subscribe card below the list, which links to the same page.
		hideSidebarItem(
			"sidebar_plus",
			"Show Roblox Plus",
			`${SIDEBAR_ITEM} > a[href$="/plus"]:has(> .text-truncate-end)`,
		)
		hideSidebarItem(
			"sidebar_shop",
			"Show Official Store",
			`${SIDEBAR_ITEM} > button:has(.icon-regular-building-store)`,
		)
		hideSidebarItem("sidebar_giftcards", "Show Gift Cards", sidebarLink("/giftcards"))

		// Copied from the Inventory link, which carries no count.
		Navigation.register("sidebar_activity", {
			label: "Show Activity",
			enabled: false,

			init() {
				addSidebarItem(this, sidebarLink("/inventory"), (anchor) => {
					const item = copySidebarLink(anchor, "#activity", "Activity", "btr-activity")

					on(req(item, "a"), "click", (ev: Event) => {
						ev.preventDefault()
						void import("@/features/activity/panel").then(({ openActivityPanel }) =>
							openActivityPanel(loggedInUser > 0 ? loggedInUser : null),
						)
					})

					return item
				})
			},
		})

		Navigation.register("sidebar_messages", {
			label: "Show Messages",

			settings: {
				show_notifs: { label: "Show Unread", enabled: true, class: "!hide_notifs" },
			},

			selector: MESSAGES_LINK,
			enabled: true,

			update(node: HTMLElement) {
				hideEarly("sidebar_messages")
				;(node.parentElement ?? node).style.display = this.enabled ? "" : "none"
			},

			nodeAdded(node: HTMLElement) {
				observeNavSource(node, "header_messages")
			},
		})

		Navigation.register("sidebar_friends", {
			label: "Show Friends",

			settings: {
				show_notifs: { label: "Show Requests", enabled: true, class: "!hide_notifs" },
			},

			selector: FRIENDS_LINK,
			enabled: true,

			update(node: HTMLElement) {
				hideEarly("sidebar_friends")
				;(node.parentElement ?? node).style.display = this.enabled ? "" : "none"
			},

			nodeAdded(node: HTMLElement) {
				observeNavSource(node, "header_friends")
			},
		})

		Navigation.register("sidebar_money", {
			label: "Show Transactions",
			enabled: false,

			init() {
				addSidebarItem(this, sidebarLink("/trades"), (anchor) =>
					copySidebarLink(anchor, "/transactions", "Transactions", "wallet"),
				)
			},
		})

		Navigation.register("sidebar_blogfeed", {
			label: "Show Blog Feed",

			init() {
				addSidebarItem(
					this,
					sidebarLink("blog.roblox.com"),
					() => html`<li id="btr-blogfeed-container"><div id="btr-blogfeed"></div></li>`,
				)
			},

			update(node: HTMLElement) {
				node.style.display = this.enabled ? "" : "none"

				if (this.enabled && !node.dataset["btrLoaded"]) {
					node.dataset["btrLoaded"] = "true"

					const blogfeed = req(node, "#btr-blogfeed")
					const parser = new DOMParser()

					const updateBlogFeed = (blogFeedData: BlogPost[]) => {
						blogfeed.replaceChildren()

						for (const item of blogFeedData) {
							blogfeed.append(
								html` <a class="btr-feed" href="${item.url}">
									<div class="btr-feedtitle">
										${item.title.trim() + " "}
										<span class="btr-feeddate">(${dateSince(item.date)})</span>
									</div>
									<div class="btr-feeddesc">
										${parser
											.parseFromString(item.desc, "text/html")
											.documentElement.textContent.replace(/\s+/g, " ")
											.trim()
											.slice(0, 220)}
									</div>
								</a>`,
							)
						}

						keepSpace("blogfeed", blogfeed.offsetHeight)
					}

					backgroundScript.send("requestBlogFeed", (posts) => posts && updateBlogFeed(posts))

					const shared = SHARED_DATA.get("blogfeed")
					if (shared) {
						updateBlogFeed(shared)
					}
				}
			},
		})

		const HIDEABLE = ["home", "trade", "plus", "shop", "giftcards", "messages", "friends"]

		const markEarly = () => {
			HIDEABLE.forEach((name) => hideEarly(`sidebar_${name}`))
			;["activity", "money", "blogfeed"].forEach((name) => holdSidebarItem(`sidebar_${name}`))
		}

		markEarly()

		if (heldSpace("blogfeed")) {
			// With the list's gap, less the feed's own margin.
			root.style.setProperty("--btr-blogfeed-space", `${heldSpace("blogfeed") + 5}px`)
		}

		void loggedInUserPromise.then((userId) => {
			if (userId === -1) {
				signedOut = true
				markEarly()
			}
		})

		if (attached) {
			injectScript.call("navigation")
			initNavOrder()

			// The new shell keeps its react from the page script, so these go in directly.
			watch<HTMLElement>("#header ul.navbar-right", (list) => {
				if (!isNewShell()) {
					return
				}

				const place = () => {
					const robux = list.querySelector(":scope > #navbar-robux, :scope > #navbar-settings")

					for (const name of ["friends", "messages"]) {
						if (
							list.querySelector(
								`:scope > #btr-navbar-${name}, :scope > #btr-placeholder-${name}`,
							)
						) {
							continue
						}

						const placeholder = html`<div style="display:none"></div>`
						placeholder.id = `btr-placeholder-${name}`

						// Before the robux, with friends before messages.
						const at =
							(name === "friends" &&
								list.querySelector(
									":scope > #btr-navbar-messages, :scope > #btr-placeholder-messages",
								)) ||
							robux

						if (at) {
							at.before(placeholder)
						} else {
							list.append(placeholder)
						}
					}
				}

				place()

				// React can drop what it did not render while it settles, so it goes back in.
				new MutationObserver(place).observe(list, { childList: true })
			})
		}
	},
}

// Registered on every site, as the settings panel lists the elements; create's never attach.
export const navigationFeature = defineFeature({
	id: "navigation",
	pages: "www",
	live: false,
	run: () => Navigation.init(),
})

export const createNavigationFeature = defineFeature({
	id: "createNavigation",
	pages: "create",
	live: false,
	run: () => Navigation.init(),
})
