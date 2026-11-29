// Background entry. Owns the content-script port, settings storage, and the
// permission flow; the feature modules register their listeners on import.

import { IS_DEV_MODE, IS_MANIFEST_V3 } from "@/core/env"
import { contentScript } from "@/core/messaging"

import "@/feat/sharedData"
import "@/feat/settings"
import "@/feat/contextMenu"
import "@/feat/serverDetails"
import "@/feat/instantJoinReserve"
import "@/feat/privateGames/redirects"
import "@/feat/loadFeature"
import "@/feat/blogFeed"
import "@/feat/activity/presence"
import "@/feat/activity/live"
import "@/feat/spending/scan"
import { startWatching } from "@/feat/activity/watch"
import { startSettingsSync } from "@/feat/settingsSync"
import { startTracking } from "@/feat/activity/tracked"
import { recordUpdate } from "@/feat/whatsNew"
import { startErrorLog } from "@/feat/errorLog"
import { installRateLimit } from "@/core/rateLimit"
import "@/rbx/Constants"
import "@/rbx/RobloxApi"

installRateLimit()
startErrorLog("background")
startWatching()
startSettingsSync()
startTracking()

// Service workers need listeners registered synchronously at startup.
chrome.runtime.onStartup.addListener(() => {})
chrome.runtime.onInstalled.addListener((details) => recordUpdate(details))

// The sites the extension reaches, and every one its scripts run on.
const getRequiredPermissions = (): { origins: string[] } => {
	const manifest = chrome.runtime.getManifest()

	return {
		origins: [
			...new Set([
				...(IS_MANIFEST_V3
					? (manifest.host_permissions ?? [])
					: (manifest.permissions ?? []).filter((x) => typeof x === "string" && x.includes("://"))),
				// Only the site: some entries are for a page's path, which permissions don't take.
				...(manifest.content_scripts ?? []).flatMap((entry) =>
					(entry.matches ?? []).map((match) => match.replace(/^([^:]+:\/\/[^/]+)\/.*$/, "$1/*")),
				),
			]),
		],
	}
}

const browserAction: any = IS_MANIFEST_V3 ? chrome.action : (chrome as any).browserAction

browserAction.onClicked.addListener((tab: chrome.tabs.Tab) => {
	chrome.permissions.request(getRequiredPermissions(), () => {})

	chrome.scripting.executeScript(
		{
			target: { tabId: tab.id! },
			func: () => {
				// window.ReBTRoblox is published by the content entry; the bundle no
				// longer leaks these as content-script globals.
				const btr = (window as any).ReBTRoblox

				if (btr?.SettingsModal?.enabled) {
					btr.SETTINGS.load(() => btr.SettingsModal.toggle(true))
					return true
				}
			},
		},
		(results) => {
			void chrome.runtime.lastError // reading it is what clears it

			if (results?.[0]?.result !== true) {
				chrome.tabs.create({ url: "https://www.roblox.com/home?btr_settings_open=true" })
			}
		},
	)
})

contentScript.listenAll({
	async checkPermissions(_, respond) {
		// Can't check all at once because it doesn't handle overlapping permissions properly.
		// i.e. checking for both *.roblox.com and www.roblox.com will return true even if
		// we don't have www.roblox.com permission (which we explicitly need on Chrome to
		// disable extension click-to-enable functionality).

		for (const host of getRequiredPermissions().origins) {
			const contains = await new Promise<boolean>((resolve) =>
				chrome.permissions.contains({ origins: [host] }, resolve),
			)
			if (!contains) {
				return respond(false)
			}
		}

		respond(true)
	},

	requestPermissions(_, respond) {
		chrome.permissions.request(getRequiredPermissions(), (granted) => respond(granted))
	},
})
// __DEV__ is a build time literal, so production drops this branch and the
// bridge module with it. IS_DEV_MODE alone is a runtime check and would not.
//
// MV2 only: the bridge runs code by string, which the MV3 extension CSP
// forbids, and reaches pages through tabs.executeScript, which MV3 dropped.
// Two builds polling the same port would also race each other for jobs.
// __MV3__ rather than IS_MANIFEST_V3 for the same reason as __DEV__ above:
// only a build time literal lets esbuild drop the module entirely.
if (__DEV__ && !__MV3__ && IS_DEV_MODE) {
	void import("@/dev/bridge").then(({ startDevBridge }) => startDevBridge())
}
