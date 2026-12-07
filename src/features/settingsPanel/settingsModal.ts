import { listen } from "@/dom/btrEvents"
import { defineFeature } from "@/runtime/define"
import { loggedInUser } from "@/runtime/user"
import { watch } from "@/dom/watch"
import { SETTINGS } from "@/platform/settings"
import type { SettingsModalState } from "@/features/settingsPanel/state"
import { find, findAll } from "@/dom/query"
import { on } from "@/dom/events"
import { openActivityPanel } from "@/features/activity/open"
import { panelStyles } from "@/features/settingsPanel/styles"

// The panel is a lot of code, so it is loaded once opened rather than on every page.

let panel: SettingsModalState | null = null

const loadPanel = () =>
	Promise.all([import("@/features/settingsPanel/modal"), panelStyles()]).then(([module]) => {
		panel = module.SettingsPanel
		panel.enabled = true
		return panel
	})

export const SettingsModal = {
	enabled: false,

	toggle(force?: boolean) {
		void loadPanel().then((loaded) => loaded["toggle"](force))
	},

	enable() {
		this.enabled = true
		on(document, "click", ".btr-settings-toggle", () => this.toggle())

		// Opens on a given page, for links elsewhere such as Home's hidden rows.
		listen("btr-open-settings", (page) => {
			void loadPanel().then((loaded) => {
				loaded["toggle"](true)
				loaded["switchContent"](page ?? "general")
			})
		})

		// we only want to remember settings visibility when navigating same-origin or through history
		if (
			sessionStorage.getItem("btr-settings-open") &&
			(performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined)
				?.type === "navigate"
		) {
			let sameOrigin = false

			try {
				sameOrigin = new URL(document.referrer).host === location.host
			} catch (ex) {}

			if (!sameOrigin) {
				sessionStorage.removeItem("btr-settings-open")
			}
		}

		try {
			const url = new URL(window.location.href)

			if (url.searchParams.get("btr_settings_open")) {
				sessionStorage.setItem("btr-settings-open", "true")

				url.searchParams.delete("btr_settings_open")
				window.history.replaceState(null, "", url.toString())
			}
		} catch (ex) {}

		if (sessionStorage.getItem("btr-settings-open")) {
			this.toggle(true)
		}
	},

	/** Only the open panel shows experiments, so there is nothing to update before it loads. */
	robloxExperimentsChanged() {
		panel?.["robloxExperimentsChanged"]()
	},
}

/** Found by the link, not its translated label: react renders the menu on demand. */
export const watchSettingsMenu = (settingsLink: string, openActivity?: () => void): void => {
	// Watched by the link, since a :has() watch re-queries the whole page on every change.
	watch<HTMLElement>(`.foundation-web-menu ${settingsLink}`, (link) => {
		const menu = link.closest<HTMLElement>(".foundation-web-menu")

		if (!menu || find(menu, ".btr-settings-toggle")) {
			return
		}

		// Closed a tick later, as a detached item would no longer reach the toggle handler.
		const closeMenu = () =>
			setTimeout(() => {
				menu.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
			})

		const copyOfLink = (text: string, className: string) => {
			const item = link.cloneNode(true) as HTMLElement
			item.removeAttribute("href")
			item.classList.add(className)

			const title =
				find(item, ".foundation-web-menu-item-title") ??
				findAll(item, "span, div").findLast(
					(node) => !node.children.length && node.textContent?.trim(),
				)

			if (title) {
				title.textContent = text
			}

			on(item, "click", closeMenu)
			return item
		}

		const item = copyOfLink("BTR Settings", "btr-settings-toggle")
		link.after(item)

		if (openActivity && SETTINGS.get("navigation.activityMenu")) {
			const activity = copyOfLink("Activity", "btr-activity-menu-item")
			on(activity, "click", openActivity)
			item.after(activity)
		}
	})
}

export const settingsModalFeature = defineFeature({
	id: "settingsModal",
	pages: "www",
	live: false,
	run: () => SettingsModal.enable(),
})

export const createSettingsModalFeature = defineFeature({
	id: "createSettingsModal",
	pages: "create",
	live: false,
	run: () => SettingsModal.enable(),
})

/** BTR Settings, and Activity, in Roblox's settings menu. */
export const settingsMenuFeature = defineFeature({
	id: "settingsMenu",
	pages: "www",
	live: false,
	run() {
		watchSettingsMenu(`a[role=menuitem][href*="/my/account"]`, () => {
			openActivityPanel(loggedInUser > 0 ? loggedInUser : null)
		})
	},
})

// Reachable even with the create features off.
export const createSettingsMenuFeature = defineFeature({
	id: "createSettingsMenu",
	pages: "create",
	live: false,
	run: () => watchSettingsMenu(`a[role=menuitem][href^="/settings"]`),
})
