import { html } from "@/core/html"

const STATE_LAYER =
	"absolute inset-[0] transition-colors group-hover/interactable:bg-[var(--color-state-hover)] group-active/interactable:bg-[var(--color-state-press)] group-disabled/interactable:bg-none"
const CHIP =
	"relative clip group/interactable focus-visible:outline-focus disabled:outline-none cursor-pointer flex justify-center items-center radius-circle stroke-none padding-left-medium padding-right-medium height-800 text-label-medium btr-bulk-chip"
const CHIP_OFF = ["bg-shift-300", "content-action-utility"]
const CHIP_ON = ["bg-inverse-surface-0", "content-inverse-emphasis"]

/** Roblox's filter chip, as on the friends page; pressed shows it the way Roblox shows its picked one. */
export const chip = (label: string): HTMLButtonElement => {
	const button = html<HTMLButtonElement>`<button
		type="button"
		class="${CHIP} ${CHIP_OFF.join(" ")}"
		aria-pressed="false"
	>
		<div aria-hidden="true" class="${STATE_LAYER}"></div>
		<span class="padding-y-xsmall text-no-wrap text-truncate-end">${label}</span>
	</button>`

	return button
}

export const setChipPressed = (button: HTMLButtonElement, pressed: boolean): void => {
	button.setAttribute("aria-pressed", String(pressed))
	button.classList.remove(...(pressed ? CHIP_OFF : CHIP_ON))
	button.classList.add(...(pressed ? CHIP_ON : CHIP_OFF))
}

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
