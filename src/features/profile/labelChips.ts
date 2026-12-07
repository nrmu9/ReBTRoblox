import { html } from "@/dom/html"
import type { FriendLabel, LabelColor } from "@/features/profile/labelBook"

export const labelChip = (label: FriendLabel): HTMLElement =>
	html`<span class="btr-label-chip btr-label-${label.color}" title="${label.name}"
		><span class="btr-label-text">${label.name}</span></span
	>`

export const setChipText = (chip: HTMLElement, text: string): void => {
	const holder = chip.querySelector(".btr-label-text")
	if (holder) {
		holder.textContent = text
	}
}

export const labelDot = (color: LabelColor): HTMLElement =>
	html`<span class="btr-label-dot btr-label-${color}" aria-hidden="true"></span>`

const moreChip = (rest: readonly FriendLabel[]) => {
	const more = html`<span class="btr-label-chip btr-label-more"
		><span class="btr-label-text">+${rest.length}</span></span
	>`
	more.title = rest.map((label) => label.name).join(", ")
	return more
}

const render = (holder: HTMLElement, labels: readonly FriendLabel[], count: number) => {
	const shown = labels.slice(0, count)
	const rest = labels.slice(count)

	holder.replaceChildren(...shown.map(labelChip))

	if (rest.length) {
		holder.append(moreChip(rest))
	}
}

// The first chip shrinks rather than overflow, so a cut name counts as not fitting.
const overflows = (holder: HTMLElement) => {
	if (holder.scrollWidth > holder.clientWidth + 1) {
		return true
	}
	let cut = false
	holder.querySelectorAll(".btr-label-text").forEach((text) => {
		cut ||= text.scrollWidth > text.clientWidth + 1
	})
	return cut
}

/** Whole chips while they fit, then one counting the rest; hidden when there are none. */
export const fillLabelChips = (holder: HTMLElement, labels: readonly FriendLabel[], max: number): void => {
	const first = labels.length > max ? max - 1 : labels.length

	render(holder, labels, first)
	holder.hidden = !labels.length
	holder.setAttribute("aria-label", `Labels: ${labels.map((label) => label.name).join(", ")}`)

	// Measured once laid out, as cards add the holder after filling it.
	requestAnimationFrame(() => {
		for (let count = first; count > 1 && holder.isConnected && overflows(holder);) {
			count--
			render(holder, labels, count)
		}
	})
}
