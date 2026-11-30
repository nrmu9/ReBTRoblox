import { IS_DEV_MODE, IS_MANIFEST_V3 } from "@/core/env"
import { contentScript } from "@/core/messaging"

import "@/feat/sharedData"
import "@/feat/settings"
import "@/feat/contextMenu"
import "@/feat/instantJoinReserve"
import "@/feat/privateGames/redirects"
import "@/feat/hiddenPages/redirects"
import "@/feat/loadFeature"
import "@/feat/blogFeed"
import "@/feat/activity/presence"
import "@/feat/activity/live"
import "@/feat/spending/scan"
import "@/feat/spending/earnings"
import { startWatching } from "@/feat/activity/watch"
import { startSettingsSync } from "@/feat/settingsSync"
import { startJoinService } from "@/feat/servers/joinService"
import { startTracking } from "@/feat/activity/tracked"
import { recordUpdate } from "@/feat/whatsNew"
import { startErrorLog } from "@/feat/errorLog"
import { installRateLimit } from "@/core/rateLimit"
import "@/rbx/Constants"
import "@/rbx/RobloxApi"

installRateLimit()
startErrorLog("background")
startWatching()
startJoinService()
startSettingsSync()
startTracking()

// Service workers need listeners registered synchronously at startup.
chrome.runtime.onStartup.addListener(() => {})
chrome.runtime.onInstalled.addListener((details) => recordUpdate(details))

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
				// window.ReBTRoblox is published by the content entry.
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
		// One at a time: checked together, *.roblox.com wrongly vouches for www (Chrome needs it).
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
// Build-time literals let esbuild drop the bridge; MV3's CSP forbids its eval-by-string.
if (__DEV__ && !__MV3__ && IS_DEV_MODE) {
	void import("@/dev/bridge").then(({ startDevBridge }) => startDevBridge())
}
