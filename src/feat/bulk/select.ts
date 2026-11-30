import { html } from "@/core/html"
import { chip as uiChip, setChipPressed as uiSetChipPressed } from "@/ui/chip"
import { STATE_LAYER } from "@/ui/stateLayer"

/** Roblox's filter chip, as on the friends page; pressed shows it the way Roblox shows its picked one. */
export const chip = (label: string): HTMLButtonElement =>
	uiChip({ label, pressed: false, className: "btr-bulk-chip" })

/** @deprecated use setChipPressed from @/ui/chip */
export const setChipPressed = uiSetChipPressed

/** For a chip or the alert button. */
export const setLabel = (button: HTMLElement, label: string): void => {
	button.$req(".text-no-wrap").textContent = label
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

/** A round tick in a card's corner, shown only while picking. */
export const checkMark = (): HTMLElement =>
	html`<span class="btr-bulk-check bg-surface-100" role="checkbox" aria-checked="false" aria-label="Select">
		<span class="icon icon-regular-check" aria-hidden="true"></span>
	</span>`

export const setChecked = (element: Element | null | undefined, checked: boolean): void => {
	element?.setAttribute("aria-checked", String(checked))
	element?.classList.toggle("bg-system-emphasis", checked)
	element?.classList.toggle("bg-surface-100", !checked)
}

export const countText = (count: number, one: string, many: string): string =>
	`${count.toLocaleString()} ${count === 1 ? one : many}`
