import { defaultTabHash, tabPageOf, type TabPage, type TabPageMatch } from "@/features/site/defaultTabs"
import { settingValue } from "@/pageWorld/state"
import type { SettingPath } from "@/platform/settings/types"
import { readUnknown } from "@/util/unknown"

const CHOICES: Record<TabPage, [setting: SettingPath, master: SettingPath | null]> = {
	inventory: ["inventory.defaultTab", "inventory.enabled"],
	friends: ["profile.friendsTab", null],
	messages: ["messages.defaultTab", "messages.enabled"],
}

const open = (match: TabPageMatch, choice: unknown, isOwn: boolean | null) => {
	const hash = defaultTabHash(match, location.hash, choice, isOwn)

	if (hash) {
		history.replaceState(readUnknown(history, "state"), "", location.pathname + location.search + hash)
	}
}

const signedInId = (): number | null => {
	const id = Number(document.querySelector<HTMLMetaElement>('meta[name="user-data"]')?.dataset["userid"])
	return Number.isSafeInteger(id) && id > 0 ? id : null
}

/** Points the address at the chosen tab before the page reads it, so it opens there. */
export const openDefaultTab = () => {
	const match = tabPageOf(location.pathname)

	if (!match) {
		return
	}

	const [setting, master] = CHOICES[match.page]

	if (master && settingValue(master) === false) {
		return
	}

	const choice = settingValue(setting)

	if (match.page !== "friends" || choice !== "friend-requests" || match.userId === null) {
		open(match, choice, null)
		return
	}

	// Whose page it is comes with the head's user-data meta, still ahead of the friends app.
	const check = () => {
		const id = signedInId()

		if (id === null && !document.body) {
			return false
		}

		open(match, choice, id === match.userId)
		return true
	}

	if (!check()) {
		new MutationObserver((_, observer) => {
			if (check()) {
				observer.disconnect()
			}
		}).observe(document.documentElement, { childList: true, subtree: true })
	}
}
