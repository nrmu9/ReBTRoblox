import { api } from "@/api"
import { html } from "@/core/html"
import { injectScript } from "@/core/messaging"
import { pageInit, pageSignal } from "@/core/page"
import { observe, watch } from "@/core/watch"
import { btrLocalStorage } from "@/core/storage"
import { waitForRobloxResponse } from "@/feat/robloxResponses"
import { SETTINGS } from "@/feat/settings"
import { keepTrackLabel } from "@/feat/activity/trackMenu"
import { openTracked } from "@/feat/activity/open"
import { addLeaveButtons } from "@/feat/quickRemove"
import { showGroupHiddenGames } from "@/feat/hiddenGames/pages"
import { isId } from "@/core/pageInput"
import { initBulkLeave } from "@/feat/groups/bulkLeave"
import { showCommunityStats } from "@/feat/groups/communityStats"
import { initPendingTab } from "@/feat/groups/pendingTab"
import {
	formatNumber,
	loggedInUserPromise,
	modifyAngularTemplate,
	onPageLoad,
	onPageReset,
	loadPreviewer,
} from "@/pages/common"

// A count Roblox shortened, "13.5M+ Members"; the words after stay as Roblox wrote them.
const ROUNDED_COUNT = /^([\d.,]+[KMB]?\+?)(\s.*)$/i

// Remembered so a page shows exact counts as soon as Roblox draws its rounded ones.
const COUNTS_KEY = "memberCounts"
// Read on first use: every page has this code, and only communities need it.
let savedCounts: Map<string, number> | undefined
const memberCounts = (): Map<string, number> =>
	(savedCounts ??= new Map(
		Object.entries(btrLocalStorage.getItem<Record<string, number>>(COUNTS_KEY) ?? {}),
	))
const countUpdaters = new Set<() => void>()

const learnCounts = (entries: Iterable<[string, unknown]>) => {
	for (const [id, count] of entries) {
		if (typeof count === "number" && Number.isSafeInteger(count)) {
			memberCounts().set(id, count)
		}
	}

	const kept = Object.fromEntries([...memberCounts()].slice(-200))
	btrLocalStorage.setItem(COUNTS_KEY, kept, { expires: Date.now() + 30 * 86400e3 })

	for (const update of countUpdaters) {
		update()
	}
}

/** Only a count in Roblox's rounded form, or one already rewritten, is touched. */
const watchedCounts = new WeakSet<HTMLElement>()
const showExactCount = (element: HTMLElement, groupId: string, signal: AbortSignal) => {
	if (watchedCounts.has(element)) {
		return
	}

	watchedCounts.add(element)

	const apply = () => {
		const count = memberCounts().get(groupId)
		const match = ROUNDED_COUNT.exec(element.textContent?.trim() ?? "")

		if (count === undefined || !match || element.childElementCount !== 0) {
			return
		}

		const text = `${formatNumber(count)}${match[2]}`
		if (element.textContent !== text) {
			element.textContent = text
		}
	}

	observe(element, { characterData: true, childList: true, subtree: true }, apply, { signal })
	countUpdaters.add(apply)
	apply()

	// React can keep the element for the next community's page, which watches it again.
	signal.addEventListener("abort", () => {
		watchedCounts.delete(element)
		countUpdaters.delete(apply)
	})
}

/** Both are answers Roblox asks for anyway, in before it draws the counts. */
const showExactMemberCounts = (groupId: number, signal: AbortSignal) => {
	const url = `https://groups.roblox.com/v1/groups/${groupId}`

	watch("button.radius-circle", (button) => showExactCount(button, String(groupId), signal), { signal })

	watch<HTMLAnchorElement>(
		".groups-list-item",
		(item) => {
			const id = item.getAttribute("href")?.match(/\/communities\/(\d+)/)?.[1]
			const label = item.$find<HTMLElement>(
				".text-body-medium .text-body-medium, span.text-body-medium",
			)

			if (id && label) {
				showExactCount(label, id, signal)
			}
		},
		{ signal },
	)

	waitForRobloxResponse((responseUrl) => responseUrl === url)
		.then((json) => json ?? fetch(url, { credentials: "include" }).then((res) => res.json()))
		.then((group) => learnCounts([[String(groupId), group?.memberCount]]))
		.catch(() => {})

	loggedInUserPromise
		.then(async (userId) => {
			if (userId <= 0) {
				return null
			}

			// Roblox loads your communities for its own list; that answer is read, not asked again.
			const json =
				(await waitForRobloxResponse((url) =>
					url.includes(`groups.roblox.com/v1/users/${userId}/groups/roles`),
				)) ?? (await api.groups.rolesOf({ userId }).then((data) => ({ data })))

			if (Array.isArray(json?.data)) {
				btrLocalStorage.setItem(
					`ownCommunities-${userId}`,
					json.data.map((entry: any) => entry.group.id),
					{ expires: Date.now() + 10 * 60e3 },
				)
			}

			return json
		})
		.then((json) => {
			learnCounts(
				(json?.data ?? []).map(
					(entry: any) => [String(entry.group?.id), entry.group?.memberCount] as [string, unknown],
				),
			)
		})
		.catch(() => {})
}

pageInit.groups = () => {
	if (SETTINGS.get("general.hoverPreview")) {
		loadPreviewer().then(({ HoverPreview }) => {
			HoverPreview.register(".item-card", ".item-card-thumb-container")
		})
	}

	if (SETTINGS.get("general.quickRemove")) {
		void loggedInUserPromise.then((userId) => userId > 0 && addLeaveButtons(userId))
	}

	// Roblox's own header and list, so they don't depend on the master switch.
	if (SETTINGS.get("groups.pendingTab")) {
		initPendingTab()
	}

	if (SETTINGS.get("groups.bulkLeave")) {
		void loggedInUserPromise.then((userId) => userId > 0 && initBulkLeave(userId))
	}

	if (SETTINGS.get("groups.communityStats")) {
		let stats: AbortController | null = null

		onPageLoad((groupIdString: string) => {
			const groupId = Number(groupIdString)
			stats?.abort()
			stats = new AbortController()

			if (isId(groupId)) {
				showCommunityStats(groupId, stats.signal)
			}
		})

		onPageReset(() => stats?.abort())
	}

	if (!SETTINGS.get("groups.enabled")) {
		return
	}

	onPageLoad((groupIdString: string) => {
		const groupId = Number.parseInt(groupIdString, 10)

		if (!Number.isSafeInteger(groupId)) {
			return
		}

		// Other menus look the same, so only one opened just after the header's button was pressed.
		let pressed = 0
		const signal = pageSignal()

		document.addEventListener(
			"click",
			(ev) => {
				if (
					(ev.target as Element).closest?.(
						// The button, or its narrow window copy.
						".group-profile-header .contextual-menu-actions-btn, .group-profile-header .actions-container .MuiIconButton-root",
					)
				) {
					pressed = Date.now()
				}
			},
			{ capture: true, signal },
		)

		// Watched by entry, as the list can be drawn before its entries are.
		watch(
			".MuiMenu-list > li:not(.btr-track-menu-item)",
			(template) => {
				const list = template.parentElement!

				if (Date.now() - pressed > 5000) {
					return
				}

				let item = list.$find<HTMLElement>(":scope > .btr-track-menu-item")

				if (!item) {
					// Roblox's own entries' look, without their ripple.
					item = document.createElement("li")
					item.className = `${template.className} btr-track-menu-item`
					item.setAttribute("role", "menuitem")
					item.tabIndex = -1
					keepTrackLabel(item, "group", groupId)

					item.$on("click", () => {
						list.closest(".MuiPopover-root")
							?.querySelector<HTMLElement>(".MuiBackdrop-root")
							?.click()
						// The page title is the name followed by - Roblox.
						openTracked(
							"group",
							groupId,
							document.title.replace(/ - Roblox$/, "") || `Community ${groupId}`,
						)
					})
				}

				// Last, after any entries drawn later.
				list.append(item)
			},
			{ signal },
		)
	})

	if (SETTINGS.get("groups.exactCounts")) {
		onPageLoad((groupIdString: string) => {
			const groupId = Number.parseInt(groupIdString, 10)

			if (Number.isSafeInteger(groupId)) {
				showExactMemberCounts(groupId, pageSignal())
			}
		})
	}

	if (SETTINGS.get("groups.hiddenGames")) {
		let hiddenGames: AbortController | null = null

		onPageLoad((groupIdString: string) => {
			const groupId = Number(groupIdString)
			hiddenGames?.abort()
			hiddenGames = new AbortController()

			if (isId(groupId)) {
				showGroupHiddenGames(groupId, hiddenGames.signal)
			}
		})

		onPageReset(() => hiddenGames?.abort())
	}

	if (SETTINGS.get("groups.modifyLayout")) {
		injectScript.call("groupsModifyLayout")

		modifyAngularTemplate(["group-base", "group-about"], (baseTemplate, aboutTemplate) => {
			const tabs = baseTemplate.$req(".rbx-tabs-horizontal")

			// Announcements go above the tabs; events, the shout and the wall stay in About.
			const announcements = aboutTemplate.$find("#group-announcements")
			if (announcements) {
				announcements.removeAttribute("ng-switch-when")
				tabs.before(announcements)
			}

			const games = aboutTemplate.$find("group-games")
			if (games) {
				games.setAttribute("ng-show", `!btrCustomTab.name`)
			}

			const payouts = aboutTemplate.$find("group-payouts")
			if (payouts) {
				payouts.setAttribute("layout", "layout")
				payouts.setAttribute("ng-show", `btrCustomTab.name === "payouts"`)
			}

			// Community posts go below the tabs, on every tab but Posts itself.
			const discovery = aboutTemplate.$find("group-forums-discovery")
			if (discovery) {
				discovery.removeAttribute("ng-switch-when")
				discovery.setAttribute("ng-show", "layout.activeTab !== groupDetailsConstants.tabs.forums")
				tabs.parentElement!.append(discovery)
			}
		})

		// The "more" link is found when the pill is clicked, as Roblox can draw it again.
		watch<HTMLElement>(".profile-insights-container", (insights) => {
			const header = insights.closest(".group-profile-header")
			if (!header || insights.$find(".btr-more-pill")) {
				return
			}

			const pill = html<HTMLButtonElement>`<button
				type="button"
				class="flex items-center bg-surface-300 radius-circle text-caption-medium padding-x-medium padding-y-xsmall cursor-pointer profile-insight-pill-button btr-more-pill"
			>
				More
			</button>`

			pill.$on("click", (ev: Event) => {
				ev.preventDefault()
				ev.stopPropagation()
				header.$find<HTMLElement>(".description-more-btn")?.click()
			})

			insights.append(pill)
		})

		modifyAngularTemplate("group-tab", (template) => {
			const tab = template.$req(".rbx-tab")

			tab.setAttribute("btr-custom-tab", "btrCustomTab")
			tab.setAttribute(
				"ng-class",
				tab
					.getAttribute("ng-class")!
					.replace(
						/activeTab === tab/,
						"activeTab.state === tab.state && btrCustomTab.name == tab.btrCustomTab",
					),
			)
			tab.setAttribute("ng-click", "btrCustomTab.name = tab.btrCustomTab")

			// it only supports up to 5 tabs by default, so just hardcode width
			tab.setAttribute("style", "width: calc(100% / {{numTabs}});")
		})
	}

	onPageReset(() => {
		document.body?.classList.remove("btr-redesign")
	})

	onPageLoad(() => {
		// The class half is reversible; the template rewriting above still needs a reload.
		const applyLayoutClass = () => {
			document.body?.classList.toggle("btr-redesign", SETTINGS.get("groups.modifyLayout"))
		}

		document.$watch("body", applyLayoutClass)
		SETTINGS.onChange("groups.modifyLayout", applyLayoutClass)
	})
}
