import { html } from "@/core/html"
import type { Outfit, OutfitItem } from "@/feat/avatar/outfits"
import { getThumb } from "@/feat/quickSearch/sources"
import { stateLayer } from "@/feat/spending/ui"
import { formatUrlName } from "@/pages/common"

export interface OutfitDialog {
	body: HTMLElement
	setTitle(title: string): void
	/** Shows the back arrow, which runs this; null hides it. */
	setBack(back: (() => void) | null): void
	close(): void
}

export const openOutfitDialog = (title: string): OutfitDialog => {
	const overlay = html`<div
		class="foundation-web-dialog-overlay padding-medium foundation-web-portal-zindex bg-common-backdrop"
		data-state="open"
	>
		<div
			role="dialog"
			aria-modal="true"
			aria-labelledby="btr-outfit-dialog-title"
			class="relative radius-large bg-surface-100 stroke-muted stroke-standard foundation-web-dialog-content shadow-transient-high btr-outfit-dialog"
			data-size="Large"
			tabindex="-1"
		>
			<div class="absolute foundation-web-dialog-close-container">
				<button
					type="button"
					class="foundation-web-close-affordance flex stroke-none bg-none cursor-pointer relative clip group/interactable focus-visible:outline-focus bg-over-media-100 padding-small radius-circle btr-outfit-dialog-close"
					aria-label="Close"
				>
					<span class="icon icon-regular-x size-[var(--icon-size-medium)]"></span>
				</button>
			</div>
			<div class="padding-x-xlarge padding-top-xlarge padding-bottom-xlarge flex flex-col gap-medium">
				<div class="flex items-center gap-small btr-outfit-dialog-head">
					<button
						type="button"
						class="flex stroke-none bg-none cursor-pointer relative clip group/interactable focus-visible:outline-focus padding-small radius-circle btr-outfit-dialog-back"
						aria-label="Back"
						hidden
					>
						<span
							class="icon icon-regular-chevron-large-left size-[var(--icon-size-medium)]"
						></span>
					</button>
					<h2
						id="btr-outfit-dialog-title"
						class="text-heading-small margin-none text-truncate-end"
					></h2>
				</div>
				<div class="btr-outfit-dialog-body flex flex-col gap-medium"></div>
			</div>
		</div>
	</div>`

	const closeButton = overlay.$req(".btr-outfit-dialog-close")
	const backButton = overlay.$req<HTMLButtonElement>(".btr-outfit-dialog-back")
	const heading = overlay.$req("#btr-outfit-dialog-title")
	let back: (() => void) | null = null

	closeButton.prepend(stateLayer())
	backButton.prepend(stateLayer())
	heading.textContent = title

	// Untrusted: the profile menu closes itself with a made-up Escape just after this opens.
	const onKey = (ev: KeyboardEvent) => {
		if (ev.key === "Escape" && ev.isTrusted) {
			ev.stopPropagation()
			close()
		}
	}

	const close = () => {
		document.removeEventListener("keydown", onKey, true)
		overlay.remove()
	}

	closeButton.$on("click", close)
	backButton.$on("click", () => back?.())
	overlay.$on("mousedown", (ev: MouseEvent) => {
		if (ev.target === overlay) {
			close()
		}
	})
	document.addEventListener("keydown", onKey, true)
	document.body.append(overlay)
	overlay.$req<HTMLElement>("[role=dialog]").focus()

	return {
		body: overlay.$req(".btr-outfit-dialog-body"),
		setTitle: (text) => {
			heading.textContent = text
		},
		setBack: (next) => {
			back = next
			backButton.hidden = !next
		},
		close,
	}
}

export const dialogMessage = (text: string): HTMLElement =>
	html`<p class="text-body-medium content-muted margin-none btr-outfit-message">${text}</p>`

export const outfitGrid = (): HTMLElement => html`<ul class="btr-outfit-grid"></ul>`

const fillThumb = (img: HTMLImageElement, url: Promise<string | null>) => {
	void url.then((src) => {
		if (src) {
			img.src = src
		}
	})
}

export const outfitCard = (outfit: Outfit): HTMLElement => {
	const card = html`<li>
		<button type="button" class="btr-outfit-card" title="${outfit.name}">
			<span class="btr-outfit-thumb bg-shift-200 radius-medium"><img alt="" /></span>
			<span class="btr-outfit-name text-title-small text-truncate-end">${outfit.name}</span>
		</button>
	</li>`

	fillThumb(card.$req("img"), getThumb("Outfit", outfit.id))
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

	fillThumb(card.$req("img"), getThumb("Asset", item.id))
	return card
}
