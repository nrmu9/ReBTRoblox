import { api, orNull } from "@/api"
import { defineFeature } from "@/runtime/define"
import { loggedInUserPromise } from "@/runtime/user"
import { watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { btrLocalStorage } from "@/platform/localStorage"
import { openBulkDialog, type BulkItem } from "@/features/bulk/dialog"
import { sendWrite } from "@/features/bulk/run"
import { alertButton, checkMark, chip, countText, setChecked, setLabel } from "@/features/bulk/select"
import { setChipPressed } from "@/ui/chip"
import { GROUPS_SEARCH, groupsListBar } from "@/features/groups/listBar"
import { waitForRobloxResponse } from "@/api/robloxResponses"
import { readMemberships, type Membership } from "@/features/social/parse"
import { on } from "@/dom/events"
import { findAll, req } from "@/dom/query"

const LEAVE_GAP = 800
const OWNER_RANK = 255

const ITEMS = "[group-react-groups-list] .groups-list-items-container a.groups-list-item"

const groupIdOf = (item: Element) =>
	Number(item.getAttribute("href")?.match(/\/(?:communities|groups)\/(\d+)/)?.[1])

export const initBulkLeave = (me: number): void => {
	// Roblox's own list asked for these already; that answer is read, not asked again.
	const url = `https://groups.roblox.com/v1/users/${me}/groups/roles`
	const memberships = waitForRobloxResponse((responseUrl) => responseUrl.startsWith(url))
		.then(async (json) => json ?? { data: await orNull(api.groups.rolesOf({ userId: me })) })
		.then(readMemberships)

	const selected = new Map<number, BulkItem & { icon: string; primary: boolean }>()
	const left = new Set<number>()
	let known = new Map<number, Membership>()
	let selecting = false

	void memberships.then((found) => {
		known = found
		refresh()
	})

	const toggle = chip("Select")
	toggle.classList.add("btr-bulk-toggle")

	const bar = html`<div class="btr-bulk-bar btr-groups-bulk flex flex-wrap items-center gap-small" hidden>
		<span class="btr-bulk-count text-label-medium content-default"></span>
		<span class="btr-bulk-picks flex items-center gap-small"></span>
	</div>`
	const leave = alertButton("Leave")
	bar.append(leave)

	const all = chip("All")
	const none = chip("None")
	req(bar, ".btr-bulk-picks").append(all, none)

	const items = () => findAll<HTMLAnchorElement>(document, ITEMS)
	const canLeave = (id: number) => {
		const membership = known.get(id)
		return !!membership && membership.rank < OWNER_RANK && !left.has(id)
	}

	const refresh = () => {
		req(bar, ".btr-bulk-count").textContent = `${selected.size.toLocaleString()} selected`
		setLabel(leave, selected.size ? `Leave ${selected.size.toLocaleString()}` : "Leave")
		leave.disabled = !selected.size

		for (const item of items()) {
			const id = groupIdOf(item)
			const owned = (known.get(id)?.rank ?? 0) >= OWNER_RANK
			item.classList.toggle("btr-bulk-selected", selected.has(id))
			item.classList.toggle("btr-bulk-removed", left.has(id))
			item.classList.toggle("btr-bulk-locked", selecting && owned)
			item.title = selecting && owned ? "You own this community, so you can't leave it" : ""
			setChecked(item.querySelector(".btr-bulk-check"), selected.has(id))
		}
	}

	const pick = (item: HTMLAnchorElement) => {
		const id = groupIdOf(item)
		const membership = known.get(id)

		if (!membership || !canLeave(id)) {
			return
		}

		selected.set(id, {
			id,
			name: item.querySelector(".text-title-medium")?.textContent?.trim() || `Community ${id}`,
			detail: membership.primary ? `${membership.role} · Primary` : membership.role,
			icon: item.querySelector<HTMLImageElement>(".groups-list-item-thumbnail img")?.src ?? "",
			primary: membership.primary,
		})
	}

	const setSelecting = (active: boolean) => {
		selecting = active
		setChipPressed(toggle, active)
		setLabel(toggle, active ? "Done" : "Select")
		bar.hidden = !active
		document.querySelector("[group-react-groups-list]")?.classList.toggle("btr-bulk-selecting", active)

		if (!active) {
			selected.clear()
		}

		refresh()
	}

	on(toggle, "click", () => setSelecting(!selecting))

	on(all, "click", () => {
		items().forEach(pick)
		refresh()
	})

	on(none, "click", () => {
		selected.clear()
		refresh()
	})

	on(leave, "click", () => {
		const chosen = [...selected.values()]
		const primary = chosen.find((group) => group.primary)

		if (!chosen.length) {
			return
		}

		openBulkDialog({
			title: `Leave ${countText(chosen.length, "community", "communities")}?`,
			noun: ["community", "communities"],
			intro: "You'll stop being a member. Joining again may need a new request, and you'll lose your rank.",
			warning: primary
				? `${primary.name} is your primary community. Leaving it takes it off your profile.`
				: undefined,
			action: "Leave",
			doing: "Leaving",
			done: "Left",
			items: chosen,
			icons: Promise.resolve(new Map(chosen.map((group) => [group.id, group.icon]))),
			gap: LEAVE_GAP,
			write: (group) => sendWrite(() => api.groups.leave({ groupId: group.id, userId: me })),
			onItemDone: (group) => {
				left.add(group.id)
				selected.delete(group.id)
				refresh()
			},
			onFinish: () => {
				btrLocalStorage.removeItem(`ownCommunities-${me}`)
				refresh()
			},
		})
	})

	watch(GROUPS_SEARCH, (search) => {
		const groupsBar = groupsListBar(search)
		req(groupsBar, ".btr-groups-bar-end").append(toggle)
		groupsBar.after(bar)
	})

	watch(ITEMS, (item) => {
		if (!item.querySelector(":scope > .btr-bulk-check")) {
			item.append(checkMark())
			refresh()
		}
	})

	document.addEventListener(
		"click",
		(ev) => {
			const item = selecting && (ev.target as Element).closest?.<HTMLAnchorElement>(ITEMS)

			if (!item) {
				return
			}

			ev.preventDefault()
			ev.stopPropagation()

			const id = groupIdOf(item)

			if (selected.has(id)) {
				selected.delete(id)
			} else {
				pick(item)
			}

			refresh()
		},
		true,
	)
}

// Its state and watches last the whole document, as one Select per list.
let started = false

export const bulkLeaveFeature = defineFeature({
	id: "bulkLeave",
	settings: "groups.bulkLeave",
	pages: "groups",
	live: false,
	async run() {
		if (started) {
			return
		}

		started = true
		const userId = await loggedInUserPromise

		if (userId > 0) {
			initBulkLeave(userId)
		}
	},
})
