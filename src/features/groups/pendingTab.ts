import { thumbnails } from "@/api/cache"
import { defineFeature } from "@/runtime/define"
import { watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { field, isId, isRecord } from "@/api/check"
import { formatNumber, formatUrlName, getJson } from "@/util"
import { chip } from "@/features/bulk/select"
import { setChipPressed } from "@/ui/chip"
import { GROUPS_SEARCH, groupsListBar } from "@/features/groups/listBar"
import { on } from "@/dom/events"
import { req } from "@/dom/query"

// Kept for the tab's life, so going back to Pending doesn't start over.
const TAB_KEY = "btr-communities-tab"

interface Pending {
	id: number
	name: string
	members: number | null
}

const readPending = (json: unknown): Pending[] =>
	(isRecord(json) && Array.isArray(json["data"]) ? json["data"] : []).flatMap((group: unknown) =>
		isRecord(group) && isId(group["id"]) && typeof group["name"] === "string"
			? [
					{
						id: group["id"],
						name: group["name"],
						members: Number.isSafeInteger(group["memberCount"])
							? (group["memberCount"] as number)
							: null,
					},
				]
			: [],
	)

let pending: Promise<Pending[] | null> | null = null

const loadPending = (): Promise<Pending[] | null> =>
	(pending ??= getJson("https://groups.roblox.com/v1/user/groups/pending").then(async (json) => {
		if (!json) {
			pending = null
			return null
		}

		const groups = readPending(json)

		// The pending list may leave out counts; those few are asked one at a time.
		for (const group of groups) {
			if (group.members === null) {
				const details = await getJson(`https://groups.roblox.com/v1/groups/${group.id}`)
				const members = field(details, "memberCount")
				group.members = Number.isSafeInteger(members) ? (members as number) : null
			}
		}

		return groups
	}))

const memberText = (count: number) => `${formatNumber(count)} ${count === 1 ? "member" : "members"}`

const item = (group: Pending) => {
	const element = html`<a
		href="/communities/${group.id}/${formatUrlName(group.name)}"
		class="groups-list-item btr-pending-item"
		data-group="${group.id}"
	>
		<div class="groups-list-item-thumbnail">
			<span class="thumbnail-2d-container size-full"><img alt="" /></span>
		</div>
		<div class="group-list-item-info grow-1 min-width-0">
			<div class="flex items-baseline">
				<div class="text-no-wrap text-truncate-end">
					<span class="text-title-medium">${group.name}</span>
				</div>
			</div>
			<div class="text-no-wrap text-body-medium text-truncate-end content-muted">
				<span class="text-body-medium btr-pending-members"></span>
			</div>
		</div>
	</a>`

	req(element, ".btr-pending-members").textContent =
		group.members === null ? "Request sent" : `${memberText(group.members)} · Request sent`

	return element
}

const fillIcons = async (list: HTMLElement, ids: number[]) => {
	const icons = await thumbnails.getMany("GroupIcon", ids, "150x150", {
		format: "Webp",
		placeholders: true,
	})

	for (const [id, url] of icons) {
		const img = list.querySelector<HTMLImageElement>(`[data-group="${id}"] img`)

		if (img) {
			img.src = url
		}
	}
}

const ICONS_PER_REQUEST = 100

const showList = async (list: HTMLElement) => {
	if (list.dataset["loaded"]) {
		return
	}

	list.dataset["loaded"] = "true"
	list.replaceChildren(html`<div class="padding-y-medium content-muted">Loading...</div>`)

	const groups = await loadPending()

	if (!groups) {
		delete list.dataset["loaded"]
		list.replaceChildren(
			html`<div class="padding-y-medium content-muted">Couldn't load your requests.</div>`,
		)
		return
	}

	if (!groups.length) {
		list.replaceChildren(
			html`<div class="padding-y-medium content-muted">
				You have no pending requests to join communities.
			</div>`,
		)
		return
	}

	list.replaceChildren(...groups.map(item))
	void fillIcons(
		list,
		groups.slice(0, ICONS_PER_REQUEST).map((group) => group.id),
	)
}

export const initPendingTab = (): void => {
	watch(GROUPS_SEARCH, (search) => {
		const groupsList = search.parentElement as HTMLElement
		const start = req(groupsListBar(search), ".btr-groups-bar-start")

		if (start.querySelector(".btr-pending-toggle")) {
			return
		}

		const joined = chip("Joined")
		const requested = chip("Pending")
		const toggle = html`<span class="btr-pending-toggle flex items-center gap-xsmall"></span>`
		toggle.append(joined, requested)
		start.append(toggle)

		const list = html`<div class="btr-pending-list" hidden></div>`
		groupsList.querySelector(":scope > .groups-list-items-container")?.after(list)

		const show = (tab: "joined" | "pending") => {
			const showPending = tab === "pending"

			try {
				sessionStorage.setItem(TAB_KEY, tab)
			} catch {}

			setChipPressed(joined, !showPending)
			setChipPressed(requested, showPending)
			groupsList.classList.toggle("btr-showing-pending", showPending)
			list.hidden = !showPending

			if (showPending) {
				// Picking is for the communities you're in.
				groupsList.querySelector<HTMLButtonElement>(".btr-bulk-toggle[aria-pressed=true]")?.click()
				void showList(list)
			}
		}

		on(joined, "click", () => show("joined"))
		on(requested, "click", () => show("pending"))

		let saved = "joined"
		try {
			saved = sessionStorage.getItem(TAB_KEY) ?? "joined"
		} catch {}

		show(saved === "pending" ? "pending" : "joined")
	})
}

// Its watch lasts the whole document and skips a list that already has the chips.
let started = false

/** Roblox's own list, so it doesn't depend on the master switch. */
export const pendingTabFeature = defineFeature({
	id: "pendingTab",
	settings: "groups.pendingTab",
	pages: "groups",
	live: false,
	run() {
		if (!started) {
			started = true
			initPendingTab()
		}
	},
})
