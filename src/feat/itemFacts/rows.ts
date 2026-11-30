import { html } from "@/core/html"
import { watch } from "@/core/watch"
import { clockFormat } from "@/feat/clock"
import { req, find } from "@/core/query"
import { dateFormat } from "@/core/date"

const ORDER = ["bundle", "price", "owned", "equipped", "friends"] as const

export type FactKey = (typeof ORDER)[number]

export type ShowFact = (key: FactKey, label: string, value: Node | string) => void

export const formatFactDate = (time: number): string =>
	dateFormat(new Date(time), `MMM DD, YYYY ${clockFormat(true)}`)

const factRow = (key: FactKey, label: string, value: Node | string) => {
	const row = html`<div class="clearfix item-info-row-container btr-item-fact" data-btr-fact="${key}">
		<div class="font-header-1 text-subheader text-label text-overflow row-label">${label}</div>
		<span class="font-body text btr-item-fact-value"></span>
	</div>`

	req(row, ".btr-item-fact-value").append(value)
	return row
}

// Before the description, so the short facts stay together above it.
const place = (details: Element, key: FactKey, row: HTMLElement) => {
	const later = ORDER.slice(ORDER.indexOf(key) + 1)
	const next =
		later.map((other) => find(details, `>.btr-item-fact[data-btr-fact="${other}"]`)).find(Boolean) ??
		find(details, ">.toggle-target")

	if (next) {
		next.before(row)
	} else {
		details.append(row)
	}
}

/** Shows facts in the details list, again whenever Roblox draws the list anew. */
export const factRows = (signal: AbortSignal): ShowFact => {
	const rows = new Map<FactKey, HTMLElement>()
	let details: Element | null = null

	watch(
		"#item-details",
		(element) => {
			details = element
			for (const [key, row] of rows) {
				place(element, key, row)
			}
		},
		{ signal },
	)

	signal.addEventListener("abort", () => {
		for (const row of rows.values()) {
			row.remove()
		}
	})

	return (key, label, value) => {
		if (signal.aborted) {
			return
		}

		rows.get(key)?.remove()
		const row = factRow(key, label, value)
		rows.set(key, row)

		if (details?.isConnected) {
			place(details, key, row)
		}
	}
}
