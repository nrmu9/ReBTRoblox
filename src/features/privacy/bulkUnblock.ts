import { api, orNull } from "@/api"
import { users as userCache } from "@/api/cache"
import { defineFeature } from "@/runtime/define"
import { watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { backgroundScript } from "@/platform/messaging"
import { openBulkDialog, type BulkItem } from "@/features/bulk/dialog"
import { sendWrite } from "@/features/bulk/run"
import { alertButton, checkMark, chip, countText, setChecked, setLabel } from "@/features/bulk/select"
import { setChipPressed } from "@/ui/chip"
import { getHeadshots } from "@/features/profile/social"
import { readBlocked } from "@/features/social/parse"
import { on } from "@/dom/events"
import { findAll, req } from "@/dom/query"

// Unblocking is limited more tightly than most writes, so these go slower.
const UNBLOCK_GAP = 1200
// Roblox caps how many people you can block well below this.
const MAX_PAGES = 20

const blockedIds = async (): Promise<number[] | null> => {
	const ids: number[] = []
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

/** Rows only show names, so each is matched to its id by username. */
export const initBulkUnblock = (): void => {
	const selected = new Set<number>()
	const unblocked = new Set<number>()
	let selecting = false
	let users: Map<string, BulkItem> | null = null

	// The same controls as the friends and communities lists.
	const bar = html`<div class="btr-unblock-bar flex flex-wrap items-center gap-small">
		<span class="btr-unblock-picks flex grow-1 items-center gap-small" hidden>
			<span class="btr-unblock-count text-label-medium content-default"></span>
		</span>
	</div>`
	const toggle = chip("Select")
	const all = chip("All")
	const none = chip("None")
	const go = alertButton("Unblock")
	bar.prepend(toggle)
	req(bar, ".btr-unblock-picks").append(all, none, go)

	const rows = () => findAll<HTMLElement>(document, ".blocked-list > .blocked-users-item")
	const usernameOf = (row: Element) =>
		row
			.querySelector(".blocked-user-name .text-secondary")
			?.textContent?.trim()
			.replace(/^@/, "")
			.toLowerCase() ?? ""
	const idOf = (row: Element) => users?.get(usernameOf(row))?.id ?? 0

	const loadUsers = async () => {
		if (users) {
			return users
		}

		const ids = await blockedIds()
		const found = ids ? await userCache.list(ids) : []

		users = new Map(
			found.map((user) => [
				user.name.toLowerCase(),
				{ id: user.id, name: user.displayName || user.name, detail: `@${user.name}` },
			]),
		)

		return users
	}

	const refresh = () => {
		setLabel(go, selected.size ? `Unblock ${selected.size.toLocaleString()}` : "Unblock")
		go.disabled = !selected.size
		req(bar, ".btr-unblock-count").textContent = `${selected.size.toLocaleString()} selected`

		for (const row of rows()) {
			const id = idOf(row)
			row.classList.toggle("btr-unblock-picked", selecting && selected.has(id))
			row.classList.toggle("btr-bulk-removed", unblocked.has(id))
			row.classList.toggle("btr-unblock-selecting", selecting)

			if (selecting && !row.querySelector(":scope > .btr-bulk-check")) {
				row.prepend(checkMark())
			}

			setChecked(row.querySelector(":scope > .btr-bulk-check"), selected.has(id))
		}
	}

	const setSelecting = async (active: boolean) => {
		if (active) {
			await loadUsers()
		}

		selecting = active
		setChipPressed(toggle, active)
		setLabel(toggle, active ? "Done" : "Select")
		req<HTMLElement>(bar, ".btr-unblock-picks").hidden = !active

		if (!active) {
			selected.clear()
		}

		refresh()
	}

	on(toggle, "click", () => void setSelecting(!selecting))

	on(all, "click", () => {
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
		const byId = new Map([...(users?.values() ?? [])].map((user) => [user.id, user]))
		const items = [...selected].flatMap((id) => byId.get(id) ?? [])

		if (!items.length) {
			return
		}

		openBulkDialog({
			title: `Unblock ${countText(items.length, "person", "people")}?`,
			noun: ["person", "people"],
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
			const target = ev.target as Element
			const row = selecting && target.closest?.(".blocked-list > .blocked-users-item")

			if (!row || target.closest("button")) {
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
		list.before(bar)
		refresh()
	})

	watch(".blocked-list > .blocked-users-item", () => {
		if (selecting) {
			refresh()
		}
	})
}

// One bar for the document: the blocked list is drawn again on each visit to its tab.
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
