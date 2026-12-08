import { observe, watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { backgroundScript } from "@/platform/messaging"
import { formatNumber, must } from "@/util"
import type { PendingSoon } from "@/features/spending/earnData"
import { onScanChange } from "@/features/spending/ui"
import { HOUR } from "@/util/time"
import type { GroupId, UserId } from "@/api/ids"

// Worked out from how long past sales were held, so not certain.
const LABEL = "Likely available within 24 hours"

const amountOf = (cell: Element | undefined): number =>
	Number((cell?.textContent ?? "").replace(/[^\d]/g, "")) || 0

const deepest = (element: Element): Element => {
	let target = element
	let only = target.firstElementChild

	while (target.children.length === 1 && only) {
		target = only
		only = target.firstElementChild
	}

	return target
}

// The number is the innermost element holding only digits, as Roblox wraps it differently on each page.
const numberHolder = (cell: Element): Element => {
	const all = cell.getElementsByTagName("*")

	for (let i = all.length - 1; i >= 0; i--) {
		const element = all[i]

		if (element && !element.children.length && /^[\d,.\s]+$/.test(element.textContent ?? "")) {
			return element
		}
	}

	return cell
}

const stripAttributes = (node: Element) => {
	for (let i = node.attributes.length - 1; i >= 0; i--) {
		const name = node.attributes[i]?.name ?? ""

		if (name.startsWith("ng-") || name === "id") {
			node.removeAttribute(name)
		}
	}
}

// Index loops, as Firefox's content scripts can't spread DOM collections.
const stripAngular = (element: Element) => {
	stripAttributes(element)
	const all = element.getElementsByTagName("*")

	for (let i = 0; i < all.length; i++) {
		const element = all[i]

		if (element) {
			stripAttributes(element)
		}
	}
}

const formatWhen = (at: number, now: number): string =>
	at <= now
		? "any time now"
		: `about ${new Date(at).toLocaleString(undefined, {
				weekday: new Date(at).getDate() !== new Date(now).getDate() ? "short" : undefined,
				hour: "numeric",
				minute: "2-digit",
			})}`

const formatHold = (ms: number): string => {
	const allHours = Math.round(ms / HOUR)
	const days = Math.floor(allHours / 24)
	const hours = allHours % 24
	return [
		days ? `${days} day${days === 1 ? "" : "s"}` : "",
		hours ? `${hours} hour${hours === 1 ? "" : "s"}` : "",
	]
		.filter(Boolean)
		.join(" ")
}

interface Shown {
	amount: string
	when: string
	title: string
}

export const describe = (soon: PendingSoon | null, checking: boolean, now: number): Shown | null => {
	if (!soon) {
		return checking ? { amount: "…", when: "", title: "Reading your pending sales" } : null
	}

	if (!soon.pending) {
		return null
	}

	if (soon.hold === null) {
		return {
			amount: "Unknown",
			when: "",
			title: "Roblox hasn't released enough of these sales yet to tell how long it holds them",
		}
	}

	const title = `Worked out from how long Roblox held past sales. That was about ${formatHold(soon.hold)}`

	if (!soon.robux) {
		return {
			amount: "0",
			when: soon.next ? `next ${formatWhen(soon.next, now)}` : "",
			title,
		}
	}

	return {
		amount: formatNumber(soon.robux),
		when: soon.first ? `from ${formatWhen(soon.first, now)}` : "",
		title,
	}
}

/** A copy of Roblox's own Pending Robux row, so it matches on both its pages. */
const makeRow = (pendingRow: HTMLTableRowElement) => {
	const row = pendingRow.cloneNode(true) as HTMLTableRowElement
	stripAngular(row)
	row.classList.add("btr-pending-soon")

	const label = deepest(must(row.cells[0], "label cell"))
	label.textContent = LABEL
	const when = html`<span class="btr-pending-soon-when" style="margin-left: 6px; font-size: 12px"></span>`
	label.append(when)
	const amount = numberHolder(must(row.cells[1], "amount cell"))

	return {
		row,
		show(shown: Shown) {
			amount.textContent = shown.amount
			when.textContent = shown.when
			when.hidden = !shown.when
			row.title = shown.title
		},
	}
}

type Load = (refresh: boolean) => Promise<{ soon: PendingSoon | null; checking: boolean } | null>
type OnChange = (reload: () => void) => void

const start = (pendingRow: HTMLTableRowElement, signal: AbortSignal, load: Load, onChange?: OnChange) => {
	const { row, show } = makeRow(pendingRow)
	let asked = 0

	const render = async (refresh: boolean) => {
		const ask = ++asked
		const answer = await load(refresh)

		if (ask !== asked || signal.aborted) {
			return
		}

		const shown = answer && describe(answer.soon, answer.checking, Date.now())

		if (!shown) {
			row.remove()
			return
		}

		show(shown)

		if (pendingRow.isConnected && row.previousElementSibling !== pendingRow) {
			pendingRow.after(row)
		}
	}

	show({ amount: "…", when: "", title: "Reading your pending sales" })
	pendingRow.after(row)
	void render(true)
	onChange?.(() => void render(false))
}

/** Roblox's own total says whether anything is pending, so nothing is read while it's 0. */
const attach = (pendingRow: HTMLTableRowElement, signal: AbortSignal, load: Load, onChange?: OnChange) => {
	const cell = pendingRow.cells[1]
	let started = false

	if (!cell) {
		return
	}

	// The total shows 0, or nothing on the community page, until Roblox's answer arrives.
	const check = () => {
		if (started || signal.aborted || !amountOf(cell)) {
			return
		}

		started = true
		stop()
		start(pendingRow, signal, load, onChange)
	}

	const stop = observe(cell, { subtree: true, childList: true, characterData: true }, check, { signal })
	check()
}

export const initPendingSoon = (userId: UserId, signal: AbortSignal): void => {
	watch(
		"#transactions-web-app td.summary-transaction-pending-text",
		(cell) => {
			const pendingRow = cell.closest("tr")

			if (!pendingRow || pendingRow.classList.contains("btr-pending-soon")) {
				return
			}

			attach(
				pendingRow,
				signal,
				async (refresh) => {
					const answer = await backgroundScript.ask("earningsPending", { userId, refresh })
					return answer
						? { soon: answer.checkedAt ? answer : null, checking: answer.checking }
						: null
				},
				(reload) => onScanChange(userId, reload, signal),
			)
		},
		{ signal },
	)
}

export const initGroupPendingSoon = (groupId: GroupId, signal: AbortSignal): void => {
	watch(
		`span[ng-bind="$ctrl.revenueSummary.pendingRobux | number"]`,
		(span) => {
			const pendingRow = span.closest("tr")

			if (!pendingRow || pendingRow.classList.contains("btr-pending-soon")) {
				return
			}

			attach(pendingRow, signal, async () => {
				const soon = await backgroundScript.ask("groupPending", groupId)
				return { soon: soon ?? null, checking: false }
			})
		},
		{ signal },
	)
}
