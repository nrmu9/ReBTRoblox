import { navigationEntry } from "@/dom/util"
import { api, orNull } from "@/api"
import { defineFeature } from "@/runtime/define"
import { backgroundScript } from "@/platform/messaging"
import { SETTINGS } from "@/platform/settings"
import {
	type ItemRef,
	bannedProfilePath,
	catalogItem,
	hiddenItemPath,
	isErrorPage,
	isMarketplaceRoot,
} from "@/features/hiddenPages/paths"
import { isItemListed } from "@/features/hiddenPages/listed"
import type { UserId } from "@/api/ids"

// The background notes server redirects. Roblox's own script redirect leaves the item page as the referrer.

const isBanned = async (userId: UserId): Promise<boolean> =>
	(await orNull(api.users.byId({ userId })))?.isBanned === true

// Going back to the Marketplace keeps the referrer. That mustn't lead to the item again.
const isFreshVisit = () => {
	const navigation = navigationEntry()
	return !navigation || navigation.type === "navigate"
}

const referrerItem = (): ItemRef | null => {
	if (!isFreshVisit()) {
		return null
	}

	try {
		const referrer = new URL(document.referrer)
		return referrer.origin === location.origin ? catalogItem(referrer.pathname) : null
	} catch {
		return null
	}
}

const sameItem = (a: ItemRef, b: ItemRef) => a.type === b.type && a.id === b.id

const redirectHiddenPage = async () => {
	const path = location.pathname
	const onError = isErrorPage(path) && SETTINGS.get("profile.bannedProfiles")
	const onMarketplace = isMarketplaceRoot(path) && SETTINGS.get("itemdetails.hiddenItems")

	if (!onError && !onMarketplace) {
		return
	}

	const noted = await backgroundScript.ask("hiddenPageRedirect")

	if (onError) {
		if (noted?.kind === "user" && (await isBanned(noted.id))) {
			location.replace(bannedProfilePath(noted.id, path))
		}
		return
	}

	const candidates = [noted?.kind === "item" ? noted.item : null, referrerItem()].filter(
		(item, index, all): item is ItemRef =>
			!!item && all.findIndex((other) => other && sameItem(other, item)) === index,
	)

	for (const item of candidates) {
		// Item pages also link to the Marketplace. Only an unlisted item counts as hidden.
		if ((await isItemListed(item)) === false) {
			location.replace(hiddenItemPath(item, path))
			return
		}
	}
}

/** Sends a Roblox error or Marketplace page reached from a banned profile or unlisted item to ours. */
export const hiddenPageRedirectFeature = defineFeature({
	id: "hiddenPageRedirect",
	pages: "www",
	live: false,
	run: redirectHiddenPage,
})
