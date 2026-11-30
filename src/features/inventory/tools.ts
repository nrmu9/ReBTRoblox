import { api } from "@/api"
import { defineFeature } from "@/runtime/define"
import { loggedInUserPromise } from "@/runtime/user"
import { watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { openBulkDialog, type BulkItem } from "@/features/bulk/dialog"
import { sendWrite, type WriteAnswer } from "@/features/bulk/run"
import { alertButton, checkMark, chip, countText, setChecked, setLabel } from "@/features/bulk/select"
import { setChipPressed } from "@/ui/chip"
import {
	isBadgeType,
	isOwnInventory,
	madeByRoblox,
	parseItemLink,
	REMOVABLE_TYPES,
	type Removable,
} from "@/features/inventory/removable"
import { on } from "@/dom/events"
import { findAll, req } from "@/dom/query"

// Roblox states no limit for deleting; this keeps a long list from looking like a burst.
const REMOVE_GAP = 600

const ROOT = "#inventory-container"
const CARDS = "#assetsItems > li.item-card"

// A 200 that lists errors fails the endpoint's parse, so it counts as a failure.
const removeItem = (item: Removable): Promise<WriteAnswer> =>
	sendWrite(() =>
		item.kind === "badge"
			? api.inventory.deleteBadge({ badgeId: item.id })
			: api.inventory.deleteAsset({ assetId: item.id }),
	)

const keyOf = (item: Removable) => `${item.kind}:${item.id}`

const targetOf = (card: Element): Removable | null => {
	const link = card.querySelector<HTMLAnchorElement>(".item-card-link")
	const creator = card.querySelector<HTMLAnchorElement>(".creator-name")

	if (!link || (creator && madeByRoblox(creator.href))) {
		return null
	}

	return parseItemLink(link.href)
}

// Roblox keeps the category's asset type here for its recommendations.
const currentType = () =>
	Number(
		document
			.querySelector(`${ROOT} #item-recommendations-container`)
			?.getAttribute("data-recommendation-subtype"),
	)

export const initInventoryTools = (): void => {
	const selected = new Map<number, BulkItem & { icon: string }>()
	const removed = new Set<string>()
	let assetType = Number.NaN
	let selecting = false
	let lastIndex = -1

	const toggle = chip("Select")
	toggle.classList.add("btr-bulk-toggle", "btr-it-toggle")
	toggle.hidden = true

	const bar = html`<div class="btr-bulk-bar btr-it-bar flex flex-wrap items-center gap-small" hidden>
		<span class="btr-bulk-count text-label-medium content-default"></span>
		<span class="btr-bulk-picks flex flex-wrap items-center gap-small"></span>
		<span class="text-caption-medium content-muted">Shift-click to pick a range</span>
	</div>`
	const remove = alertButton("Remove")
	bar.append(remove)

	const cards = () => findAll<HTMLElement>(document, CARDS)
	const nouns = () =>
		isBadgeType(assetType) ? (["badge", "badges"] as const) : (["item", "items"] as const)

	const refresh = () => {
		const [one, many] = nouns()
		req(bar, ".btr-bulk-count").textContent = `${countText(selected.size, one, many)} selected`
		setLabel(remove, selected.size ? `Remove ${selected.size.toLocaleString()}` : "Remove")
		remove.disabled = !selected.size
		let pickable = false

		for (const card of cards()) {
			const target = targetOf(card)
			const picked = !!target && selected.has(target.id)
			pickable ||= !!target && !removed.has(keyOf(target))

			card.classList.toggle("btr-bulk-selected", picked)
			card.classList.toggle("btr-bulk-removed", !!target && removed.has(keyOf(target)))
			card.classList.toggle("btr-bulk-locked", selecting && !target)
			setChecked(card.querySelector(".btr-bulk-check"), picked)
		}

		// Hidden when nothing on this page could be picked, like Roblox's own shirts.
		toggle.hidden = !REMOVABLE_TYPES.has(assetType) || (!selecting && !pickable)
	}

	const setSelecting = (active: boolean) => {
		selecting = active && REMOVABLE_TYPES.has(assetType)
		setChipPressed(toggle, selecting)
		setLabel(toggle, selecting ? "Done" : "Select")
		bar.hidden = !selecting
		document.querySelector(ROOT)?.classList.toggle("btr-bulk-selecting", selecting)
		lastIndex = -1

		if (!selecting) {
			selected.clear()
		}

		refresh()
	}

	const pick = (card: HTMLElement, active: boolean) => {
		const target = targetOf(card)

		if (!target || removed.has(keyOf(target))) {
			return
		}

		if (active) {
			selected.set(target.id, {
				id: target.id,
				name: card.querySelector(".item-card-name")?.textContent?.trim() || `Item ${target.id}`,
				icon: card.querySelector<HTMLImageElement>(".item-card-thumb img")?.src ?? "",
			})
		} else {
			selected.delete(target.id)
		}
	}

	const onCardClick = (card: HTMLElement, range: boolean) => {
		const list = cards()
		const index = list.indexOf(card)
		const target = targetOf(card)

		if (index < 0 || !target) {
			return
		}

		const active = !selected.has(target.id)

		if (range && lastIndex >= 0 && lastIndex < list.length) {
			const [from, to] = index < lastIndex ? [index, lastIndex] : [lastIndex, index]

			for (const other of list.slice(from, to + 1)) {
				pick(other, active)
			}
		} else {
			pick(card, active)
		}

		lastIndex = index
		refresh()
	}

	const pageButton = chip("This page")
	on(pageButton, "click", () => {
		for (const card of cards()) {
			pick(card, true)
		}

		refresh()
	})

	const noneButton = chip("None")
	on(noneButton, "click", () => {
		selected.clear()
		refresh()
	})

	req(bar, ".btr-bulk-picks").append(pageButton, noneButton)

	const removeIntro = (kind: "badge" | "asset", count: number) => {
		const [them, they] = count === 1 ? ["it", "It"] : ["them", "They"]
		const each = count === 1 ? "it" : "each one"

		return kind === "badge"
			? `${they}'ll be removed from your inventory. To get ${them} back, you'd have to earn ${each} again in its experience.`
			: `${they}'ll be deleted from your inventory. To get ${them} back, you'd have to get ${each} again.`
	}

	const confirm = () => {
		const kind = isBadgeType(assetType) ? "badge" : "asset"
		const [one, many] = nouns()
		const items = [...selected.values()]

		openBulkDialog({
			title: `Remove ${countText(items.length, one, many)}?`,
			noun: [one, many],
			intro: removeIntro(kind, items.length),
			action: "Remove",
			doing: "Removing",
			done: "Removed",
			items: items.map(({ id, name }) => ({ id, name })),
			icons: Promise.resolve(new Map(items.map((item) => [item.id, item.icon]))),
			gap: REMOVE_GAP,
			write: (item) => removeItem({ id: item.id, kind }),
			onItemDone: (item) => {
				removed.add(keyOf({ id: item.id, kind }))
				selected.delete(item.id)
				refresh()
			},
			onFinish: refresh,
		})
	}

	on(remove, "click", () => {
		if (selected.size) {
			confirm()
		}
	})

	on(toggle, "click", () => setSelecting(!selecting))

	const sync = () => {
		const type = currentType()

		if (type !== assetType) {
			assetType = type
			selected.clear()
			setSelecting(selecting)
		} else {
			refresh()
		}
	}

	let queued = false
	// Our own label updates are skipped, or each refresh would start another.
	const changes = new MutationObserver((records) => {
		if (records.every((record) => toggle.contains(record.target) || bar.contains(record.target))) {
			return
		}

		if (!queued) {
			queued = true
			queueMicrotask(() => {
				queued = false
				sync()
			})
		}
	})

	// Roblox reuses the cards when paging or changing category, giving each another item.
	watch(ROOT, (root) =>
		changes.observe(root, {
			subtree: true,
			childList: true,
			attributeFilter: ["href", "data-recommendation-subtype"],
		}),
	)

	watch(`${ROOT} .current-items > .container-header`, (header) => {
		header.querySelector(".assets-explorer-title")?.after(toggle)
		header.after(bar)
		sync()
	})

	watch(CARDS, (card) => {
		const box = card.querySelector(".item-card-container")

		if (box && !box.querySelector(":scope > .btr-bulk-check")) {
			box.append(checkMark())
		}
	})

	// While picking, a click on a card picks it instead of opening the item.
	document.addEventListener(
		"click",
		(ev) => {
			const card = selecting && (ev.target as Element).closest?.<HTMLElement>(CARDS)

			if (card) {
				ev.preventDefault()
				ev.stopPropagation()
				onCardClick(card, ev.shiftKey)
			}
		},
		{ capture: true },
	)
}

/** Select and remove items on your own inventory page; not in the profile's embedded copy. */
export const inventoryToolsFeature = defineFeature({
	id: "inventoryTools",
	pages: "inventory",
	live: false,
	async run() {
		const me = await loggedInUserPromise

		if (window.parent === window && me > 0 && isOwnInventory(location.pathname, me)) {
			initInventoryTools()
		}
	},
})
