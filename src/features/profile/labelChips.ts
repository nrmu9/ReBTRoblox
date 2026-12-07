import { html } from "@/dom/html"
import type { FriendLabel, LabelColor } from "@/features/profile/labelBook"

export const labelChip = (label: FriendLabel): HTMLElement =>
	html`<span class="btr-label-chip btr-label-${label.color}" title="${label.name}">${label.name}</span>`

export const labelDot = (color: LabelColor): HTMLElement =>
	html`<span class="btr-label-dot btr-label-${color}" aria-hidden="true"></span>`

/** Up to `max` chips, the last one counting the rest; hidden when there are none. */
export const fillLabelChips = (holder: HTMLElement, labels: readonly FriendLabel[], max: number): void => {
	const shown = labels.length > max ? labels.slice(0, max - 1) : labels
	const rest = labels.slice(shown.length)

	holder.replaceChildren(...shown.map(labelChip))
	holder.hidden = !labels.length
	holder.setAttribute("aria-label", `Labels: ${labels.map((label) => label.name).join(", ")}`)

	if (rest.length) {
		const more = html`<span class="btr-label-chip btr-label-more">+${rest.length}</span>`
		more.title = rest.map((label) => label.name).join(", ")
		holder.append(more)
	}
}
