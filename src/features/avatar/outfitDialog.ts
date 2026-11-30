import { html } from "@/dom/html"
import type { Outfit, OutfitItem } from "@/features/avatar/outfits"
import { thumbnails, type ThumbType } from "@/api/cache"
import { roundButton } from "@/ui/button"
import { dialog } from "@/ui/dialog"
import { formatUrlName } from "@/util"
import { req } from "@/dom/query"

export interface OutfitDialog {
	body: HTMLElement
	setTitle(title: string): void
	/** Shows the back arrow, which runs this; null hides it. */
	setBack(back: (() => void) | null): void
	close(): void
}

export const openOutfitDialog = (title: string): OutfitDialog => {
	let back: (() => void) | null = null

	// The shared stack already ignores the made-up Escape the profile menu closes itself with.
	const shown = dialog({ title, size: "large", className: "btr-outfit-dialog" })
	const { heading, body } = shown

	const backButton = roundButton({
		icon: "regular-chevron-large-left",
		label: "Back",
		className: "btr-outfit-dialog-back",
		onClick: () => back?.(),
	})
	backButton.hidden = true

	const head = html`<div class="flex items-center gap-small btr-outfit-dialog-head"></div>`
	heading.replaceWith(head)
	heading.classList.add("text-truncate-end")
	head.append(backButton, heading)
	body.classList.add("btr-outfit-dialog-body")

	return {
		body,
		setTitle: (text) => {
			heading.textContent = text
		},
		setBack: (next) => {
			back = next
			backButton.hidden = !next
		},
		close: () => void shown.close(),
	}
}

export const dialogMessage = (text: string): HTMLElement =>
	html`<p class="text-body-medium content-muted margin-none btr-outfit-message">${text}</p>`

export const outfitGrid = (): HTMLElement => html`<ul class="btr-outfit-grid"></ul>`

type CardThumb = Extract<ThumbType, "Outfit" | "Asset">

const fillThumb = (thumb: HTMLElement, type: CardThumb, id: number) => {
	void thumbnails.lookup({ type, id, size: "150x150", format: "Webp" }).then((answer) => {
		if (answer?.state === "Completed" && answer.imageUrl) {
			req<HTMLImageElement>(thumb, "img").src = answer.imageUrl
			return
		}

		const removed = answer?.state === "Blocked"
		thumb.replaceChildren(
			html`<span class="btr-outfit-no-image content-muted">
				<span
					class="icon ${removed ? "icon-regular-circle-slash" : "icon-regular-circle-i"} size-600"
				></span>
				<span class="text-body-small">${removed ? "Image removed" : "No image"}</span>
			</span>`,
		)
	})
}

export const outfitCard = (outfit: Outfit): HTMLElement => {
	const card = html`<li>
		<button type="button" class="btr-outfit-card" title="${outfit.name}">
			<span class="btr-outfit-thumb bg-shift-200 radius-medium"><img alt="" /></span>
			<span class="btr-outfit-name text-title-small text-truncate-end">${outfit.name}</span>
		</button>
	</li>`

	fillThumb(req(card, ".btr-outfit-thumb"), "Outfit", outfit.id)
	return card
}

export const itemCard = (item: OutfitItem): HTMLElement => {
	const card = html`<li>
		<a
			class="btr-outfit-card"
			href="https://www.roblox.com/catalog/${item.id}/${formatUrlName(item.name)}"
			title="${item.name}"
		>
			<span class="btr-outfit-thumb bg-shift-200 radius-medium"><img alt="" /></span>
			<span class="btr-outfit-name text-body-medium text-truncate-end">${item.name}</span>
		</a>
	</li>`

	fillThumb(req(card, ".btr-outfit-thumb"), "Asset", item.id)
	return card
}
