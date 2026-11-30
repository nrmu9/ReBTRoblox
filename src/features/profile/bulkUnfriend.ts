import { api } from "@/api"
import { ownFriends, presence, users as userCache } from "@/api/cache"
import { defineFeature } from "@/runtime/define"
import { observe, watch } from "@/dom/watch"
import { friendsViewer } from "@/features/profile/viewer"
import { html } from "@/dom/html"
import { backgroundScript } from "@/platform/messaging"
import { isId } from "@/platform/pageInput"
import { openBulkDialog, type BulkItem } from "@/features/bulk/dialog"
import { sendWrite } from "@/features/bulk/run"
import { alertButton, checkMark, chip, countText, setChecked, setLabel } from "@/features/bulk/select"
import { setChipPressed } from "@/ui/chip"
import { getFriendInsights, getHeadshots } from "@/features/profile/social"
import { on } from "@/dom/events"
import { findAll, req } from "@/dom/query"

// Roblox has no stated limit for unfriending; this keeps a long list from looking like a burst.
const UNFRIEND_GAP = 800
const OFFLINE = 0

const onFriendsTab = () => !location.hash || /^#!\/friends(\/|$)/.test(location.hash)

const offlineFriends = async (ids: number[]): Promise<number[]> =>
	(await presence.list(ids))
		.filter((presence) => presence.userPresenceType === OFFLINE)
		.map((p) => p.userId)

// Roblox lists the friends two people share; none listed means none in common.
const friendsWithoutMutuals = async (ids: number[]): Promise<number[]> => {
	const insights = getFriendInsights(ids)
	const lonely: number[] = []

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
	find: (ids: number[]) => Promise<number[]>
}

const FILTERS: Filter[] = [
	{
		label: "Offline",
		busy: "Checking who's offline",
		found: (count) => `${count === 1 ? "is" : "are"} offline now`,
		find: offlineFriends,
	},
	{
		label: "No mutual friends",
		busy: "Checking mutual friends",
		found: (count) => `${count === 1 ? "shares" : "share"} no friends with you`,
		find: friendsWithoutMutuals,
	},
]

export const initBulkUnfriend = (me: number, signal: AbortSignal): void => {
	const selected = new Map<number, string>()
	const removed = new Set<number>()
	let selecting = false
	let busy = false

	const app = () => document.querySelector("#friends-web-app")

	const toggle = chip("Select")
	toggle.classList.add("btr-bulk-toggle")
	const bar = html`<div class="btr-bulk-bar flex flex-wrap items-center gap-small" hidden>
		<span class="btr-bulk-count text-label-medium content-default"></span>
		<span class="btr-bulk-picks flex flex-wrap items-center gap-small"></span>
		<span class="btr-bulk-note text-caption-medium content-muted"></span>
	</div>`
	const unfriend = alertButton("Unfriend")
	bar.append(unfriend)

	const picks = req(bar, ".btr-bulk-picks")
	const note = req(bar, ".btr-bulk-note")

	const cards = () => findAll<HTMLElement>(document, "#friends-web-app li.avatar-card")
	const nameOf = (card: Element) => card.querySelector(".avatar-name")?.textContent?.trim() ?? ""

	const refresh = () => {
		req(bar, ".btr-bulk-count").textContent = `${countText(selected.size, "friend", "friends")} selected`
		setLabel(unfriend, selected.size ? `Unfriend ${selected.size.toLocaleString()}` : "Unfriend")
		unfriend.disabled = !selected.size || busy

		for (const card of cards()) {
			const id = Number(card.id)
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
			selected.clear()
		}

		refresh()
	}

	const flip = (card: HTMLElement) => {
		const id = Number(card.id)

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

	const pageButton = chip("This page")
	on(pageButton, "click", () => {
		for (const card of cards()) {
			const id = Number(card.id)

			if (isId(id) && !removed.has(id)) {
				selected.set(id, nameOf(card))
			}
		}

		refresh()
	})

	const noneButton = chip("None")
	on(noneButton, "click", () => {
		selected.clear()
		refresh()
	})

	picks.append(pageButton)

	for (const filter of FILTERS) {
		const button = chip(filter.label)

		on(button, "click", async () => {
			if (busy) {
				return
			}

			busy = true
			note.textContent = `${filter.busy}...`
			refresh()

			const ids = ((await ownFriends.ids(me)) ?? []).filter((id) => !removed.has(id))
			const found = ids.length ? await filter.find(ids) : []

			busy = false
			selected.clear()

			for (const id of found) {
				selected.set(id, "")
			}

			note.textContent = `${countText(found.length, "friend", "friends")} ${filter.found(found.length)}`
			refresh()
		})

		picks.append(button)
	}

	picks.append(noneButton)

	const confirm = async () => {
		const ids = [...selected.keys()]
		const users = new Map((await userCache.list(ids)).map((user) => [user.id, user]))

		const items: BulkItem[] = ids.map((id) => {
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
				// Said first, so the Friend Log knows this one was you.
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

	on(unfriend, "click", () => {
		if (selected.size && !busy) {
			void confirm()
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
			const card =
				selecting && (ev.target as Element).closest?.<HTMLElement>("#friends-web-app li.avatar-card")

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
	watch("#friends-web-app .rbx-tab-heading.active", () => setTimeout(syncTab), { signal })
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
