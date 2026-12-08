import { api } from "@/api"
import { ownFriends, presence, users as userCache } from "@/api/cache"
import { defineFeature } from "@/runtime/define"
import { observe, watch } from "@/dom/watch"
import { friendsViewer } from "@/features/profile/viewer"
import { backgroundScript } from "@/platform/messaging"
import { isId } from "@/platform/pageInput"
import { openBulkDialog, type BulkItem } from "@/features/bulk/dialog"
import { sendWrite } from "@/features/bulk/run"
import { bulkBar, checkMark, chip, countText, setChecked, setLabel } from "@/features/bulk/select"
import { setChipPressed } from "@/ui/chip"
import { getFriendInsights, getHeadshots } from "@/features/profile/social"
import { on } from "@/dom/events"
import { closestTo, findAll } from "@/dom/query"
import { Presence } from "@/api/enums"
import { toUserId, type UserId } from "@/api/ids"

// Roblox has no stated limit for unfriending. This keeps a long list from looking like a burst.
const UNFRIEND_GAP = 800
const FRIENDS = ["friend", "friends"] as const

const onFriendsTab = () => !location.hash || /^#!\/friends(\/|$)/.test(location.hash)

const offlineFriends = async (ids: UserId[]): Promise<UserId[]> =>
	(await presence.list(ids))
		.filter((presence) => presence.userPresenceType === Presence.Offline)
		.map((p) => p.userId)

// Roblox lists the friends two people share. None listed means none in common.
const friendsWithoutMutuals = async (ids: UserId[]): Promise<UserId[]> => {
	const insights = getFriendInsights(ids)
	const lonely: UserId[] = []

	for (const id of ids) {
		const insight = await insights.get(id)

		if (insight && !insight.mutual?.length) {
			lonely.push(id)
		}
	}

	return lonely
}

interface Filter {
	label: string
	busy: string
	found: (count: number) => string
	find: (ids: UserId[]) => Promise<UserId[]>
}

const FILTERS: Filter[] = [
	{
		label: "Offline",
		busy: "Checking who's offline",
		// Hiding your online status reads as offline too.
		found: (count) => `${count === 1 ? "shows" : "show"} as offline now`,
		find: offlineFriends,
	},
	{
		label: "No mutual friends",
		busy: "Checking mutual friends",
		found: (count) => `${count === 1 ? "shares" : "share"} no friends with you`,
		find: friendsWithoutMutuals,
	},
]

export const initBulkUnfriend = (me: UserId, signal: AbortSignal): void => {
	const selected = new Map<UserId, string>()
	const removed = new Set<UserId>()
	let selecting = false
	let busy = false
	let opening = false
	// Bumped on Done, so a filter that answers later doesn't pick anyone.
	let round = 0

	const app = () => document.querySelector("#friends-web-app")

	const toggle = chip("Select")
	toggle.classList.add("btr-bulk-toggle")

	const filterButtons = FILTERS.map((filter) => ({ filter, button: chip(filter.label) }))
	const {
		bar,
		page,
		none,
		note,
		go: unfriend,
		update,
	} = bulkBar(
		"Unfriend",
		filterButtons.map(({ button }) => button),
	)

	const cards = () => findAll(document, "#friends-web-app li.avatar-card")
	const nameOf = (card: Element) => card.querySelector(".avatar-name")?.textContent?.trim() ?? ""

	const refresh = () => {
		update(selected.size, FRIENDS)
		unfriend.disabled ||= busy || opening

		for (const card of cards()) {
			const id = toUserId(Number(card.id))
			card.classList.toggle("btr-bulk-selected", selected.has(id))
			card.classList.toggle("btr-bulk-removed", removed.has(id))
			setChecked(card.querySelector(".btr-bulk-check"), selected.has(id))
		}
	}

	const setSelecting = (active: boolean) => {
		selecting = active && onFriendsTab()
		setChipPressed(toggle, selecting)
		setLabel(toggle, selecting ? "Done" : "Select")
		bar.hidden = !selecting
		app()?.classList.toggle("btr-bulk-selecting", selecting)

		if (!selecting) {
			round++
			selected.clear()
			note.textContent = ""
		}

		refresh()
	}

	const flip = (card: HTMLElement) => {
		const id = toUserId(Number(card.id))

		if (!isId(id) || removed.has(id)) {
			return
		}

		if (selected.has(id)) {
			selected.delete(id)
		} else {
			selected.set(id, nameOf(card))
		}

		refresh()
	}

	on(page, "click", () => {
		for (const card of cards()) {
			const id = toUserId(Number(card.id))

			if (isId(id) && !removed.has(id)) {
				selected.set(id, nameOf(card))
			}
		}

		refresh()
	})

	on(none, "click", () => {
		selected.clear()
		refresh()
	})

	for (const { filter, button } of filterButtons) {
		on(button, "click", async () => {
			if (busy) {
				return
			}

			const started = round
			busy = true
			note.textContent = `${filter.busy}…`
			refresh()

			let found: UserId[] | null = null

			try {
				const ids = ((await ownFriends.ids(me)) ?? []).filter((id) => !removed.has(id))
				found = ids.length ? await filter.find(ids) : []
			} catch {}

			busy = false

			if (started !== round || !selecting) {
				refresh()
				return
			}

			if (found) {
				selected.clear()

				for (const id of found) {
					selected.set(id, "")
				}

				note.textContent = `${countText(found.length, "friend", "friends")} ${filter.found(found.length)}`
			} else {
				note.textContent = "Couldn't check your friends. Try again."
			}

			refresh()
		})
	}

	const confirm = async () => {
		const ids = [...selected.keys()]
		const users = new Map((await userCache.list(ids)).map((user) => [user.id, user]))

		const items: BulkItem<UserId>[] = ids.map((id) => {
			const user = users.get(id)
			return {
				id,
				name: user?.displayName || selected.get(id) || `User ${id}`,
				detail: user ? `@${user.name}` : undefined,
			}
		})

		openBulkDialog({
			title: `Unfriend ${countText(ids.length, "person", "people")}?`,
			noun: ["person", "people"],
			intro: "They won't be told, but you'll need to send a new friend request to be friends again.",
			action: "Unfriend",
			doing: "Unfriending",
			done: "Unfriended",
			items,
			icons: getHeadshots(ids, "48x48"),
			roundIcons: true,
			gap: UNFRIEND_GAP,
			write: (item) => {
				// Announced first so the Friend Log knows the user removed this friend.
				backgroundScript.send("ownFriendAction", { otherId: item.id, action: "unfriend" })
				return sendWrite(() => api.friends.unfriend({ userId: item.id }))
			},
			onItemDone: (item) => {
				removed.add(item.id)
				selected.delete(item.id)
				refresh()
			},
			onFinish: () => {
				ownFriends.forget()
				refresh()
			},
		})
	}

	// Names load before the dialog opens, so a second click meanwhile is ignored.
	on(unfriend, "click", () => {
		if (selected.size && !busy && !opening) {
			opening = true
			refresh()
			void confirm().finally(() => {
				opening = false
				refresh()
			})
		}
	})

	on(toggle, "click", () => setSelecting(!selecting))

	watch(
		"#friends-web-app .chip-filters-container",
		(chips) => {
			chips.append(toggle)
			chips.after(bar)
			toggle.hidden = !onFriendsTab()
		},
		{ signal },
	)

	watch(
		"#friends-web-app li.avatar-card",
		(card) => {
			const box = card.querySelector(".avatar-card-container")

			if (!box || box.querySelector(":scope > .btr-bulk-check")) {
				return
			}

			box.append(checkMark())
			refresh()
		},
		{ signal },
	)

	// Roblox reuses the cards when paging, giving each the next friend's id.
	let queued = false
	const onIds = () => {
		if (!queued) {
			queued = true
			queueMicrotask(() => {
				queued = false
				refresh()
			})
		}
	}

	const ids = { subtree: true, attributeFilter: ["id"] }
	watch("#friends-web-app", (root) => observe(root, ids, onIds, { signal }), { signal, once: true })

	// While picking, a click on a card picks it instead of opening the profile.
	document.addEventListener(
		"click",
		(ev) => {
			const card = selecting && closestTo<HTMLElement>(ev.target, "#friends-web-app li.avatar-card")

			if (card) {
				ev.preventDefault()
				ev.stopPropagation()
				flip(card)
			}
		},
		{ capture: true, signal },
	)

	const syncTab = () => {
		toggle.hidden = !onFriendsTab()
		setSelecting(selecting)
	}

	// Roblox switches tabs with pushState, which fires no hashchange, so the active tab is watched too.
	window.addEventListener("hashchange", syncTab, { signal })
	watch("#friends-web-app .rbx-tab-heading.active", () => setTimeout(syncTab), { signal, late: true })
}

export const bulkUnfriendFeature = defineFeature({
	id: "bulkUnfriend",
	settings: "profile.bulkUnfriend",
	pages: "friends",
	live: false,
	async run(ctx) {
		const viewer = await friendsViewer(ctx)

		if (viewer?.own) {
			initBulkUnfriend(viewer.me, ctx.signal)
		}
	},
})
