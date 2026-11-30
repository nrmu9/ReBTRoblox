import { api } from "@/api"
import { users as userCache } from "@/api/cache"
import { defineFeature } from "@/runtime/define"
import { watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { backgroundScript } from "@/platform/messaging"
import { getJson } from "@/util"
import { openBulkDialog, type BulkItem } from "@/features/bulk/dialog"
import { sendWrite } from "@/features/bulk/run"
import { countText } from "@/features/bulk/select"
import { getHeadshots } from "@/features/profile/social"
import { cursorParam } from "@/api/helpers"
import { readBlocked } from "@/features/social/parse"
import { on } from "@/dom/events"
import { req } from "@/dom/query"

// Unblocking is limited more tightly than most writes, so these go slower.
const UNBLOCK_GAP = 1200
// Roblox caps how many people you can block well below this.
const MAX_PAGES = 20

const blockedIds = async (): Promise<number[] | null> => {
	const ids: number[] = []
	let cursor = ""

	for (let page = 0; page < MAX_PAGES; page++) {
		const json = await getJson(
			`https://apis.roblox.com/user-blocking-api/v1/users/get-blocked-users?count=50${cursorParam(cursor)}`,
		)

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

const BUTTON = "btn-control-sm btr-bulk-unblock-btn"

/** Rows only show names, so each is matched to its id by username. */
export const initBulkUnblock = (): void => {
	const selected = new Set<number>()
	const unblocked = new Set<number>()
	let selecting = false
	let users: Map<string, BulkItem> | null = null

	const bar = html`<div class="btr-unblock-bar">
		<button type="button" class="${BUTTON} btr-unblock-select">Select</button>
		<span class="btr-unblock-picks" hidden>
			<button type="button" class="${BUTTON} btr-unblock-all">Select all</button>
			<button type="button" class="${BUTTON} btr-unblock-none">Select none</button>
			<span class="text-secondary btr-unblock-count"></span>
			<button type="button" class="btn-alert-sm btr-unblock-go" disabled>Unblock</button>
		</span>
	</div>`

	const rows = () => [...document.querySelectorAll<HTMLElement>(".blocked-list > .blocked-users-item")]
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
		const go = req<HTMLButtonElement>(bar, ".btr-unblock-go")
		go.textContent = selected.size ? `Unblock ${selected.size}` : "Unblock"
		go.disabled = !selected.size
		req(bar, ".btr-unblock-count").textContent = `${selected.size} selected`

		for (const row of rows()) {
			const id = idOf(row)
			row.classList.toggle("btr-unblock-picked", selected.has(id))
			row.classList.toggle("btr-bulk-removed", unblocked.has(id))

			let box = row.querySelector<HTMLInputElement>(":scope > .btr-unblock-check")

			if (selecting && !box) {
				box = html<HTMLInputElement>`<input
					type="checkbox"
					class="btr-unblock-check"
					aria-label="Select"
				/>`
				row.prepend(box)
			}

			if (box) {
				box.hidden = !selecting
				box.checked = selected.has(id)
				box.disabled = !id || unblocked.has(id)
			}
		}
	}

	const setSelecting = async (active: boolean) => {
		if (active) {
			await loadUsers()
		}

		selecting = active
		req(bar, ".btr-unblock-select").textContent = active ? "Done" : "Select"
		req<HTMLElement>(bar, ".btr-unblock-picks").hidden = !active

		if (!active) {
			selected.clear()
		}

		refresh()
	}

	on(req(bar, ".btr-unblock-select"), "click", () => void setSelecting(!selecting))

	on(req(bar, ".btr-unblock-all"), "click", () => {
		for (const row of rows()) {
			const id = idOf(row)

			if (id && !unblocked.has(id)) {
				selected.add(id)
			}
		}

		refresh()
	})

	on(req(bar, ".btr-unblock-none"), "click", () => {
		selected.clear()
		refresh()
	})

	on(req(bar, ".btr-unblock-go"), "click", () => {
		const byId = new Map([...(users?.values() ?? [])].map((user) => [user.id, user]))
		const items = [...selected].flatMap((id) => byId.get(id) ?? [])

		if (!items.length) {
			return
		}

		openBulkDialog({
			title: `Unblock ${countText(items.length, "person", "people")}?`,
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

	document.addEventListener(
		"change",
		(ev) => {
			const box = ev.target as HTMLInputElement

			if (!box.classList?.contains("btr-unblock-check")) {
				return
			}

			const id = idOf(box.closest(".blocked-users-item")!)

			if (id) {
				if (box.checked) {
					selected.add(id)
				} else {
					selected.delete(id)
				}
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
