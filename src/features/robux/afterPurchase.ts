import { defineFeature } from "@/runtime/define"
import { loggedInUserPromise } from "@/runtime/user"
import { watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { RobuxToCash } from "@/features/robux/robuxToCash"
import { formatRobux, parseRobux, pickPrice, type ShownAmount } from "@/features/robux/amounts"
import { getBalance, onBalance } from "@/features/robux/balance"
import { findAll, req } from "@/dom/query"
import type { UserId } from "@/api/ids"

const LINE = "btr-robux-after"

/** Cash conversions ReBTRoblox appends to amounts. They are not part of the amount. */
const CASH = ".btr-robuxToCash, .btr-robuxToCash-tile, .btr-robuxToCash-big"

const ROBUX_ICON = ".icon-regular-robux, .icon-filled-robux, .icon-robux-16x16, .icon-robux-gray-16x16"

const isStruck = (element: Element, stop: Element): boolean => {
	for (let node: Element | null = element; node && node !== stop; node = node.parentElement) {
		if (
			node.matches("s, del, strike") ||
			getComputedStyle(node).textDecorationLine.includes("line-through")
		) {
			return true
		}
	}

	return false
}

const amountText = (holder: Element): string => {
	const copy = holder.cloneNode(true) as Element

	for (const cash of findAll(copy, CASH)) {
		cash.remove()
	}

	return copy.textContent ?? ""
}

const readPrice = (details: Element): number | null => {
	const amounts: ShownAmount[] = []

	for (const icon of findAll(details, ROBUX_ICON)) {
		const holder = icon.parentElement

		if (!holder || icon.closest(`.${LINE}`)) {
			continue
		}

		const robux = parseRobux(amountText(holder))

		if (robux !== null) {
			amounts.push({ robux, struck: isStruck(holder, details) })
		}
	}

	return pickPrice(amounts)
}

const makeLine = () =>
	html`<div class="${LINE} text-body-medium content-muted">
		Your balance after this transaction will be
		<span class="btr-robux-after-amount text-no-wrap content-default"
			><span
				aria-hidden="true"
				class="icon icon-regular-robux size-[var(--icon-size-small)] text-align-y-center margin-right-[2px]"
			></span
			><span class="btr-robux-after-value"></span><span class="btr-robuxToCash" hidden></span
		></span>
	</div>`

const fill = (line: Element, after: number) => {
	const value = req(line, ".btr-robux-after-value")
	const cash = req(line, ".btr-robuxToCash")
	const text = formatRobux(after)

	// Each write is a mutation the observer sees.
	if (value.textContent !== text) {
		value.textContent = text
	}

	const showCash = after > 0 && RobuxToCash.isEnabled()
	const cashText = showCash ? ` (${RobuxToCash.convert(after)})` : ""

	cash.hidden = !showCash
	if (cash.textContent !== cashText) {
		cash.textContent = cashText
	}
}

const track = (dialog: Element, userId: UserId) => {
	const line = makeLine()
	let scheduled = false

	const update = async () => {
		scheduled = false

		if (!dialog.isConnected) {
			stop()
			return
		}

		// The item's name and price sit next to its picture.
		const details = dialog.querySelector(".unified-modal-thumbnail-container")?.nextElementSibling
		const price = details ? readPrice(details) : null

		if (!details || price === null) {
			line.remove()
			return
		}

		const balance = await getBalance(userId)

		// A balance can't go below zero, so a price over it has no after to show.
		if (balance === null || balance < price || !dialog.isConnected) {
			line.remove()
			return
		}

		fill(line, balance - price)

		if (line.parentElement !== details) {
			details.append(line)
		}
	}

	const schedule = () => {
		if (!scheduled) {
			scheduled = true
			queueMicrotask(() => void update())
		}
	}

	const observer = new MutationObserver((records) => {
		// Changes to its own line aren't changes to the dialog.
		if (records.some((record) => !line.contains(record.target))) {
			schedule()
		}
	})

	const stopBalance = onBalance(schedule)

	const stop = () => {
		observer.disconnect()
		stopBalance()
		line.remove()
	}

	observer.observe(dialog, { childList: true, subtree: true, characterData: true })
	schedule()
}

export const initRobuxAfterPurchase = (userId: UserId): void => {
	// Not all these dialogs have the unified-purchase class, but all have this heading.
	const tracked = new WeakSet<Element>()

	watch("#rbx-unified-purchase-heading", (heading) => {
		const dialog = heading.closest("[role=dialog]")

		if (dialog && !tracked.has(dialog)) {
			tracked.add(dialog)
			track(dialog, userId)
		}
	})
}

// Roblox's purchase dialogs can open on any page.
export const robuxAfterPurchaseFeature = defineFeature({
	id: "robuxAfterPurchase",
	settings: "catalog.robuxAfterPurchase",
	pages: "www",
	live: false,
	async run() {
		const userId = await loggedInUserPromise

		if (userId > 0) {
			initRobuxAfterPurchase(userId)
		}
	},
})
