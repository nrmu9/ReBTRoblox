import { watch } from "@/core/hook"
import { html } from "@/core/html"
import { RobuxToCash } from "@/feat/robuxToCash"
import { formatRobux, parseRobux, pickPrice, type ShownAmount } from "@/feat/robux/amounts"
import { getBalance, onBalance } from "@/feat/robux/balance"

// Robux After Purchase: Roblox's purchase dialog used to say what your balance
// would be after buying, and its new one doesn't. This puts that line back,
// under the price, in every dialog of that kind: items, bundles, game passes
// and anything else Roblox sells through it. The price is read from the
// dialog itself, so a sale or a Roblox Plus discount is what gets counted, and
// it follows the dialog when the price changes.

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

/** The text an icon's amount is written in, without any cash conversion after it. */
const amountText = (holder: Element): string => {
	const copy = holder.cloneNode(true) as Element

	for (const cash of copy.querySelectorAll(CASH)) {
		cash.remove()
	}

	return copy.textContent ?? ""
}

/** The price in a dialog's item details, or null when it shows none, such as for a free item. */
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
	const amount = line.$req(".btr-robux-after-amount")
	const value = line.$req(".btr-robux-after-value")
	const cash = line.$req<HTMLElement>(".btr-robuxToCash")
	const text = formatRobux(after)

	// Only changed when it differs, as each change is a mutation the dialog's
	// observer sees.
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

/** Adds the balance after buying to each of Roblox's purchase dialogs. */
export const initRobuxAfterPurchase = (userId: number): void => {
	// Some of these dialogs carry Roblox's unified-purchase class and some don't,
	// but all have this heading.
	// A dialog draws a new heading when it changes step, and is followed once.
	const tracked = new WeakSet<Element>()

	watch("#rbx-unified-purchase-heading", (heading) => {
		const dialog = heading.closest("[role=dialog]")

		if (dialog && !tracked.has(dialog)) {
			tracked.add(dialog)
			track(dialog, userId)
		}
	})
}
