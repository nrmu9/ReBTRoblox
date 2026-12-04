import { html } from "@/dom/html"
import type { Outfit, OutfitItem } from "@/features/avatar/outfits"
import { thumbnails, type ThumbType } from "@/api/cache"
import { roundButton } from "@/ui/button"
import { dialog } from "@/ui/dialog"
import { onEscape } from "@/ui/layers"
import { STATE_LAYER } from "@/ui/stateLayer"
import { spinner } from "@/ui/spinner"
import { formatUrlName } from "@/util"
import { req } from "@/dom/query"
import { on } from "@/dom/events"

export interface OutfitDialog {
	body: HTMLElement
	/** Aborts once the dialog has closed. */
	signal: AbortSignal
	setTitle(title: string): void
	/** Shows the back arrow, which runs this, as does Escape; null hides it. */
	setBack(back: (() => void) | null): void
	close(): void
}

/** Why a card shows our picture: Roblox blocked its own, or never made one. */
export type MissingImage = "removed" | "missing"

export type StageState = "loading" | "ready" | "failed"

export const openOutfitDialog = (title: string): OutfitDialog => {
	const lifetime = new AbortController()
	let back: (() => void) | null = null
	let stopEscape: (() => void) | null = null

	// The shared stack already ignores the made-up Escape the profile menu closes itself with.
	const shown = dialog({
		title,
		size: "large",
		className: "btr-outfit-dialog",
		onClose: () => lifetime.abort(),
	})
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
		signal: lifetime.signal,
		setTitle: (text) => {
			heading.textContent = text
		},
		setBack: (next) => {
			back = next
			backButton.hidden = !next
			stopEscape?.()
			// Newer than the dialog's own, so Escape goes back first and closes after.
			stopEscape = next ? onEscape(() => back?.(), lifetime.signal) : null
		},
		close: () => void shown.close(),
	}
}

export const dialogMessage = (text: string): HTMLElement =>
	html`<p class="text-body-medium content-muted margin-none btr-outfit-message">${text}</p>`

export const outfitGrid = (): HTMLElement => html`<ul class="btr-outfit-grid"></ul>`

/** The name as its owner typed it; Roblox allows ones that are only spaces. */
export const outfitName = (name: string): string => (name.trim() ? name : "Untitled outfit")

type CardThumb = Extract<ThumbType, "Outfit" | "Avatar" | "Asset">

const fillThumb = (
	thumb: HTMLElement,
	type: CardThumb,
	id: number,
	onMissing?: (reason: MissingImage) => void,
) => {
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
		onMissing?.(removed ? "removed" : "missing")
	})
}

const REBUILT_HINT: Record<MissingImage, string> = {
	removed: "Rebuilt by ReBTRoblox from the outfit's items, as Roblox removed its picture",
	missing: "Rebuilt by ReBTRoblox from the outfit's items, as Roblox has no picture of it",
}

/** Our own picture in place of Roblox's, marked so it isn't taken for theirs. */
export const showRebuilt = (thumb: HTMLElement, url: string, reason: MissingImage): void => {
	thumb.replaceChildren(
		html`<img alt="" src="${url}" />`,
		html`<span
			class="btr-outfit-rebuilt"
			role="img"
			aria-label="Rebuilt by ReBTRoblox"
			title="${REBUILT_HINT[reason]}"
		>
			<svg
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="2"
				stroke-linejoin="round"
				aria-hidden="true"
			>
				<path
					d="M12 2.5l8.5 4.75v9.5L12 21.5l-8.5-4.75v-9.5zM3.5 7.25L12 12l8.5-4.75M12 12v9.5"
				></path>
			</svg>
		</span>`,
	)
}

export const outfitCard = (
	outfit: Outfit,
	onMissing?: (thumb: HTMLElement, reason: MissingImage) => void,
	thumbType: Extract<CardThumb, "Outfit" | "Avatar"> = "Outfit",
): HTMLElement => {
	const name = outfitName(outfit.name)
	const card = html`<li>
		<button type="button" class="btr-outfit-card" title="${name}">
			<span class="btr-outfit-thumb bg-shift-200 radius-medium"><img alt="" /></span>
			<span class="btr-outfit-name text-title-small">${name}</span>
		</button>
	</li>`

	const thumb = req(card, ".btr-outfit-thumb")
	card.classList.toggle("btr-outfit-unnamed", name !== outfit.name)
	fillThumb(thumb, thumbType, outfit.id, onMissing && ((reason) => onMissing(thumb, reason)))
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
			<span class="btr-outfit-name text-body-medium">${item.name}</span>
		</a>
	</li>`

	fillThumb(req(card, ".btr-outfit-thumb"), "Asset", item.id)
	return card
}

export interface Stage {
	element: HTMLElement
	setState(state: StageState, note?: string): void
	onReset(reset: () => void): void
}

/** Where the outfit turns in 3D; until then, and if it can't, its picture. */
export const outfitStage = (outfit: Outfit, picture: string | null): Stage => {
	const element = html`<div
		class="btr-outfit-stage bg-shift-200 radius-medium"
		data-btr-state="loading"
		tabindex="0"
		role="application"
		aria-roledescription="3D view"
		aria-label="${outfitName(outfit.name)}"
	>
		<img class="btr-outfit-stage-picture" alt="" />
		<span class="btr-outfit-stage-spinner content-muted"></span>
		<button
			type="button"
			class="flex stroke-none cursor-pointer clip group/interactable focus-visible:outline-focus padding-small radius-circle bg-over-media-100 content-default btr-outfit-stage-reset"
			aria-label="Reset view"
			title="Reset view"
		>
			<div aria-hidden="true" class="${STATE_LAYER}"></div>
			<svg
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				stroke-width="2"
				stroke-linecap="round"
				stroke-linejoin="round"
				aria-hidden="true"
			>
				<path d="M3 12a9 9 0 1 0 2.64-6.36L3 8.27M3 3v5.27h5.27"></path>
			</svg>
		</button>
		<span class="text-body-small content-muted btr-outfit-stage-hint">
			Drag to turn, scroll to zoom, right-drag to move
		</span>
		<span class="text-body-small content-default btr-outfit-stage-note"></span>
	</div>`

	req(element, ".btr-outfit-stage-spinner").append(spinner(32))

	const image = req<HTMLImageElement>(element, ".btr-outfit-stage-picture")
	const note = req(element, ".btr-outfit-stage-note")
	const reset = req(element, ".btr-outfit-stage-reset")
	let onReset: (() => void) | null = null

	if (picture) {
		image.src = picture
	}

	// Roblox's bigger picture, when it has one.
	void thumbnails.get({ type: "Outfit", id: outfit.id, size: "420x420", format: "Webp" }).then((url) => {
		if (url) {
			image.src = url
		}
	})

	on(reset, "click", () => onReset?.())

	return {
		element,
		setState: (state, text = "") => {
			element.dataset["btrState"] = state
			note.textContent = text
		},
		onReset: (run) => {
			onReset = run
		},
	}
}

const REBUILDS_AT_ONCE = 6

/** Runs a few jobs at a time, for cards in view only. */
export const createRebuilder = (root: HTMLElement, signal: AbortSignal) => {
	const waiting = new Map<Element, () => Promise<void>>()
	const inView = new Set<Element>()
	let running = 0

	const next = async () => {
		const target =
			running >= REBUILDS_AT_ONCE || signal.aborted
				? null
				: Array.from(waiting.keys()).find((el) => inView.has(el))
		const job = target && waiting.get(target)

		if (!target || !job) {
			return
		}

		running++
		waiting.delete(target)
		observer.unobserve(target)
		// Started before the next one, so cards go in their order.
		const done = job().catch(() => {})
		void next()
		await done
		running--
		void next()
	}

	// A card off the page, as while an outfit is open, counts as out of view.
	const observer = new IntersectionObserver(
		(entries) => {
			entries.forEach((entry) => {
				if (entry.isIntersecting) {
					inView.add(entry.target)
				} else {
					inView.delete(entry.target)
				}
			})

			void next()
		},
		{ root, rootMargin: "100px 0px" },
	)

	signal.addEventListener("abort", () => observer.disconnect(), { once: true })

	return {
		add: (target: Element, job: () => Promise<void>) => {
			waiting.set(target, job)
			observer.observe(target)
		},
	}
}
