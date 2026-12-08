import { defineFeature } from "@/runtime/define"
import { loggedInUserPromise } from "@/runtime/user"
import { watch } from "@/dom/watch"
import { SETTINGS } from "@/platform/settings"
import { profileViewer } from "@/features/profile/viewer"
import { api, orNull } from "@/api"
import { btrLocalStorage } from "@/platform/localStorage"
import { on } from "@/dom/events"
import { closestTo, find } from "@/dom/query"
import { cloneOf } from "@/dom/html"
import { MINUTE } from "@/util/time"
import type { UserId } from "@/api/ids"

const PLUS_KEEP_MS = 30 * MINUTE

const plusAsked = new Map<number, Promise<boolean>>()

/** Read from the profile header, as RoValra does. */
const hasRobloxPlus = (userId: UserId): Promise<boolean> => {
	const key = `robloxPlus-${userId}` as const
	const kept = btrLocalStorage.getItem(key)

	if (typeof kept === "boolean") {
		return Promise.resolve(kept)
	}

	let asking = plusAsked.get(userId)

	if (!asking) {
		asking = orNull(api.profiles.components({ userId, components: ["UserProfileHeader"] }))
			.then((json) => {
				const header = json?.components.UserProfileHeader

				// No answer isn't a no. It is asked again next time.
				if (!header) {
					return false
				}

				const plus = header.isRobloxPlus
				btrLocalStorage.setItem(key, plus, { expires: Date.now() + PLUS_KEEP_MS })
				return plus
			})
			.finally(() => plusAsked.delete(userId))

		plusAsked.set(userId, asking)
	}

	return asking
}

const findUserId = async (username: string): Promise<UserId | null> => {
	const found = await orNull(api.users.byUsernames({ usernames: [username], excludeBannedUsers: true }))
	return (
		found?.find((entry) => entry.requestedUsername.toLowerCase() === username.toLowerCase())?.id ?? null
	)
}

const open = (me: UserId, userId: UserId) =>
	void import("@/features/robux/sendDialog").then(({ openSendRobux }) => openSendRobux(me, userId))

const closeMenu = (menu: Element) =>
	// The menu only closes itself for its own entries. Deferred because a detached entry can't reach it.
	setTimeout(() => menu.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })))

const titleOf = (item: Element) => item.querySelector(".foundation-web-menu-item-title")

export const initSendRobuxProfile = (me: UserId, userId: UserId, signal: AbortSignal): void => {
	const plus = hasRobloxPlus(me)

	watch(
		`.foundation-web-menu:has(a[role=menuitem][href="/users/${userId}/inventory"])`,
		async (menu) => {
			if (!(await plus) || signal.aborted || menu.querySelector(".btr-send-robux-menu-item")) {
				return
			}

			// Found by its label since nothing else sets it apart. Robux is Robux in every language.
			const robloxItem = Array.from(menu.querySelectorAll("[role=menuitem]:not([class*=btr-])")).find(
				(item) => /robux/i.test(titleOf(item)?.textContent ?? ""),
			)

			if (robloxItem && !SETTINGS.get("general.sendRobuxOpenInApp")) {
				robloxItem.classList.add("btr-send-robux-menu-item")
				robloxItem.addEventListener(
					"click",
					(ev) => {
						ev.preventDefault()
						ev.stopPropagation()
						closeMenu(menu)
						open(me, userId)
					},
					true,
				)
				return
			}

			const template = find(menu, "button[role=menuitem]:not([class*=btr-])")

			if (!template) {
				return
			}

			const item = cloneOf(template)
			item.classList.add("btr-send-robux-menu-item")
			item.removeAttribute("data-radix-collection-item")

			const title = titleOf(item)
			if (title) {
				title.textContent = "Send Robux"
			}

			on(item, "click", () => {
				closeMenu(menu)
				open(me, userId)
			})

			if (robloxItem) {
				titleOf(robloxItem)?.append(" (Open in App)")
				robloxItem.before(item)
			} else {
				;(menu.querySelector("[role=group]") ?? menu).prepend(item)
			}
		},
		{ signal },
	)
}

// Roblox's own ... menu, so it doesn't depend on the profile layout.
export const sendRobuxProfileFeature = defineFeature({
	id: "sendRobuxProfile",
	settings: "general.sendRobux",
	pages: "profile",
	async run(ctx) {
		const viewer = await profileViewer(ctx)

		if (viewer && !viewer.own) {
			initSendRobuxProfile(viewer.me, viewer.userId, ctx.signal)
		}
	},
})

const usernameOf = (row: Element): string | null => {
	const label = row.getAttribute("aria-label") ?? ""
	const match = /@([A-Za-z0-9_]{3,20})$/.exec(label.trim())
	return match?.[1] ?? null
}

export const initSendRobuxSheet = (me: UserId): void => {
	let plus: boolean | null = null
	const checkPlus = () => hasRobloxPlus(me).then((answer) => (plus = answer))

	// Asked once the list opens, so it is known by the time someone is picked.
	watch(".send-robux-search-row", () => void checkPlus())

	// Picks handed back to Roblox.
	const passing = new WeakSet<Element>()

	const onPick = (ev: Event) => {
		if (ev instanceof KeyboardEvent && ev.key !== "Enter" && ev.key !== " ") {
			return
		}

		const row = closestTo(ev.target, ".send-robux-user-row")
		const username = row ? usernameOf(row) : null

		if (!row || !username || passing.has(row) || plus === false) {
			return
		}

		ev.preventDefault()
		ev.stopImmediatePropagation()

		void (async () => {
			if (plus === null) {
				await checkPlus()
			}

			const userId = plus ? await findUserId(username) : null

			if (!userId) {
				// Replays the pick for Roblox as if this feature never intercepted it.
				passing.add(row)
				row.dispatchEvent(
					ev instanceof KeyboardEvent
						? new KeyboardEvent("keydown", { key: ev.key, bubbles: true })
						: new MouseEvent("click", { bubbles: true }),
				)
				passing.delete(row)
				return
			}

			row.closest("[role=dialog]")
				?.querySelector<HTMLButtonElement>(".fui-sheet-close-affordance-container button")
				?.click()
			open(me, userId)
		})()
	}

	document.addEventListener("click", onPick, true)
	document.addEventListener("keydown", onPick, true)
}

// Roblox's Send Robux list can open on any page.
export const sendRobuxSheetFeature = defineFeature({
	id: "sendRobuxSheet",
	settings: "general.sendRobux",
	pages: "www",
	live: false,
	async run() {
		const userId = await loggedInUserPromise

		if (userId > 0) {
			initSendRobuxSheet(userId)
		}
	},
})
