import { html } from "@/dom/html"
import { chip as uiChip } from "@/ui/chip"
import { STATE_LAYER } from "@/ui/stateLayer"
import { req } from "@/dom/query"

/** Roblox's filter chip, as on the friends page; pressed shows it the way Roblox shows its picked one. */
export const chip = (label: string): HTMLButtonElement =>
	uiChip({ label, pressed: false, className: "btr-bulk-chip" })

/** For a chip or the alert button. */
export const setLabel = (button: HTMLElement, label: string): void => {
	req(button, ".text-no-wrap").textContent = label
}

/** Roblox's alert button, for the action itself. */
export const alertButton = (label: string): HTMLButtonElement =>
	html<HTMLButtonElement>`<button
		type="button"
		class="foundation-web-button relative clip group/interactable focus-visible:outline-focus disabled:outline-none cursor-pointer flex items-center justify-center stroke-none select-none radius-medium text-label-medium height-800 padding-x-medium bg-system-alert btr-bulk-go"
		disabled
	>
		<div aria-hidden="true" class="${STATE_LAYER}"></div>
		<span class="text-no-wrap text-truncate-end">${label}</span>
	</button>`

/** A round tick in a card's corner, shown only while picking; a key press clicks it like the card's own click does. */
export const checkMark = (name?: string | null): HTMLElement => {
	const mark = html`<span
		class="btr-bulk-check bg-surface-100"
		role="checkbox"
		aria-checked="false"
		aria-label="${name ? `Select ${name}` : "Select"}"
		tabindex="0"
	>
		<span class="icon icon-regular-check" aria-hidden="true"></span>
	</span>`

	mark.addEventListener("keydown", (ev) => {
		if (ev.key === " " || ev.key === "Enter") {
			ev.preventDefault()
			mark.click()
		}
	})

	return mark
}

export const setChecked = (element: Element | null | undefined, checked: boolean): void => {
	element?.setAttribute("aria-checked", String(checked))
	element?.classList.toggle("bg-system-emphasis", checked)
	element?.classList.toggle("bg-surface-100", !checked)
}

export const countText = (count: number, one: string, many: string): string =>
	`${count.toLocaleString()} ${count === 1 ? one : many}`

/** What the bar says, e.g. "3 friends selected". */
export const selectedText = (count: number, [one, many]: readonly [string, string]): string =>
	`${countText(count, one, many)} selected`

export interface BulkBar {
	bar: HTMLElement
	/** Picks what's on screen; the tool wires it up. */
	page: HTMLButtonElement
	none: HTMLButtonElement
	/** For a status line or a hint, after the chips. */
	note: HTMLElement
	go: HTMLButtonElement
	/** Sets the count and the action button for this many picked. */
	update: (count: number, noun: readonly [string, string]) => void
}

/** The bar every bulk tool shows while picking: count, This page, the tool's own chips, None, then the action. */
export const bulkBar = (action: string, extra: readonly HTMLElement[] = []): BulkBar => {
	const bar = html`<div class="btr-bulk-bar flex flex-wrap items-center gap-small" hidden>
		<span class="btr-bulk-count text-label-medium content-default"></span>
		<span class="btr-bulk-picks flex flex-wrap items-center gap-small"></span>
		<span class="btr-bulk-note text-caption-medium content-muted"></span>
	</div>`
	const page = chip("This page")
	const none = chip("None")
	const go = alertButton(action)

	req(bar, ".btr-bulk-picks").append(page, ...extra, none)
	bar.append(go)

	return {
		bar,
		page,
		none,
		note: req(bar, ".btr-bulk-note"),
		go,
		update: (count, noun) => {
			req(bar, ".btr-bulk-count").textContent = selectedText(count, noun)
			setLabel(go, count ? `${action} ${count.toLocaleString()}` : action)
			go.disabled = !count
		},
	}
}
