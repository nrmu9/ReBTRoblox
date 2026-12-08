import { html } from "@/dom/html"
import { stateLayer } from "@/ui/stateLayer"
import type { BtrClass } from "@/ui/types"
import { req } from "@/dom/query"
import { on } from "@/dom/events"

const CHIP =
	"relative clip group/interactable focus-visible:outline-focus disabled:outline-none cursor-pointer flex justify-center items-center radius-circle stroke-none padding-left-medium padding-right-medium height-800 text-label-medium gap-xsmall"
const OFF = ["bg-shift-300", "content-action-utility"]
const ON = ["bg-inverse-surface-0", "content-inverse-emphasis"]

export interface ChipOptions {
	label: string
	/** Makes it a toggle, shown the way Roblox shows its picked filter. */
	pressed?: boolean
	/** Sits before the label, such as an icon. */
	leading?: Node
	className?: BtrClass
	onClick?: (ev: MouseEvent) => void
}

/** Roblox's round filter chip, as on the friends page. */
export const chip = (options: ChipOptions): HTMLButtonElement => {
	const element = html<HTMLButtonElement>`<button type="button" class="${CHIP} ${OFF.join(" ")}">
		<span class="padding-y-xsmall text-no-wrap text-truncate-end btr-chip-label">${options.label}</span>
	</button>`

	element.prepend(stateLayer())

	if (options.leading) {
		req(element, "> .btr-chip-label").before(options.leading)
	}

	if (options.pressed !== undefined) {
		setChipPressed(element, options.pressed)
	}

	if (options.className) {
		element.classList.add(options.className)
	}

	if (options.onClick) {
		on(element, "click", options.onClick)
	}

	return element
}

export const setChipPressed = (element: HTMLButtonElement, pressed: boolean): void => {
	element.setAttribute("aria-pressed", String(pressed))
	element.classList.remove(...(pressed ? OFF : ON))
	element.classList.add(...(pressed ? ON : OFF))
}

export const setChipLabel = (element: HTMLElement, label: string): void => {
	req(element, ".btr-chip-label").textContent = label
}
