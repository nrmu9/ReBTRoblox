import { defineFeature, type FeatureContext } from "@/runtime/define"
import { friendsViewer, type Viewer } from "@/features/profile/viewer"
import { html } from "@/dom/html"
import { find, req } from "@/dom/query"
import { injectScript } from "@/platform/messaging"
import { SETTINGS } from "@/platform/settings"
import { chip, setChipLabel, setChipPressed } from "@/ui/chip"
import { closeMenu, menu, menuItem } from "@/ui/menu"
import { ownFriends, presence, users } from "@/api/cache"
import { friendIdsOf } from "@/api/helpers"
import { getLastOnline } from "@/features/activity/presence"
import { pinnedFriends } from "@/features/profile/pinnedFriends"
import { FRIEND_SORTS, orderFriends, type FriendSort, type SortFacts } from "@/features/profile/friendSort"
import { labelsOf, type LabelColor } from "@/features/profile/labelBook"
import { onLabelsChange, readLabels } from "@/features/profile/labels"
import { labelDot } from "@/features/profile/labelChips"
import { formatNumber } from "@/util"
import { MINUTE } from "@/util/time"
import type { UserId } from "@/api/ids"

// Sorting or filtering needs the whole list, so it is read once and each page Roblox asks for comes from it.

/** Kept while the page is open, as the list rarely changes while you look at it. */
const IDS_TTL = 5 * MINUTE

const SORT_NAMES: Record<FriendSort, string> = {
	default: "Default order",
	status: "Online first",
	name: "Name A–Z",
	recent: "Recently online",
}

interface View {
	sort: FriendSort
	label: number | null
}

let page: Viewer | null = null
let view: View = { sort: "default", label: null }
let run = 0
const statusListeners = new Set<(text: string) => void>()
const idCache = new Map<UserId, { at: number; ids: Promise<UserId[] | null> }>()

let lastStatus = ""

const setStatus = (text: string) => {
	lastStatus = text
	statusListeners.forEach((listener) => listener(text))
}

const allIds = (viewer: Viewer): Promise<UserId[] | null> => {
	if (viewer.own) {
		return ownFriends.ids(viewer.me)
	}

	const kept = idCache.get(viewer.userId)

	if (kept && Date.now() - kept.at < IDS_TTL) {
		return kept.ids
	}

	const ids = friendIdsOf(viewer.userId)
	idCache.set(viewer.userId, { at: Date.now(), ids })
	void ids.then((found) => !found && idCache.delete(viewer.userId))
	return ids
}

const factsFor = async (ids: UserId[], sort: FriendSort): Promise<SortFacts> => {
	const needsPresence = sort === "status" || sort === "recent"

	const [presences, names, lastOnline] = await Promise.all([
		needsPresence ? presence.getMany(ids) : null,
		sort === "name" ? users.getMany(ids) : null,
		sort === "recent" ? getLastOnline(ids) : null,
	])

	return {
		...(presences
			? { presence: new Map([...presences].map(([id, found]) => [id, found.userPresenceType])) }
			: {}),
		...(names ? { names } : {}),
		...(lastOnline ? { lastOnline } : {}),
	}
}

/** Hands the page world the order to show, or nothing for Roblox's own. */
const apply = async () => {
	const token = ++run
	const viewer = page

	if (!viewer) {
		return
	}

	const { sort, label } = view

	if (sort === "default" && label === null) {
		setStatus("")
		injectScript.call("friendsListOrder", viewer.userId, null, false)
		return
	}

	// Holds Roblox's next page until the order is ready.
	injectScript.call("friendsListOrder", viewer.userId, null, true)
	setStatus(sort === "default" ? "Filtering…" : "Sorting…")

	const all = (await allIds(viewer))?.filter((id) => id > 0)

	if (token !== run) {
		return
	}

	if (!all) {
		setStatus("Couldn't load the whole list")
		injectScript.call("friendsListOrder", viewer.userId, null, false)
		return
	}

	const book = readLabels()
	const ids =
		label === null ? all : all.filter((id) => labelsOf(book, id).some((each) => each.id === label))
	const pinned = viewer.own && SETTINGS.get("profile.pinnedFriends") ? pinnedFriends() : []
	const facts = sort === "default" ? {} : await factsFor(ids, sort)

	if (token !== run) {
		return
	}

	const order = orderFriends(ids, sort, facts, pinned)
	setStatus(label === null ? "" : `${formatNumber(order.length)} of ${formatNumber(all.length)}`)
	injectScript.call("friendsListOrder", viewer.userId, order, false)
}

const setView = (change: Partial<View>) => {
	const next = { ...view, ...change }

	if (next.sort !== view.sort || next.label !== view.label) {
		view = next
		void apply()
	}
}

const onFriendsTab = () => !location.hash || /^#!\/friends(\/|$)/i.test(location.hash)

interface Choice<T> {
	value: T
	label: string
	color?: LabelColor
}

/** Roblox's filter chip with a menu of choices. It shows as pressed unless the first choice is picked. */
const dropdownChip = <T>(
	name: string,
	choices: () => Choice<T>[],
	current: () => T,
	pick: (value: T) => void,
) => {
	const element = chip({
		label: "",
		className: "btr-friends-view-chip",
		onClick: (event) => {
			event.stopPropagation()

			if (element.getAttribute("aria-expanded") === "true") {
				closeMenu()
				return
			}

			const items = choices().map((choice) => {
				const item = menuItem({
					label: choice.label,
					role: "menuitemcheckbox",
					onSelect: () => {
						closeMenu()
						pick(choice.value)
						update()
					},
				})

				item.setAttribute("aria-checked", String(choice.value === current()))

				if (choice.color) {
					item.firstElementChild?.after(labelDot(choice.color))
				}

				item.append(html`<span class="btr-glyph btr-glyph-check" aria-hidden="true"></span>`)
				return item
			})

			menu(element, items, { label: name, align: "start", className: "btr-friends-view-menu" })
		},
	})

	element.setAttribute("aria-haspopup", "menu")
	element.setAttribute("aria-expanded", "false")
	element.append(html`<span class="btr-glyph btr-glyph-chevron" aria-hidden="true"></span>`)

	const update = () => {
		const list = choices()
		const value = current()
		setChipLabel(element, list.find((choice) => choice.value === value)?.label ?? "")
		setChipPressed(element, value !== list[0]?.value)
	}

	update()
	return { element, update }
}

/** The bar the chips go in. Your own list uses Roblox's row and anyone else's gets one like it. */
const barFor = (header: Element): HTMLElement | null => {
	const roblox = find(header, ".chip-filters-container:not(.btr-friends-view-bar)")

	if (roblox) {
		let group = find(roblox, ":scope > .btr-friends-view")

		if (!group) {
			group = html`<span class="btr-friends-view flex items-center gap-small"></span>`
			const own = find(roblox, ":scope > [class*=btr-]")
			roblox.insertBefore(group, own)
		}

		return group
	}

	const subtitle = find(header, ".friends-subtitle")

	if (!subtitle) {
		return null
	}

	let bar = find(header, ".btr-friends-view-bar")

	if (!bar) {
		bar = html`<div class="chip-filters-container btr-friends-view-bar">
			<span class="btr-friends-view flex items-center gap-small"></span>
		</div>`
		subtitle.after(bar)
	}

	return req(bar, ".btr-friends-view")
}

const showStatus = (group: HTMLElement, signal: AbortSignal) => {
	let status = find(group, ".btr-friends-view-status")

	if (!status) {
		status = html`<span
			class="btr-friends-view-status text-body-medium content-muted"
			role="status"
		></span>`
		group.append(status)
	}

	const shown = status
	const listener = (text: string) => (shown.textContent = text)
	statusListeners.add(listener)
	listener(lastStatus)
	signal.addEventListener("abort", () => statusListeners.delete(listener), { once: true })
}

const start = async (ctx: FeatureContext) => {
	const viewer = await friendsViewer(ctx)

	if (!viewer || ctx.signal.aborted) {
		return null
	}

	if (page?.userId !== viewer.userId) {
		page = viewer
		view = { sort: "default", label: null }
	}

	return viewer
}

/** Puts a chip in the Friends tab's bar while the feature runs. */
const addChip = (ctx: FeatureContext, make: () => { element: HTMLElement; update: () => void }) => {
	const placed = new Set<HTMLElement>()

	ctx.watch("#friends-web-app .friends-content .container-header", (header) => {
		if (header.classList.contains("request-tab-header") || !onFriendsTab()) {
			return
		}

		const group = barFor(header)

		if (!group || (placed.size && [...placed].some((element) => group.contains(element)))) {
			return
		}

		const made = make()
		const status = find(group, ".btr-friends-view-status")
		group.insertBefore(made.element, status)
		placed.add(made.element)
		showStatus(group, ctx.signal)
	})

	ctx.signal.addEventListener("abort", () => {
		placed.forEach((element) => {
			const group = element.parentElement
			element.remove()

			if (group && !find(group, ".btr-friends-view-chip")) {
				group.closest(".btr-friends-view-bar")?.remove()
				group.remove()
			}
		})
	})
}

export const sortFriendsFeature = defineFeature({
	id: "sortFriends",
	settings: "profile.sortFriends",
	pages: "friends",
	async run(ctx) {
		if (!(await start(ctx))) {
			return
		}

		const saved = SETTINGS.get("profile.friendSort")
		const usable = (sort: FriendSort) => sort !== "recent" || !!SETTINGS.get("profile.lastSeen")
		const initial = FRIEND_SORTS.find((sort) => sort === saved && usable(sort)) ?? "default"

		addChip(ctx, () =>
			dropdownChip<FriendSort>(
				"Sort",
				() => FRIEND_SORTS.filter(usable).map((sort) => ({ value: sort, label: SORT_NAMES[sort] })),
				() => view.sort,
				(sort) => {
					SETTINGS.set("profile.friendSort", sort)
					setView({ sort })
				},
			),
		)

		setView({ sort: initial })
		ctx.signal.addEventListener("abort", () => setView({ sort: "default" }))
	},
})

export const labelFilterFeature = defineFeature({
	id: "labelFilter",
	settings: "profile.friendLabels",
	pages: "friends",
	async run(ctx) {
		if (!(await start(ctx))) {
			return
		}

		const chips = new Set<{ element: HTMLElement; update: () => void }>()

		const choices = (): Choice<number | null>[] => [
			{ value: null, label: "All labels" },
			...readLabels().labels.map((label) => ({
				value: label.id,
				label: label.name,
				color: label.color,
			})),
		]

		const refresh = () => {
			const labels = readLabels().labels

			if (view.label !== null && !labels.some((label) => label.id === view.label)) {
				setView({ label: null })
			}

			chips.forEach((made) => {
				made.update()
				made.element.hidden = !labels.length
			})
		}

		addChip(ctx, () => {
			const made = dropdownChip<number | null>(
				"Filter by label",
				choices,
				() => view.label,
				(label) => setView({ label }),
			)
			made.element.hidden = !readLabels().labels.length
			chips.add(made)
			return made
		})

		// A label given or taken away changes who the filter shows.
		const stop = onLabelsChange(() => {
			refresh()

			if (view.label !== null) {
				void apply()
			}
		})

		ctx.signal.addEventListener("abort", () => {
			stop()
			setView({ label: null })
		})
	},
})
