import { defineFeature } from "@/runtime/define"
import { observe, watch } from "@/dom/watch"
import { STATE_LAYER } from "@/ui/stateLayer"
import { loggedInUserPromise } from "@/runtime/user"
import { backgroundScript } from "@/platform/messaging"
import { html } from "@/dom/html"
import { api, succeeded } from "@/api"
import { waitForRobloxResponse } from "@/api/robloxResponses"
import { leave } from "@/dom/leave"
import { req, find, findAll } from "@/dom/query"
import { on } from "@/dom/events"
import { field, listOf } from "@/api/check"
import { isId } from "@/platform/pageInput"

const ICON_BUTTON =
	"relative clip group/interactable focus-visible:outline-focus cursor-pointer flex items-center justify-center padding-none stroke-none select-none size-800 radius-circle bg-none"
const MENU =
	"foundation-web-menu bg-surface-100 stroke-standard stroke-default shadow-transient-high radius-large"
const MENU_ITEM =
	"relative clip group/interactable focus-visible:outline-focus foundation-web-menu-item flex items-center text-truncate-split cursor-pointer stroke-none bg-none text-align-x-left width-full text-body-large padding-x-large padding-y-medium gap-x-large radius-medium"

interface Target {
	name: string
	run: () => Promise<boolean>
}

interface Removal {
	/** Unfriend, Unfollow, Leave community: the menu item. */
	item: string
	/** Unfriend, Unfollow, Leave: the action's name, on its buttons. */
	verb: string
	/** Unfriended, Unfollowed, Left: what the card says once done. */
	done: string
	/** Read when asked, so the name shown and the id acted on come from the card at that moment. */
	target: () => Target | null
	onDone?: () => void
}

/** Keeps clicks inside `element` from reaching the card, which can be a link. */
const contain = (element: HTMLElement) =>
	on(element, "click", (event: MouseEvent) => {
		event.preventDefault()
		event.stopPropagation()
	})

const removeDone = (host: HTMLElement) => {
	host.classList.remove("btr-quick-removed")
	find(host, ":scope > .btr-quick-done")?.remove()
}

const showDone = (host: HTMLElement, text: string) => {
	host.classList.add("btr-quick-host", "btr-quick-removed")
	host.append(html`<span class="btr-quick-done">${text}</span>`)
}

/** Adds the menu button; the returned function takes it, and anything it showed, off again. */
const addButton = (host: HTMLElement, removal: Removal): (() => void) => {
	host.classList.add("btr-quick-host")

	const button = html<HTMLButtonElement>`<button
		type="button"
		class="${ICON_BUTTON} btr-quick-remove"
		aria-label="More"
		aria-haspopup="menu"
		aria-expanded="false"
	>
		<div aria-hidden="true" class="${STATE_LAYER}"></div>
		<span
			class="icon icon-regular-three-dots-horizontal size-500 content-emphasis"
			aria-hidden="true"
		></span>
	</button>`

	let open: HTMLElement | null = null

	const dismiss = () => {
		leave(open)
		open = null
		button.setAttribute("aria-expanded", "false")
		document.removeEventListener("pointerdown", outside, true)
		document.removeEventListener("keydown", escape, true)
	}

	const outside = (ev: Event) => {
		if (open && !open.contains(ev.target as Node) && !button.contains(ev.target as Node)) {
			dismiss()
		}
	}

	const escape = (ev: KeyboardEvent) => {
		if (ev.key === "Escape") {
			dismiss()
			button.focus()
		}
	}

	const show = (element: HTMLElement) => {
		dismiss()
		open = element
		host.append(element)
		document.addEventListener("pointerdown", outside, true)
		document.addEventListener("keydown", escape, true)
	}

	const ask = () => {
		const target = removal.target()

		if (!target) {
			dismiss()
			return
		}

		const confirm = html`<div class="btr-quick-confirm" role="group">
			<span class="btr-quick-question"></span>
			<div class="btr-quick-actions">
				<button type="button" class="btr-quick-yes">${removal.verb}</button>
				<button type="button" class="btr-quick-no">Cancel</button>
			</div>
		</div>`

		contain(confirm)

		req(confirm, ".btr-quick-question").textContent = `${removal.verb} ${target.name}?`
		confirm.setAttribute("aria-label", `${removal.verb} ${target.name}?`)

		const yes = req<HTMLButtonElement>(confirm, ".btr-quick-yes")
		const no = req<HTMLButtonElement>(confirm, ".btr-quick-no")

		on(no, "click", () => {
			dismiss()
			button.focus()
		})

		on(yes, "click", async () => {
			yes.disabled = no.disabled = true
			yes.textContent = "..."

			const ok = await target.run().catch(() => false)

			if (ok) {
				removal.onDone?.()
			}

			// Taken off while sending, as the card now holds someone else.
			if (!confirm.isConnected) {
				return
			}

			if (ok) {
				dismiss()
				button.remove()
				showDone(host, removal.done)
			} else {
				req(confirm, ".btr-quick-question").textContent = `Couldn't ${removal.verb.toLowerCase()}`
				yes.textContent = "Retry"
				yes.disabled = no.disabled = false
			}
		})

		show(confirm)
		yes.focus()
	}

	on(button, "click", (ev: MouseEvent) => {
		ev.preventDefault()
		ev.stopPropagation()

		if (open) {
			dismiss()
			return
		}

		const menu = html`<div role="menu" class="${MENU} btr-quick-menu">
			<div role="group" class="padding-small">
				<button type="button" role="menuitem" class="${MENU_ITEM}">
					<div aria-hidden="true" class="${STATE_LAYER}"></div>
					<span class="foundation-web-menu-item-title text-no-wrap content-system-alert"></span>
				</button>
			</div>
		</div>`

		contain(menu)

		const item = req<HTMLButtonElement>(menu, "[role=menuitem]")
		req(item, ".foundation-web-menu-item-title").textContent = removal.item
		on(item, "click", ask)

		show(menu)
		button.setAttribute("aria-expanded", "true")
		item.focus()
	})

	host.append(button)

	return () => {
		dismiss()
		button.remove()
		removeDone(host)
	}
}

export const addFriendListButtons = (ownUserId: number, signal: AbortSignal): void => {
	const tab = (): "friends" | "following" | null => {
		// Your list is /users/friends, or your own id in the address.
		const listOf = location.pathname.match(/^\/users\/(\d+)\/friends/)?.[1]

		if (listOf && Number(listOf) !== ownUserId) {
			return null
		}

		if (!location.hash || /^#!\/friends(\/|$)/.test(location.hash)) {
			return "friends"
		}

		return /^#!\/following(\/|$)/.test(location.hash) ? "following" : null
	}

	// Done this visit, by tab and id, so a reused card shows whoever it now holds.
	const done = new Set<string>()
	const shown = new WeakMap<HTMLElement, { key: string; remove: () => void }>()

	const addTo = (card: HTMLElement) => {
		const userId = Number(card.id)
		const box = find<HTMLElement>(card, ".avatar-card-container")
		const current = tab()
		const key = `${current}:${userId}`
		const old = shown.get(card)

		if (old?.key === key) {
			return
		}

		old?.remove()
		shown.delete(card)

		if (!current || !isId(userId) || !box) {
			return
		}

		if (done.has(key)) {
			showDone(box, current === "friends" ? "Unfriended" : "Unfollowed")
			shown.set(card, { key, remove: () => removeDone(box) })
			return
		}

		// Checked again when sent, in case the card was given someone else since.
		const target = (run: () => Promise<boolean>): Target | null =>
			Number(card.id) === userId
				? {
						name: find(card, ".avatar-name")?.textContent?.trim() || "them",
						run: () => (Number(card.id) === userId ? run() : Promise.resolve(false)),
					}
				: null

		const remove = addButton(
			box,
			current === "friends"
				? {
						item: "Unfriend",
						verb: "Unfriend",
						done: "Unfriended",
						target: () =>
							target(() => {
								backgroundScript.send("ownFriendAction", {
									otherId: userId,
									action: "unfriend",
								})
								return succeeded(api.friends.unfriend({ userId }))
							}),
						onDone: () => done.add(key),
					}
				: {
						item: "Unfollow",
						verb: "Unfollow",
						done: "Unfollowed",
						target: () => target(() => succeeded(api.friends.unfollow({ userId }))),
						onDone: () => done.add(key),
					},
		)

		shown.set(card, { key, remove })
	}

	const cards = ".avatar-cards > li.avatar-card"
	const refresh = () => findAll<HTMLElement>(document, cards).forEach(addTo)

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

	// The tabs share their cards too, so a tab change swaps the buttons.
	window.addEventListener("hashchange", refresh, { signal })
	window.addEventListener("popstate", refresh, { signal })
	watch(cards, addTo, { signal })
	watch(
		".avatar-cards",
		(list) => observe(list, { subtree: true, attributeFilter: ["id"] }, onIds, { signal }),
		{ signal },
	)
}

export const quickRemoveFriendsFeature = defineFeature({
	id: "quickRemoveFriends",
	settings: "general.quickRemove",
	pages: "friends",
	live: false,
	async run({ signal }) {
		const me = await loggedInUserPromise

		if (me > 0 && !signal.aborted) {
			addFriendListButtons(me, signal)
		}
	},
})

export const addLeaveButtons = (userId: number): void => {
	// Roblox's own answer for this list says which you are in, so others' lists get none.
	const url = `https://groups.roblox.com/v1/users/${userId}/groups/roles`
	const memberOf = waitForRobloxResponse((responseUrl) => responseUrl.includes(url))
		.then((json) => json ?? api.groups.rolesOf({ userId }).then((data) => ({ data })))
		.then(
			(json) =>
				new Map<number, number>(
					(listOf(json, "data", (entry) => entry) ?? []).map((entry): [number, number] => [
						Number(field(entry, "group", "id")),
						Number(field(entry, "role", "rank") ?? 0),
					]),
				),
		)
		.catch(() => new Map<number, number>())

	// The rows share one wrapper, so the button goes in the row's own link.
	watch<HTMLAnchorElement>("a.groups-list-item", async (item) => {
		const href = item.getAttribute("href")
		const groupId = Number(href?.match(/\/communities\/(\d+)/)?.[1])

		if (!Number.isSafeInteger(groupId) || find(item, ":scope > .btr-quick-remove")) {
			return
		}

		const rank = (await memberOf).get(groupId)

		// Owners cannot leave, they have to hand the community over first.
		if (
			rank === undefined ||
			rank >= 255 ||
			find(item, "[data-testid='groups-list-item-owned-marker']")
		) {
			return
		}

		// The row's link is read again, in case Roblox reused it for another community.
		const same = () => item.getAttribute("href") === href

		addButton(item, {
			item: "Leave community",
			verb: "Leave",
			done: "Left",
			target: () =>
				same()
					? {
							name: find(item, ".text-title-medium")?.textContent?.trim() || "this community",
							run: () =>
								same()
									? succeeded(api.groups.leave({ groupId, userId }))
									: Promise.resolve(false),
						}
					: null,
		})
	})
}
