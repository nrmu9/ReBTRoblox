import { html } from "@/core/html"
import { leave } from "@/core/leave"
import { button, dialogCloseButton } from "@/ui/button"
import { onEscape, rememberFocus, trapFocus } from "@/ui/layers"
import type { BtrClass, Space } from "@/ui/types"
import { on } from "@/core/events"
import { req } from "@/core/query"

export type DialogSize = "small" | "medium" | "large"

const SIZE_ATTRIBUTE = { small: "Small", medium: "Medium", large: "Large" } as const satisfies Record<
	DialogSize,
	string
>

export interface FrameOptions {
	/** Roblox's width steps; without one, the class sets the width. */
	size?: DialogSize
	role?: "dialog" | "alertdialog"
	className?: BtrClass
	overlayClass?: BtrClass
	/** The corner close button; on by default. */
	closeButton?: boolean
	/** Whether a press on the backdrop closes it, asked at the press. On by default. */
	backdrop?: boolean | (() => boolean)
	/** Asked before Escape, the backdrop, a close button or close() close it. */
	canClose?: () => boolean
	/** Gets the focus once open; the dialog itself otherwise. */
	initialFocus?: HTMLElement
	/** Fades out instead of going at once. */
	fade?: boolean
	/** Closes it, whatever canClose says. */
	signal?: AbortSignal
	onClose?: () => void
	/** Read out after the title. */
	description?: HTMLElement
}

export interface Dialog {
	overlay: HTMLElement
	/** The [role=dialog] box. */
	content: HTMLElement
	closeButton: HTMLButtonElement | null
	/** Resolves once it has gone (or at once when canClose refused). */
	close(): Promise<void>
	readonly open: boolean
}

let titles = 0

/** Names the dialog by this element, giving it an id if it has none. */
const labelBy = (content: HTMLElement, attribute: string, element: HTMLElement) => {
	element.id ||= `btr-dialog-${attribute === "aria-labelledby" ? "title" : "text"}-${++titles}`
	content.setAttribute(attribute, element.id)
}

/**
 * Roblox's dialog box with any content: focus is trapped inside and given back on close, Escape
 * closes the newest one only, and so does a press on the backdrop.
 */
export const dialogFrame = (
	children: readonly Node[],
	options: FrameOptions & { title?: HTMLElement } = {},
): Dialog => {
	const overlay = html`<div
		class="foundation-web-dialog-overlay padding-medium foundation-web-portal-zindex bg-common-backdrop"
		data-state="open"
	>
		<div
			role="dialog"
			aria-modal="true"
			class="relative radius-large bg-surface-100 stroke-muted stroke-standard foundation-web-dialog-content shadow-transient-high btr-dialog"
			tabindex="-1"
		></div>
	</div>`

	const content = req(overlay, "[role=dialog]")
	const lifetime = new AbortController()
	const restoreFocus = rememberFocus()
	let closing: Promise<void> | null = null

	if (options.role) {
		content.setAttribute("role", options.role)
	}

	if (options.size) {
		content.dataset.size = SIZE_ATTRIBUTE[options.size]
	}

	if (options.className) {
		content.classList.add(options.className)
	}

	if (options.overlayClass) {
		overlay.classList.add(options.overlayClass)
	}

	if (options.title) {
		labelBy(content, "aria-labelledby", options.title)
	}

	if (options.description) {
		labelBy(content, "aria-describedby", options.description)
	}

	const finish = () => {
		if (closing) {
			return closing
		}

		const hadFocus = overlay.contains(document.activeElement)
		lifetime.abort()
		closing = options.fade ? leave(overlay) : Promise.resolve(overlay.remove())

		if (hadFocus || document.activeElement === document.body) {
			restoreFocus()
		}

		options.onClose?.()
		return closing
	}

	const close = () => (options.canClose && !options.canClose() ? Promise.resolve() : finish())

	let closeButton: HTMLButtonElement | null = null

	if (options.closeButton !== false) {
		closeButton = dialogCloseButton(() => void close())
		const corner = html`<div class="absolute foundation-web-dialog-close-container"></div>`
		corner.append(closeButton)
		content.append(corner)
	}

	content.append(...children)

	on(overlay, "mousedown", (ev: MouseEvent) => {
		const backdrop = options.backdrop ?? true

		if (ev.target === overlay && (typeof backdrop === "function" ? backdrop() : backdrop)) {
			void close()
		}
	})

	onEscape(() => void close(), lifetime.signal)
	trapFocus(overlay, lifetime.signal)
	options.signal?.addEventListener("abort", () => void finish(), { once: true, signal: lifetime.signal })

	document.body.append(overlay)
	;(options.initialFocus ?? content).focus()

	if (options.signal?.aborted) {
		void finish()
	}

	return {
		overlay,
		content,
		closeButton,
		close,
		get open() {
			return !closing
		},
	}
}

export interface DialogOptions extends FrameOptions {
	title: string
	body?: readonly Node[]
	/** Buttons in a row along the bottom. An empty list still makes the row, to fill later. */
	actions?: readonly HTMLButtonElement[]
	/** Between the title and each part of the body. */
	gap?: Space
	/** Below the body when there are actions. */
	bottom?: "large" | "xlarge"
}

export interface StandardDialog extends Dialog {
	heading: HTMLElement
	/** Holds the body; add to it or replace its children. */
	body: HTMLElement
	actions: HTMLElement | null
}

/** A titled dialog with a body and, optionally, a row of buttons. */
export const dialog = (options: DialogOptions): StandardDialog => {
	const gap = options.gap ?? "medium"
	const bottom = options.actions ? (options.bottom ?? "xlarge") : "xlarge"

	const main = html`<div
		class="padding-x-xlarge padding-top-xlarge padding-bottom-${bottom} flex flex-col gap-${gap}"
	>
		<h2 class="text-heading-small margin-none">${options.title}</h2>
		<div class="flex flex-col gap-${gap}"></div>
	</div>`

	const heading = req(main, "h2")
	const body = req(main, ":scope > div")
	body.append(...(options.body ?? []))

	let actions: HTMLElement | null = null

	if (options.actions) {
		actions = html`<div class="padding-x-xlarge padding-bottom-xlarge flex flex-row gap-small"></div>`
		actions.append(...options.actions)
	}

	const frame = dialogFrame(actions ? [main, actions] : [main], { ...options, title: heading })
	return Object.assign(frame, { heading, body, actions })
}

export interface ConfirmOptions {
	title: string
	text?: string
	/** What it affects, listed under the text. */
	items?: readonly string[]
	/** The confirming button's text, such as "Unfriend". */
	confirm: string
	cancel?: string
	/** Red, for what can't be undone. */
	destructive?: boolean
}

/** Asks before a write. Resolves true only for the confirming button. */
export const confirm = (options: ConfirmOptions): Promise<boolean> =>
	new Promise((resolve) => {
		let answer = false

		const text = options.text
			? html`<p class="text-body-medium content-default margin-none">${options.text}</p>`
			: null

		const list = options.items?.length
			? html`<ul
					class="btr-confirm-list flex flex-col gap-xsmall list-none margin-none padding-none"
				></ul>`
			: null

		for (const item of options.items ?? []) {
			list?.append(html`<li class="text-body-medium content-default text-truncate-end">${item}</li>`)
		}

		const cancel = button({ label: options.cancel ?? "Cancel", fill: true })
		const yes = button({
			label: options.confirm,
			variant: options.destructive ? "alert" : "emphasis",
			fill: true,
		})

		on(cancel, "click", () => void shown.close())
		on(yes, "click", () => {
			answer = true
			void shown.close()
		})

		const shown = dialog({
			title: options.title,
			body: [text, list].filter((node): node is HTMLElement => !!node),
			actions: [cancel, yes],
			size: "small",
			role: "alertdialog",
			className: "btr-confirm",
			closeButton: false,
			gap: "small",
			bottom: "large",
			initialFocus: cancel,
			...(text && { description: text }),
			onClose: () => resolve(answer),
		})
	})
