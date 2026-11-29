// The content script. It runs at document_start, after entries/content.ts has
// checked the document (dev/build.js makes it a classic script that only runs
// once that check passes), so every hook is in before Roblox first paints.
//
// Import order matters: the $ extensions install first, then the feature
// modules register themselves on import, and each page's module puts its code
// in pageInit. All of it is here from the start, on every page, as fetching a
// page's code once the page was known arrived after Roblox had painted.

import { installExtensions } from "@/core/extend"
import { installRateLimit } from "@/core/rateLimit"
import { startErrorLog } from "@/feat/errorLog"
import { IS_CHROME, IS_DEV_MODE } from "@/core/env"
import { html } from "@/core/html"
import { backgroundScript, injectScript } from "@/core/messaging"
import { currentPage, getCurrentPage, pageInit, pageReset, setCurrentPage, updatePageCSS } from "@/core/page"
import { query } from "@/core/query"

import { SETTINGS } from "@/feat/settings"
import { SHARED_DATA } from "@/feat/sharedData"
import { RobuxToCash } from "@/feat/robuxToCash"
import { SettingsModal } from "@/feat/settingsModal"
import { startRateLimitNotice } from "@/feat/rateLimitNotice"

import "@/feat/fastSearch"
import "@/feat/navigation"
import "@/feat/contextMenu"
import "@/feat/loadFeature"

import "@/pages/common"
import "@/pages/create"
import { pageLoad } from "@/pages/common"
import "@/pages/avatar"
import "@/pages/catalog"
import "@/pages/createDashboard"
import "@/pages/createStore"
import "@/pages/friends"
import "@/pages/gameDetails"
import "@/pages/groupAdmin"
import "@/pages/groups"
import "@/pages/home"
import "@/pages/inventory"
import "@/pages/itemDetails"
import "@/pages/messages"
import "@/pages/money"
import "@/pages/profile"

installExtensions()
installRateLimit()
startErrorLog("content")

// The background page reaches these through chrome.scripting.executeScript,
// which cannot see module scope.
window.ReBTRoblox = Object.assign(window.ReBTRoblox ?? {}, { SETTINGS, SettingsModal })

// __DEV__ drops it, and the module it imports, from a release build.
if (__DEV__ && IS_DEV_MODE) {
	void import("@/dev/probe").then(({ startDevProbe }) => startDevProbe())
}

// The loader has already verified the document and set btr-loaded.
document.documentElement.setAttribute("btr-loaded", "true")

SETTINGS.load(() => {
	startRateLimitNotice()

	injectScript.init(SETTINGS.serializeForPage(), IS_DEV_MODE, RobuxToCash.getSelectedOption())

	// Keep the page world in step. Hooks there read their settings per call, so
	// this is what lets them change without a reload.
	SETTINGS.onChange(() =>
		injectScript.send("updateSettings", SETTINGS.serializeForPage(), RobuxToCash.getSelectedOption()),
	)

	const initialized: Record<string, boolean> = {}

	const onPageChanged = () => {
		if (currentPage) {
			if (pageReset[currentPage.name]) {
				for (const fn of pageReset[currentPage.name]) {
					try {
						fn.apply(null, currentPage.matches)
					} catch (ex) {
						console.error(ex)
					}
				}
			}
		}

		setCurrentPage(getCurrentPage())

		updatePageCSS()

		if (!initialized.common) {
			initialized.common = true

			if (location.host === "create.roblox.com") {
				try {
					pageInit.create()
				} catch (ex) {
					console.error(ex)
				}
			} else {
				try {
					pageInit.www()
				} catch (ex) {
					console.error(ex)
				}
			}
		}

		if (currentPage) {
			const page = currentPage
			if (!initialized[page.name]) {
				initialized[page.name] = true

				if (pageInit[page.name]) {
					try {
						pageInit[page.name]()
					} catch (ex) {
						console.error(ex)
					}
				}
			}

			if (pageLoad[page.name]) {
				for (const fn of pageLoad[page.name]) {
					try {
						fn.apply(null, page.matches)
					} catch (ex) {
						console.error(ex)
					}
				}
			}
		}
	}

	injectScript.listen("onPageChanged", onPageChanged)
	onPageChanged()

	if (location.host !== "create.roblox.com") {
		document.$watch("#content", (content: HTMLElement) => {
			const marker = html`<div id="btr-detect-content" style="display:none"></div>`
			content.append(marker)

			new MutationObserver(() => {
				if (!marker.parentNode) {
					content.append(marker)
					onPageChanged()
				}
			}).observe(content, { childList: true })
		})
	}

	SETTINGS.onChange("general.theme", () => updatePageCSS())
})

SHARED_DATA.init()

backgroundScript.send("checkPermissions", (hasPermissions?: boolean) => {
	// No answer says nothing about permissions, so only a no shows the banner.
	if (hasPermissions === false) {
		const oldBanner = query("#btr-permission-banner")
		if (oldBanner) {
			oldBanner.remove()
		}

		const alert = html` <div
			id="btr-permission-banner"
			style="position:fixed;width:100%;height:24px;left:0;top:40px;background:red;color:white;cursor:pointer;z-index:100000;text-align:center;user-select:none;"
		>
			ReBTRoblox needs some permissions to work properly. Click here or click the extension button to
			fix the issue.
		</div>`

		document.$watch(">body").$then((body) => body.append(alert))

		if (IS_CHROME) {
			alert.$on("click", () => {
				backgroundScript.send("requestPermissions", (wasGranted: boolean) => {
					if (wasGranted) {
						location.assign(location.pathname)
					}
				})
			})
		} else {
			alert.textContent = `ReBTRoblox needs some permissions to work properly. Click the extension button to fix the issue.`
			alert.style.cursor = ""
		}
	}
})
