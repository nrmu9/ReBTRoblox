import { watch } from "@/core/hook"
import { SETTINGS } from "@/feat/settings"
import { findUserId, hasRobloxPlus } from "@/feat/robux/transferData"

// Send Robux: Roblox Plus lets you send Robux to people, but Roblox's website
// only sends you to its app to do it, from the ... menu on a profile and from
// the Send button on the Buy Robux page. With Roblox Plus, both open a dialog
// here instead (see sendDialog.ts). Without it, nothing changes.

const open = (me: number, userId: number) =>
	void import("@/feat/robux/sendDialog").then(({ openSendRobux }) => openSendRobux(me, userId))

const closeMenu = (menu: Element) =>
	// The menu only closes itself for its own entries. A tick later, as the
	// entry would no longer reach this handler once detached.
	setTimeout(() => menu.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })))

const titleOf = (item: Element) => item.querySelector(".foundation-web-menu-item-title")

/**
 * The ... menu on `userId`'s profile. Roblox's own Send Robux entry, which
 * opens its app, sends here instead, or with Keep the Open In App button on,
 * stays as it is next to an entry that does.
 */
export const initSendRobuxProfile = (me: number, userId: number, signal: AbortSignal): void => {
	const plus = hasRobloxPlus(me)

	watch(
		`.foundation-web-menu:has(a[role=menuitem][href="/users/${userId}/inventory"])`,
		async (menu) => {
			if (!(await plus) || signal.aborted || menu.querySelector(".btr-send-robux-menu-item")) {
				return
			}

			// Found by its label, as it has nothing else of its own. Robux is
			// Robux in every language.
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

			// One of Roblox's entries, copied for its look.
			const template = menu.querySelector<HTMLElement>("button[role=menuitem]:not([class*=btr-])")

			if (!template) {
				return
			}

			const item = template.cloneNode(true) as HTMLElement
			item.classList.add("btr-send-robux-menu-item")
			item.removeAttribute("data-radix-collection-item")

			const title = titleOf(item)
			if (title) {
				title.textContent = "Send Robux"
			}

			item.$on("click", () => {
				closeMenu(menu)
				open(me, userId)
			})

			if (robloxItem) {
				titleOf(robloxItem)?.append(" (Open In App)")
				robloxItem.before(item)
			} else {
				;(menu.querySelector("[role=group]") ?? menu).prepend(item)
			}
		},
		{ signal },
	)
}

/** The @username a row of Roblox's Send Robux list shows. */
const usernameOf = (row: Element): string | null => {
	const label = row.getAttribute("aria-label") ?? ""
	const match = /@([A-Za-z0-9_]{3,20})$/.exec(label.trim())
	return match?.[1] ?? null
}

/**
 * Roblox's Send Robux list, opened by the Send button on the Buy Robux page.
 * Picking someone opens the dialog rather than Roblox's app.
 */
export const initSendRobuxSheet = (me: number): void => {
	let plus: boolean | null = null
	const checkPlus = () => hasRobloxPlus(me).then((answer) => (plus = answer))

	// Asked once the list opens, so it is known by the time someone is picked.
	watch(".send-robux-search-row", () => void checkPlus())

	// Picks that are let through to Roblox after all.
	const passing = new WeakSet<Element>()

	const onPick = (ev: Event) => {
		if (ev instanceof KeyboardEvent && ev.key !== "Enter" && ev.key !== " ") {
			return
		}

		const row = (ev.target as Element | null)?.closest?.(".send-robux-user-row")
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
				// Roblox's own way, as if this had never stepped in.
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
