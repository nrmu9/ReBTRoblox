import { html } from "@/dom/html"

/** For templates. stateLayer() makes the same thing as an element. */
export const STATE_LAYER =
	"absolute inset-[0] transition-colors group-hover/interactable:bg-[var(--color-state-hover)] group-active/interactable:bg-[var(--color-state-press)] group-disabled/interactable:bg-none"

/** Roblox's hover and press tint. Its parent needs `relative clip group/interactable`. */
export const stateLayer = (): HTMLElement => html`<div aria-hidden="true" class="${STATE_LAYER}"></div>`
