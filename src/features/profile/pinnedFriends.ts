import { defineFeature } from "@/runtime/define"
import { loggedInUserPromise } from "@/runtime/user"
import { profileViewer } from "@/features/profile/viewer"
import { observe, watch } from "@/dom/watch"
import { findAll } from "@/dom/query"
import { isId } from "@/platform/pageInput"
import { html } from "@/dom/html"
import { injectScript } from "@/platform/messaging"
import { SETTINGS } from "@/platform/settings"
import { addProfileMenuItem } from "@/features/profile/profileMenu"
import { ownFriends } from "@/api/cache"
import { parsePinned } from "@/features/profile/pinOrder"

const PINNED = "profile.pinnedFriendIds"

const TILE = ".friends-carousel-tile"
const CARD = "#friends-web-app li.avatar-card"

const PINNED_LOOK = "bg-action-emphasis content-action-emphasis"
const UNPINNED_LOOK = "bg-surface-100 content-default shadow-transient-high"

export const pinnedFriends = (): number[] => parsePinned(SETTINGS.get(PINNED))

export const isPinned = (userId: number): boolean => pinnedFriends().includes(userId)

export const setPinned = (userId: number, on: boolean): void => {
	const others = pinnedFriends().filter((id) => id !== userId)
	SETTINGS.set(PINNED, JSON.stringify(on ? [...others, userId] : others))
}

const profileId = (element: Element): number =>
	Number(
		/\/users\/(\d+)\/profile/.exec(
			element.querySelector("a[href*='/profile']")?.getAttribute("href") ?? "",
		)?.[1],
	)

/** Your friends: Home, your own profile, and the Friends tab of your own list. */
const isOwnList = (me: number, element: Element): boolean => {
	const path = location.pathname.toLowerCase()

	if (element.matches(CARD)) {
		const listOf = /^\/users\/(\d+)\/friends/.exec(path)?.[1]
		const onFriendsTab = !location.hash || /^#!\/friends(\/|$)/.test(location.hash)
		return onFriendsTab && (!listOf || Number(listOf) === me)
	}

	return path.startsWith("/home") || path === `/users/${me}/profile`
}

/** Read each time, as Roblox reuses the cards when paging, giving each the next friend's id. */
const userIdOf = (element: Element): number =>
	element.matches(CARD) ? Number(element.id) : profileId(element)

const toggleFor = (element: Element) => {
	const button = html<HTMLButtonElement>`<button type="button">
		<span class="btr-glyph btr-glyph-pin" aria-hidden="true"></span>
	</button>`

	const update = () => {
		const userId = userIdOf(element)
		const pinned = isId(userId) && isPinned(userId)
		button.className = `btr-pin-toggle radius-circle ${pinned ? PINNED_LOOK : UNPINNED_LOOK}`
		button.setAttribute("aria-pressed", String(pinned))
		button.setAttribute("aria-label", pinned ? "Unpin friend" : "Pin friend")
		button.title = pinned ? "Unpin friend" : "Pin friend"
	}

	// The tile is a button of its own, which would open Roblox's card.
	button.addEventListener("click", (event) => {
		event.preventDefault()
		event.stopPropagation()
		const userId = userIdOf(element)

		if (isId(userId)) {
			setPinned(userId, !isPinned(userId))
		}
	})
	button.addEventListener("pointerdown", (event) => event.stopPropagation())

	update()
	return { button, update }
}

const MAX_WRAPPERS = 4

/** The row's own item, which order moves: Roblox wraps each friend's tile. */
const orderTarget = (tile: Element): Element | null => {
	let node: Element | null = tile

	for (let depth = 0; node && depth <= MAX_WRAPPERS; depth++) {
		if (node.parentElement?.classList.contains("friends-carousel-list-container")) {
			return node
		}

		node = node.parentElement
	}

	return null
}

const marked = new Map<Element, { update: () => void }>()

const mark = (me: number, element: Element) => {
	const host = element.matches(CARD) ? element.querySelector(".avatar-card-container") : element

	if (marked.has(element) || !isId(userIdOf(element)) || !host || !isOwnList(me, element)) {
		return
	}

	const toggle = toggleFor(element)
	host.classList.add("btr-pin-host")
	host.append(toggle.button)

	const update = () => {
		toggle.update()
		const userId = userIdOf(element)
		const pinned = isId(userId) && isPinned(userId)
		element.classList.toggle("btr-pinned-friend", pinned)
		orderTarget(element)?.classList.toggle("btr-pinned-friend", pinned)
	}

	marked.set(element, { update })
	update()
}

const refresh = () => {
	marked.forEach((entry, element) => {
		if (element.isConnected) {
			entry.update()
		} else {
			marked.delete(element)
		}
	})
}

let started = false

/** Pinned friends come first in Roblox's lists of your friends. */
export const initPinnedFriends = (me: number): void => {
	if (started || me <= 0) {
		return
	}

	started = true
	injectScript.call("pinFriends", me, pinnedFriends())

	SETTINGS.onChange(PINNED, () => {
		injectScript.call("pinFriends", me, pinnedFriends())
		refresh()
	})

	watch(TILE, (tile) => mark(me, tile))
	watch(CARD, (card) => mark(me, card))

	// A reused card holds another friend, so its pin shows that friend's state.
	let queued = false
	const onIds = () => {
		if (!queued) {
			queued = true
			queueMicrotask(() => {
				queued = false
				findAll(document, CARD).forEach((card) => mark(me, card))
				refresh()
			})
		}
	}

	watch("#friends-web-app", (root) => observe(root, { subtree: true, attributeFilter: ["id"] }, onIds))
	window.addEventListener("hashchange", () => {
		// Roblox reuses the cards between tabs, so the toggles follow the tab.
		document.querySelectorAll(`${CARD} .btr-pin-toggle`).forEach((button) => button.remove())
		document.querySelectorAll(CARD).forEach((card) => {
			marked.delete(card)
			card.classList.remove("btr-pinned-friend")
			mark(me, card)
		})
	})
}

export const addPinMenuItem = async (me: number, userId: number, signal: AbortSignal): Promise<void> => {
	if (!(await ownFriends.ids(me))?.includes(userId) || signal.aborted) {
		return
	}

	addProfileMenuItem(
		userId,
		{
			key: "pin",
			label: () => (isPinned(userId) ? "Unpin friend" : "Pin friend"),
			run: () => setPinned(userId, !isPinned(userId)),
		},
		signal,
	)
}

export const pinnedFriendsListsFeature = defineFeature({
	id: "pinnedFriendsLists",
	settings: "profile.pinnedFriends",
	pages: "www",
	live: false,
	async run() {
		initPinnedFriends(await loggedInUserPromise)
	},
})

export const profilePinFriendFeature = defineFeature({
	id: "profilePinFriend",
	settings: "profile.pinnedFriends",
	pages: "profile",
	async run(ctx) {
		const viewer = await profileViewer(ctx)

		if (viewer && !viewer.own) {
			await addPinMenuItem(viewer.me, viewer.userId, ctx.signal)
		}
	},
})
