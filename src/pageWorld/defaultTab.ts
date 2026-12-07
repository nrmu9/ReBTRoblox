import { defaultTabHash, tabPageOf, type TabPage, type TabPageMatch } from "@/features/site/defaultTabs"
import { settingValue } from "@/pageWorld/state"

// Setting group and name, and the group whose master switch must be on.
const CHOICES: Record<TabPage, [group: string, key: string, master: string | null]> = {
	inventory: ["inventory", "defaultTab", "inventory"],
	friends: ["profile", "friendsTab", null],
	messages: ["messages", "defaultTab", "messages"],
}

const open = (match: TabPageMatch, choice: unknown, isOwn: boolean | null) => {
	const hash = defaultTabHash(match, location.hash, choice, isOwn)

	if (hash) {
		history.replaceState(history.state, "", location.pathname + location.search + hash)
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

	const [group, key, master] = CHOICES[match.page]

	if (master && settingValue(master, "enabled") === false) {
		return
	}

	const choice = settingValue(group, key)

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
