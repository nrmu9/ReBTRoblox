import { html } from "@/dom/html"
import { on } from "@/dom/events"
import { STATE_LAYER } from "@/ui/stateLayer"
import type { BtrClass } from "@/ui/types"

/** Outlines in the style of Roblox's regular icons, for the item tools Roblox has no icon for. */
const GLYPHS = {
	explorer: "M4 4h5v5H4zM6.5 9v8.5H13M6.5 12H13M13 9.5h7v5h-7zM13 15h7v5h-7z",
	download: "M12 4v11M7.5 10.5 12 15l4.5-4.5M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15",
	content:
		"M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM4 17l5-5 4 4 2.5-2.5L20 18M16.5 9a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0z",
} as const

export type ToolGlyph = keyof typeof GLYPHS

const BUTTON =
	"relative clip group/interactable focus-visible:outline-focus flex items-center justify-center cursor-pointer padding-small radius-circle content-default"

export interface ToolButtonOptions {
	glyph: ToolGlyph
	label: string
	className: BtrClass
	/** Opens a page rather than acting, so it stays a link. */
	link?: boolean
}

/** A bare round icon button, as Roblox's own header icons are. */
export const toolButton = ({ glyph, label, className, link }: ToolButtonOptions): HTMLAnchorElement => {
	const element = html<HTMLAnchorElement>`<a
		class="${BUTTON} btr-tool-button ${className}"
		tabindex="0"
		aria-label="${label}"
		title="${label}"
	>
		<div aria-hidden="true" class="${STATE_LAYER}"></div>
		<svg
			class="btr-tool-glyph"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			stroke-width="1.5"
			stroke-linecap="round"
			stroke-linejoin="round"
			aria-hidden="true"
		>
			<path d="${GLYPHS[glyph]}"></path>
		</svg>
	</a>`

	if (link) {
		return element
	}

	element.setAttribute("role", "button")

	// An anchor without an href takes no keys of its own.
	on(element, "keydown", (ev: KeyboardEvent) => {
		if ((ev.key === "Enter" && !element.hasAttribute("href")) || ev.key === " ") {
			ev.preventDefault()
			element.click()
		}
	})

	return element
}
