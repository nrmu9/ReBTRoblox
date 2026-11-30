import { defineFeature } from "@/runtime/define"
import { loggedInUserPromise } from "@/runtime/user"
import { watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { RobuxToCash } from "@/features/robux/robuxToCash"
import { formatRobux, parseRobux, pickPrice, type ShownAmount } from "@/features/robux/amounts"
import { getBalance, onBalance } from "@/features/robux/balance"
import { req } from "@/dom/query"

const LINE = "btr-robux-after"

/** The cash conversion ReBTRoblox adds after amounts, which isn't part of them. */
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

	for (const cash of copy.querySelectorAll(CASH)) {
		cash.remove()
	}

	return copy.textContent ?? ""
}

const readPrice = (details: Element): number | null => {
	const amounts: ShownAmount[] = []

	for (const icon of details.querySelectorAll(ROBUX_ICON)) {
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
	const amount = req(line, ".btr-robux-after-amount")
	const value = req(line, ".btr-robux-after-value")
	const cash = req<HTMLElement>(line, ".btr-robuxToCash")
	const text = formatRobux(after)

	// Only changed when it differs, as each change is a mutation the observer sees.
	if (value.textContent !== text) {
		value.textContent = text
	}

	amount.classList.toggle("content-default", after >= 0)
	amount.classList.toggle("content-system-alert", after < 0)

	const showCash = after > 0 && RobuxToCash.isEnabled()
	const cashText = showCash ? ` (${RobuxToCash.convert(after)})` : ""

	cash.hidden = !showCash
	if (cash.textContent !== cashText) {
		cash.textContent = cashText
	}
}

const track = (dialog: Element, userId: number) => {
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

		if (balance === null || !dialog.isConnected) {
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
		// Its own line changing isn't the dialog changing.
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

export const initRobuxAfterPurchase = (userId: number): void => {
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
