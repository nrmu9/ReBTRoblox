import { html } from "@/core/html"
import { stateLayer } from "@/ui/stateLayer"
import { iconClass, type BtrClass, type Icon, type IconSize } from "@/ui/types"
import { on } from "@/core/events"

/** Roblox Foundation's button looks; alertText is a standard button with red text, for removals. */
export type ButtonVariant = "emphasis" | "standard" | "alert" | "alertText"
export type ButtonSize = "xsmall" | "small" | "medium"

const BASE =
	"foundation-web-button relative clip group/interactable focus-visible:outline-focus disabled:outline-none cursor-pointer flex items-center justify-center stroke-none padding-y-none select-none radius-medium"

const VARIANTS = {
	emphasis: "bg-action-emphasis content-action-emphasis",
	standard: "bg-action-standard content-action-standard",
	// Roblox has no content class for text on its alert colour; css gives it white.
	alert: "bg-system-alert btr-button-alert",
	alertText: "bg-action-standard content-system-alert",
} as const satisfies Record<ButtonVariant, string>

const SIZES = {
	xsmall: "text-label-small height-600 padding-x-small",
	small: "text-label-small height-800 padding-x-small",
	medium: "text-label-medium height-1000 padding-x-medium",
} as const satisfies Record<ButtonSize, string>

const ICON_SIZES = { xsmall: "small", small: "small", medium: "medium" } as const satisfies Record<
	ButtonSize,
	IconSize
>

export interface ButtonOptions {
	/** Text, or nodes such as a Robux amount, which then sit in a row. */
	label: string | Node
	variant?: ButtonVariant
	size?: ButtonSize
	icon?: Icon
	/** Shares the row's width with the other filled buttons. */
	fill?: boolean
	disabled?: boolean
	className?: BtrClass
	onClick?: (ev: MouseEvent) => void
}

const labelOf = (label: string | Node) => {
	if (typeof label === "string") {
		return html`<span class="text-truncate-end text-no-wrap">${label}</span>`
	}

	const span = html`<span class="flex items-center gap-xsmall text-truncate-end text-no-wrap"></span>`
	span.append(label)
	return span
}

export const button = (options: ButtonOptions): HTMLButtonElement => {
	const size = options.size ?? "medium"
	const element = html<HTMLButtonElement>`<button
		type="button"
		class="${BASE} ${SIZES[size]} ${VARIANTS[options.variant ?? "standard"]}"
	></button>`

	element.append(stateLayer())

	if (options.icon) {
		element.append(
			html`<span aria-hidden="true" class="${iconClass(options.icon, ICON_SIZES[size])}"></span>`,
		)
	}

	element.append(labelOf(options.label))
	element.classList.toggle("btr-button-fill", !!options.fill)
	element.disabled = !!options.disabled

	if (options.className) {
		element.classList.add(options.className)
	}

	if (options.onClick) {
		on(element, "click", options.onClick)
	}

	return element
}

/** Replaces a button's label, keeping its state layer and icon. */
export const setButtonLabel = (element: HTMLButtonElement, label: string | Node): void => {
	element.lastElementChild?.replaceWith(labelOf(label))
}

export type IconButtonSize = "small" | "medium"

const ICON_BUTTON =
	"foundation-web-icon-button relative clip group/interactable focus-visible:outline-focus disabled:outline-none cursor-pointer flex items-center justify-center padding-none stroke-none select-none radius-medium bg-action-standard"

const ICON_BUTTON_SIZES = {
	small: { button: "size-800", icon: "size-500" },
	medium: { button: "size-1000", icon: "size-600" },
} as const satisfies Record<IconButtonSize, { button: string; icon: string }>

export interface IconButtonOptions {
	icon: Icon
	/** Read out and shown on hover. */
	label: string
	size?: IconButtonSize
	className?: BtrClass
	onClick?: (ev: MouseEvent) => void
}

/** Roblox's square icon button, such as the one beside Join. */
export const iconButton = (options: IconButtonOptions): HTMLButtonElement => {
	const sizes = ICON_BUTTON_SIZES[options.size ?? "medium"]
	const element = html<HTMLButtonElement>`<button
		type="button"
		class="${ICON_BUTTON} ${sizes.button}"
		aria-label="${options.label}"
		title="${options.label}"
	>
		<span class="icon icon-${options.icon} ${sizes.icon} content-action-standard"></span>
	</button>`

	element.prepend(stateLayer())

	if (options.className) {
		element.classList.add(options.className)
	}

	if (options.onClick) {
		on(element, "click", options.onClick)
	}

	return element
}

const ROUND =
	"flex stroke-none bg-none cursor-pointer relative clip group/interactable focus-visible:outline-focus padding-small radius-circle"

export interface RoundButtonOptions {
	icon: Icon
	label: string
	size?: IconSize
	className?: BtrClass
	onClick?: (ev: MouseEvent) => void
}

/** A bare round icon button, as Roblox uses for close and back. */
export const roundButton = (options: RoundButtonOptions): HTMLButtonElement => {
	const element = html<HTMLButtonElement>`<button
		type="button"
		class="${ROUND}"
		aria-label="${options.label}"
	>
		<span class="${iconClass(options.icon, options.size ?? "medium")}"></span>
	</button>`

	element.prepend(stateLayer())

	if (options.className) {
		element.classList.add(options.className)
	}

	if (options.onClick) {
		on(element, "click", options.onClick)
	}

	return element
}

/** Roblox's dialog close button, which sits in the corner on a tinted circle. */
export const dialogCloseButton = (onClick: () => void): HTMLButtonElement => {
	const element = roundButton({ icon: "regular-x", label: "Close", onClick })
	element.classList.add("foundation-web-close-affordance", "bg-over-media-100")
	return element
}
