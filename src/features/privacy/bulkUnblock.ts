import { api, orNull } from "@/api"
import { users as userCache } from "@/api/cache"
import { defineFeature } from "@/runtime/define"
import { watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { backgroundScript } from "@/platform/messaging"
import { openBulkDialog, type BulkItem } from "@/features/bulk/dialog"
import { sendWrite } from "@/features/bulk/run"
import { bulkBar, checkMark, chip, countText, setChecked, setLabel } from "@/features/bulk/select"
import { setChipPressed } from "@/ui/chip"
import { getHeadshots } from "@/features/profile/social"
import { readBlocked } from "@/features/social/parse"
import { on } from "@/dom/events"
import { closestTo, findAll, req } from "@/dom/query"
import type { UserId } from "@/api/ids"

// Unblocking is limited more tightly than most writes, so these go slower.
const UNBLOCK_GAP = 1200
// Roblox caps how many people you can block well below this.
const MAX_PAGES = 20
const PEOPLE = ["person", "people"] as const

const blockedIds = async (): Promise<UserId[] | null> => {
	const ids: UserId[] = []
	let cursor = ""

	for (let page = 0; page < MAX_PAGES; page++) {
		const json = await orNull(api.account.blocked({ cursor }))

		if (!json) {
			return null
		}

		const found = readBlocked(json)
		ids.push(...found.ids)

		if (!found.cursor || found.cursor === cursor) {
			break
		}

		cursor = found.cursor
	}

	return [...new Set(ids)]
}

/** Rows only show names. Each is matched to its id by username. */
export const initBulkUnblock = (): void => {
	const selected = new Set<number>()
	const unblocked = new Set<number>()
	let selecting = false
	let loading = false
	let users: Map<string, BulkItem<UserId>> | null = null

	// Holds the load error, and Select when the heading is missing.
	const head = html`<div class="btr-unblock-bar">
		<span class="btr-unblock-error text-body-medium content-system-alert" hidden>
			Couldn't load who you've blocked.
			<button type="button" class="btr-privacy-retry content-link text-body-medium">Try again</button>
		</span>
	</div>`
	const toggle = chip("Select")
	toggle.classList.add("btr-unblock-toggle")
	const error = req(head, ".btr-unblock-error")
	const { bar, page, none, go, update } = bulkBar("Unblock")

	const rows = () => findAll(document, ".blocked-list > .blocked-users-item")
	const usernameOf = (row: Element) =>
		row
			.querySelector(".blocked-user-name .text-secondary")
			?.textContent?.trim()
			.replace(/^@/, "")
			.toLowerCase() ?? ""
	const idOf = (row: Element) => users?.get(usernameOf(row))?.id ?? 0

	// A failed load isn't kept, so the next try asks again.
	const loadUsers = async (): Promise<boolean> => {
		if (users) {
			return true
		}

		const ids = await blockedIds()
		const found = ids?.length ? await userCache.list(ids) : []

		if (!ids || (ids.length && !found.length)) {
			return false
		}

		users = new Map(
			found.map((user) => [
				user.name.toLowerCase(),
				{ id: user.id, name: user.displayName || user.name, detail: `@${user.name}` },
			]),
		)

		return true
	}

	const refresh = () => {
		update(selected.size, PEOPLE)

		for (const row of rows()) {
			const id = idOf(row)
			row.classList.toggle("btr-unblock-picked", selecting && selected.has(id))
			row.classList.toggle("btr-bulk-removed", unblocked.has(id))
			row.classList.toggle("btr-unblock-selecting", selecting)

			if (selecting && !row.querySelector(":scope > .btr-bulk-check")) {
				row.prepend(checkMark(usernameOf(row)))
			}

			setChecked(row.querySelector(":scope > .btr-bulk-check"), selected.has(id))
		}
	}

	const setSelecting = async (active: boolean) => {
		if (loading) {
			return
		}

		error.hidden = true

		if (active) {
			loading = true
			toggle.disabled = true
			const loaded = await loadUsers()
			loading = false
			toggle.disabled = false

			if (!loaded) {
				error.hidden = false
				return
			}
		}

		selecting = active
		setChipPressed(toggle, active)
		setLabel(toggle, active ? "Done" : "Select")
		bar.hidden = !active

		if (!active) {
			selected.clear()
		}

		refresh()
	}

	on(toggle, "click", () => void setSelecting(!selecting))
	on(req(error, "button"), "click", () => void setSelecting(true))

	on(page, "click", () => {
		for (const row of rows()) {
			const id = idOf(row)

			if (id && !unblocked.has(id)) {
				selected.add(id)
			}
		}

		refresh()
	})

	on(none, "click", () => {
		selected.clear()
		refresh()
	})

	on(go, "click", () => {
		const byId = new Map<number, BulkItem<UserId>>(
			[...(users?.values() ?? [])].map((user) => [user.id, user]),
		)
		const items = [...selected].flatMap((id) => byId.get(id) ?? [])

		if (!items.length) {
			return
		}

		openBulkDialog({
			title: `Unblock ${countText(items.length, ...PEOPLE)}?`,
			noun: PEOPLE,
			intro: "They'll be able to find you, message you and join you in experiences again, as your settings allow.",
			action: "Unblock",
			doing: "Unblocking",
			done: "Unblocked",
			items,
			icons: getHeadshots(
				items.map((item) => item.id),
				"48x48",
			),
			roundIcons: true,
			gap: UNBLOCK_GAP,
			write: (item) => {
				backgroundScript.send("ownFriendAction", { otherId: item.id, action: "unblock" })
				return sendWrite(() => api.account.unblock({ userId: item.id }))
			},
			onItemDone: (item) => {
				unblocked.add(item.id)
				selected.delete(item.id)
				refresh()
			},
		})
	})

	// While picking, a click on a row picks it; its own Unblock button still works.
	document.addEventListener(
		"click",
		(ev) => {
			const row = selecting && closestTo(ev.target, ".blocked-list > .blocked-users-item")

			if (!row || closestTo(ev.target, "button")) {
				return
			}

			const id = idOf(row)

			if (!id || unblocked.has(id)) {
				return
			}

			if (selected.has(id)) {
				selected.delete(id)
			} else {
				selected.add(id)
			}

			refresh()
		},
		true,
	)

	watch(".blocked-list", (list) => {
		list.before(head, bar)
		// Select sits on the "Blocked users" heading like the other bulk tools.
		const title = list.closest(".settings-container-v2")?.querySelector("h3.back-link")
		title?.classList.add("btr-unblock-title")
		;(title ?? head).append(toggle)
		refresh()
	})

	watch(".blocked-list > .blocked-users-item", () => {
		if (selecting) {
			refresh()
		}
	})
}

// One bar per document. The blocked list is drawn again on each visit to its tab.
let started = false

export const bulkUnblockFeature = defineFeature({
	id: "bulkUnblock",
	settings: "general.bulkUnblock",
	pages: "account",
	live: false,
	run() {
		if (!started) {
			started = true
			initBulkUnblock()
		}
	},
})
