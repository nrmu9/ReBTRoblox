// Import order matters: feature and page modules register themselves on import.

import { installExtensions } from "@/core/extend"
import { installRateLimit } from "@/core/rateLimit"
import { startErrorLog } from "@/feat/errorLog"
import { IS_CHROME, IS_DEV_MODE } from "@/core/env"
import { html } from "@/core/html"
import { backgroundScript, injectScript } from "@/core/messaging"
import {
	currentPage,
	getCurrentPage,
	pageInit,
	pageLoad,
	pageReset,
	resetPageSignal,
	setCurrentPage,
	updatePageCSS,
} from "@/core/page"
import { query } from "@/core/query"
import { watchCreateSignedInUser, watchSignedInUser } from "@/core/user"
import { observe, waitFor, watch } from "@/core/watch"

import { SETTINGS } from "@/feat/settings"
import { SHARED_DATA } from "@/feat/sharedData"
import { RobuxToCash } from "@/feat/robuxToCash"
import { SettingsModal } from "@/feat/settingsModal"
import { startRateLimitNotice } from "@/feat/rateLimitNotice"
import { startFeatures } from "@/core/features/install"
import { createPageFeatures } from "@/core/features/pages"
import { loadPageGroup } from "@/core/features/pageScripts"
import { SITE_FEATURES } from "@/feat/features"
import { PAGE_GROUPS } from "@/feat/pageGroups"

import "@/feat/fastSearch"
import "@/feat/navigation"
import "@/feat/contextMenu"
import "@/feat/loadFeature"
import { mark } from "@/core/perf"

mark("main")

installExtensions()
installRateLimit()
startErrorLog("content")

// For the background's chrome.scripting.executeScript, which can't see module scope.
window.ReBTRoblox = Object.assign(window.ReBTRoblox ?? {}, { SETTINGS, SettingsModal })

// __DEV__ drops it, and the module it imports, from a release build.
if (__DEV__ && IS_DEV_MODE) {
	void import("@/dev/probe").then(({ startDevProbe }) => startDevProbe())
}

// Run while settings load; the manifest has usually added the page's code already.
const pageFeatures = createPageFeatures(PAGE_GROUPS, loadPageGroup)
const firstPage = getCurrentPage()

if (firstPage) {
	pageFeatures.preload(firstPage.name)
}

// The loader has already verified the document and set btr-loaded.
document.documentElement.setAttribute("btr-loaded", "true")

SETTINGS.load(() => {
	mark("settings")
	startRateLimitNotice()

	injectScript.init(SETTINGS.serializeForPage(), IS_DEV_MODE, RobuxToCash.getSelectedOption())

	// Page hooks read settings per call, so this applies changes without a reload.
	SETTINGS.onChange(() =>
		injectScript.send("updateSettings", SETTINGS.serializeForPage(), RobuxToCash.getSelectedOption()),
	)

	const initialized: Record<string, boolean> = {}
	const features = startFeatures(SITE_FEATURES)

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

		features.reset()
		resetPageSignal()
		setCurrentPage(getCurrentPage())

		updatePageCSS()

		const site = location.host === "create.roblox.com" ? "create" : "www"

		// Site-wide features start before the first page's pageInit, as some of those use them.
		if (!initialized.common) {
			initialized.common = true

			if (site === "create") {
				watchCreateSignedInUser()
			} else {
				watchSignedInUser()
			}

			features.load(site, null, [])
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

			// Before onPageLoad, where these features used to sit, so their elements keep their places.
			features.load(site, page.name, page.matches)
			void pageFeatures.open(page.name, features).then(
				() => mark("features"),
				(error: unknown) => console.error(error),
			)

			if (pageLoad[page.name]) {
				for (const fn of pageLoad[page.name]) {
					try {
						fn.apply(null, page.matches)
					} catch (ex) {
						console.error(ex)
					}
				}
			}
		} else {
			features.load(site, null, [])
		}
	}

	onPageChanged()

	if (location.host !== "create.roblox.com") {
		watch(
			"#content",
			(content) => {
				const marker = html`<div id="btr-detect-content" style="display:none"></div>`
				content.append(marker)

				observe(content, { childList: true }, () => {
					if (!marker.parentNode) {
						content.append(marker)
						onPageChanged()
					}
				})
			},
			{ once: true },
		)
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

		void waitFor("body", { timeout: Infinity }).then((body) => body?.append(alert))

		if (IS_CHROME) {
			alert.$on("click", () => {
				backgroundScript.send("requestPermissions", (wasGranted) => {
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
