import { defineFeature } from "@/runtime/define"
import { watch } from "@/dom/watch"
import { STATE_LAYER } from "@/ui/stateLayer"
import { loggedInUserPromise } from "@/runtime/user"
import { backgroundScript } from "@/platform/messaging"
import { html } from "@/dom/html"
import { api, succeeded } from "@/api"
import { waitForRobloxResponse } from "@/api/robloxResponses"
import { leave } from "@/dom/leave"
import { req, find } from "@/dom/query"
import { on } from "@/dom/events"
import { field, listOf } from "@/api/check"

const ICON_BUTTON =
	"relative clip group/interactable focus-visible:outline-focus cursor-pointer flex items-center justify-center padding-none stroke-none select-none size-800 radius-circle bg-none"
const MENU =
	"foundation-web-menu bg-surface-100 stroke-standard stroke-default shadow-transient-high radius-large"
const MENU_ITEM =
	"relative clip group/interactable focus-visible:outline-focus foundation-web-menu-item flex items-center text-truncate-split cursor-pointer stroke-none bg-none text-align-x-left width-full text-body-large padding-x-large padding-y-medium gap-x-large radius-medium"

interface Removal {
	/** Unfriend, Unfollow, Leave community: the menu item. */
	item: string
	/** Unfriend, Unfollow, Leave: the action's name, on its buttons. */
	verb: string
	/** Unfriended, Unfollowed, Left: what the card says once done. */
	done: string
	/** Read when asked, as the card can show a placeholder until names load. */
	name: () => string
	run: () => Promise<boolean>
}

/** Keeps clicks inside `element` from reaching the card, which can be a link. */
const contain = (element: HTMLElement) =>
	on(element, "click", (event: MouseEvent) => {
		event.preventDefault()
		event.stopPropagation()
	})

const addButton = (host: HTMLElement, removal: Removal) => {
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
		const confirm = html`<div class="btr-quick-confirm" role="group">
			<span class="btr-quick-question"></span>
			<div class="btr-quick-actions">
				<button type="button" class="btr-quick-yes">${removal.verb}</button>
				<button type="button" class="btr-quick-no">Cancel</button>
			</div>
		</div>`

		contain(confirm)

		req(confirm, ".btr-quick-question").textContent = `${removal.verb} ${removal.name()}?`
		confirm.setAttribute("aria-label", `${removal.verb} ${removal.name()}?`)

		const yes = req<HTMLButtonElement>(confirm, ".btr-quick-yes")
		const no = req<HTMLButtonElement>(confirm, ".btr-quick-no")

		on(no, "click", () => {
			dismiss()
			button.focus()
		})

		on(yes, "click", async () => {
			yes.disabled = no.disabled = true
			yes.textContent = "..."

			const ok = await removal.run().catch(() => false)

			if (ok) {
				dismiss()
				button.remove()
				host.classList.add("btr-quick-removed")
				host.append(html`<span class="btr-quick-done">${removal.done}</span>`)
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

	const addTo = (card: HTMLElement) => {
		const userId = Number(card.id)
		const box = find<HTMLElement>(card, ".avatar-card-container")
		const current = tab()

		if (!current || !Number.isSafeInteger(userId) || userId <= 0 || !box) {
			return
		}

		if (find(box, ":scope > .btr-quick-remove")) {
			return
		}

		const name = () => find(card, ".avatar-name")?.textContent?.trim() || "them"

		addButton(
			box,
			current === "friends"
				? {
						item: "Unfriend",
						verb: "Unfriend",
						done: "Unfriended",
						name,
						run: () => {
							backgroundScript.send("ownFriendAction", { otherId: userId, action: "unfriend" })
							return succeeded(api.friends.unfriend({ userId }))
						},
					}
				: {
						item: "Unfollow",
						verb: "Unfollow",
						done: "Unfollowed",
						name,
						run: () => succeeded(api.friends.unfollow({ userId })),
					},
		)
	}

	const cards = ".avatar-cards > li.avatar-card"

	// The tabs share their cards, so a tab change swaps the buttons.
	const retab = () => {
		for (const element of document.querySelectorAll(
			".avatar-card .btr-quick-remove, .avatar-card .btr-quick-menu, .avatar-card .btr-quick-confirm",
		)) {
			element.remove()
		}

		for (const card of document.querySelectorAll<HTMLElement>(cards)) {
			addTo(card)
		}
	}

	window.addEventListener("hashchange", retab, { signal })
	window.addEventListener("popstate", retab, { signal })
	watch(cards, addTo, { signal })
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
		const groupId = Number(item.getAttribute("href")?.match(/\/communities\/(\d+)/)?.[1])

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

		addButton(item, {
			item: "Leave community",
			verb: "Leave",
			done: "Left",
			name: () => find(item, ".text-title-medium")?.textContent?.trim() || "this community",
			run: () => succeeded(api.groups.leave({ groupId, userId })),
		})
	})
}
