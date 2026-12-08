import { IS_DEV_MODE } from "@/platform/env"
import { contentScript } from "@/platform/messaging"

import { SHARED_DATA } from "@/platform/sharedData"
import "@/platform/settings"
import "@/features/site/contextMenu"
import "@/features/profile/instantJoinReserve"
import "@/features/privateGames/redirects"
import "@/features/hiddenPages/redirects"
import "@/features/navigation/blogFeed"
import "@/features/activity/presenceDb"
import "@/features/activity/live"
import "@/features/activity/knownNames"
import "@/features/spending/scan"
import "@/features/spending/earnings"
import { startWatching } from "@/features/activity/watch"
import { startSettingsSync } from "@/platform/settings/sync"
import { startJoinService } from "@/features/servers/joinService"
import { startTabLocks } from "@/platform/tabLockBroker"
import { startTracking } from "@/features/activity/tracked"
import { recordUpdate } from "@/features/whatsNew/whatsNew"
import { startErrorLog } from "@/platform/errorLog"
import { installRateLimit } from "@/platform/rateLimit"
import { PERMISSIONS_MISSING_KEY, storage } from "@/platform/extensionStorage"
import { answerBackgroundCalls } from "@/api/background"
import { startPasskeyBroker } from "@/features/creatorHubPasskeys/background"

installRateLimit()
answerBackgroundCalls()
if (__PASSKEY_PROXY__) {
	startPasskeyBroker()
}
startErrorLog("background")
startWatching()
startJoinService()

if (IS_FIREFOX) {
	startTabLocks()
}
startSettingsSync()
startTracking()

// Service workers need listeners registered synchronously at startup.
chrome.runtime.onStartup.addListener(() => {})
chrome.runtime.onInstalled.addListener((details) => {
	// The previous version's settings rule matches another path.
	SHARED_DATA.updateData()
	recordUpdate(details)
})
chrome.permissions.onAdded.addListener(() => void notePermissions())
chrome.permissions.onRemoved.addListener(() => void notePermissions())

const getRequiredPermissions = (): { origins: string[] } => {
	const manifest = chrome.runtime.getManifest()

	return {
		origins: [
			...new Set([
				...(IS_MANIFEST_V3 && manifest.manifest_version === 3
					? (manifest.host_permissions ?? [])
					: (manifest.permissions ?? []).filter((x) => typeof x === "string" && x.includes("://"))),
				// Permissions take only the site, not a page's path.
				...(manifest.content_scripts ?? []).flatMap((entry) =>
					(entry.matches ?? []).map((match) => match.replace(/^([^:]+:\/\/[^/]+)\/.*$/, "$1/*")),
				),
			]),
		],
	}
}

// MV2 names it browserAction, with the same onClicked.
const browserAction: typeof chrome.action = IS_MANIFEST_V3
	? chrome.action
	: (chrome as unknown as { browserAction: typeof chrome.action }).browserAction

interface PageBtr {
	SETTINGS: { load(callback: () => void): void }
	SettingsModal?: { enabled?: boolean; toggle(open: boolean): void }
}

browserAction.onClicked.addListener((tab: chrome.tabs.Tab) => {
	chrome.permissions.request(getRequiredPermissions(), () => {})

	if (tab.id === undefined) {
		return
	}

	chrome.scripting.executeScript(
		{
			target: { tabId: tab.id },
			func: () => {
				// window.ReBTRoblox is published by the content entry.
				const btr = (window as unknown as { ReBTRoblox?: PageBtr }).ReBTRoblox
				const modal = btr?.SettingsModal

				if (btr && modal?.enabled) {
					btr.SETTINGS.load(() => modal.toggle(true))
					return true
				}

				return false
			},
		},
		(results) => {
			void chrome.runtime.lastError // Reading it clears the error.

			if (results?.[0]?.result !== true) {
				chrome.tabs.create({ url: "https://www.roblox.com/home?btr_settings_open=true" })
			}
		},
	)
})

const hasPermissions = async (): Promise<boolean> => {
	// Checked one at a time because together *.roblox.com wrongly vouches for www. Chrome needs www on its own.
	for (const host of getRequiredPermissions().origins) {
		const contains = await new Promise<boolean>((resolve) =>
			chrome.permissions.contains({ origins: [host] }, resolve),
		)
		if (!contains) {
			return false
		}
	}

	return true
}

/** Stored so pages need not wake the worker to ask. */
const notePermissions = async () => {
	const missing = !(await hasPermissions())

	if ((await storage.get(PERMISSIONS_MISSING_KEY))[PERMISSIONS_MISSING_KEY] !== missing) {
		await storage.set(PERMISSIONS_MISSING_KEY, missing)
	}
}

void notePermissions()

contentScript.listenAll({
	requestPermissions(_, respond) {
		chrome.permissions.request(getRequiredPermissions(), (granted) => respond(granted))
	},
})
// Build-time literals let esbuild drop the bridge. MV3's CSP forbids its eval-by-string.
if (__DEV__ && !__MV3__ && IS_DEV_MODE) {
	void import("@/dev/bridge").then(({ startDevBridge }) => startDevBridge())
}
