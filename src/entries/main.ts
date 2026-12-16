// Import order matters: feature and page modules register themselves on import.

import { installRateLimit } from "@/platform/rateLimit"
import { startErrorLog } from "@/platform/errorLog"
import { IS_DEV_MODE } from "@/platform/env"
import { html } from "@/dom/html"
import { backgroundScript, injectScript } from "@/platform/messaging"
import { stateChangeEvent } from "@/platform/pageEvents"
import { PERMISSIONS_MISSING_KEY, storage } from "@/platform/extensionStorage"
import { btrLocalStorage, extensionArea } from "@/platform/localStorage"
import { servePageValues } from "@/platform/pageValues"
import { siteStorage } from "@/platform/siteLocalStorage"
import { currentPage, getCurrentPage, resetPageSignal, setCurrentPage, updatePageCSS } from "@/runtime/page"
import { find } from "@/dom/query"
import { watchCreateSignedInUser, watchSignedInUser } from "@/runtime/user"
import { observe, waitFor, watch } from "@/dom/watch"

import { SETTINGS } from "@/platform/settings"
import { SHARED_DATA } from "@/platform/sharedData"
import { RobuxToCash } from "@/features/robux/robuxToCash"
import { SettingsModal } from "@/features/settingsPanel/settingsModal"
import { startRateLimitNotice } from "@/features/site/rateLimitNotice"
import { startFeatures } from "@/runtime/install"
import { createPageFeatures } from "@/runtime/pageFeatures"
import { loadPageGroup } from "@/runtime/pageScripts"
import { SITE_FEATURES } from "@/features"
import { PAGE_GROUPS } from "@/features/pageGroups"

import "@/features/search/fastSearch"
import { startNavOrder } from "@/features/navigation/navigation"
import "@/features/site/contextMenu"
import "@/engine/loadFeature"
import { mark } from "@/dev/perf"
import { on } from "@/dom/events"
import { showPopup } from "@/ui/layers"

mark("main")

installRateLimit()
startErrorLog("content")

void btrLocalStorage.start({ area: extensionArea, site: siteStorage() })
addEventListener("pagehide", () => void btrLocalStorage.flush())
servePageValues()

// For the background's chrome.scripting.executeScript, which can't see module scope.
window.ReBTRoblox = Object.assign(window.ReBTRoblox ?? {}, { SETTINGS, SettingsModal })

// __DEV__ drops this and its module from a release build.
if (__DEV__ && IS_DEV_MODE) {
	void import("@/dev/probe").then(({ startDevProbe }) => startDevProbe())
}

// Runs while settings load. The manifest has usually added the page's code already.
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
	let settingsQueued = false
	SETTINGS.onChange(() => {
		if (settingsQueued) {
			return
		}

		settingsQueued = true
		queueMicrotask(() => {
			settingsQueued = false
			injectScript.send("updateSettings", SETTINGS.serializeForPage(), RobuxToCash.getSelectedOption())
		})
	})
})

// Features read btrLocalStorage synchronously, so they also wait for it to load.
const startSite = () => {
	let siteStarted = false
	const features = startFeatures(SITE_FEATURES)

	const onPageChanged = () => {
		features.reset()
		resetPageSignal()
		setCurrentPage(getCurrentPage())

		updatePageCSS()

		const site = location.host === "create.roblox.com" ? "create" : "www"

		// Site-wide features start first because some page features use them.
		if (!siteStarted) {
			siteStarted = true

			if (site === "create") {
				void watchCreateSignedInUser()
			} else {
				watchSignedInUser()
			}

			features.load(site, null, [])
		}

		if (currentPage) {
			const page = currentPage
			features.load(site, page.name, page.matches)
			void pageFeatures.open(page.name, features).then(
				() => mark("features"),
				(error: unknown) => console.error(error),
			)
		} else {
			features.load(site, null, [])
		}
	}

	onPageChanged()

	// Creator Hub and the Next.js pages on www route client-side.
	const routed = () => {
		if ((getCurrentPage()?.name ?? null) !== (currentPage?.name ?? null)) {
			onPageChanged()
		}
	}

	injectScript.listen(stateChangeEvent, routed)
	window.addEventListener("popstate", routed)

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
}

SETTINGS.load(startNavOrder)
SETTINGS.load(() => void btrLocalStorage.ready.then(startSite))

SHARED_DATA.init()

void storage.get(PERMISSIONS_MISSING_KEY).then((stored) => {
	if (stored[PERMISSIONS_MISSING_KEY] === true) {
		const oldBanner = find(document, "#btr-permission-banner")
		if (oldBanner) {
			oldBanner.remove()
		}

		const alert = html` <div
			id="btr-permission-banner"
			style="position:fixed;inset:40px auto auto 0;margin:0;padding:0;border:0;overflow:visible;width:100%;height:24px;background:red;color:white;cursor:pointer;text-align:center;user-select:none;"
		>
			ReBTRoblox needs some permissions to work properly. Click here or click the extension button to
			fix the issue.
		</div>`

		void waitFor("body", { timeout: Infinity }).then((body) => body && showPopup(alert, null, body))

		if (IS_CHROME) {
			on(alert, "click", () => {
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
