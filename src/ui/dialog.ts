import { html } from "@/dom/html"
import { button, dialogCloseButton, setButtonLabel } from "@/ui/button"
import { fadeOutModalHost, modalHost, onEscape, openModalHost, rememberFocus, trapFocus } from "@/ui/layers"
import { exit } from "@/ui/motion"
import type { BtrClass, Space } from "@/ui/types"
import { on } from "@/dom/events"
import { req } from "@/dom/query"
import { SECOND } from "@/util/time"

export type DialogSize = "small" | "medium" | "large"

const SIZE_ATTRIBUTE = { small: "Small", medium: "Medium", large: "Large" } as const satisfies Record<
	DialogSize,
	string
>

export interface FrameOptions {
	/** Roblox's width steps. Without one the class sets the width. */
	size?: DialogSize
	role?: "dialog" | "alertdialog"
	className?: BtrClass
	overlayClass?: BtrClass
	/** The corner close button. On by default. */
	closeButton?: boolean
	/** Whether a press on the backdrop closes it, checked at the press. On by default. */
	backdrop?: boolean | (() => boolean)
	/** Asked before Escape, the backdrop, a close button or close() close it. */
	canClose?: () => boolean
	/** Gets the focus once open. Otherwise the dialog itself does. */
	initialFocus?: HTMLElement
	/** Aborting closes it whatever canClose says. */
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
	/** Resolves once it has gone, or at once when canClose refused. */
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
 * Roblox's dialog box with any content, held by a modal <dialog> in the top layer. Focus is trapped
 * inside and given back on close. Escape and a press on the backdrop close only the newest one.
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
			data-state="open"
			tabindex="-1"
		></div>
	</div>`

	const content = req(overlay, "[role=dialog]")
	const lifetime = new AbortController()
	const restoreFocus = rememberFocus()
	const host = modalHost(() => void close())
	let closing: Promise<void> | null = null

	if (options.role) {
		content.setAttribute("role", options.role)
	}

	if (options.size) {
		content.dataset["size"] = SIZE_ATTRIBUTE[options.size]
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

		lifetime.abort()
		closing = fadeOutModalHost(host, exit(overlay, [overlay, content]), restoreFocus)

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

	host.append(overlay)
	openModalHost(host)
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
	/** Buttons in a row along the bottom. An empty list still makes the row to fill later. */
	actions?: readonly HTMLButtonElement[]
	/** Between the title and each part of the body. */
	gap?: Space
	/** Below the body when there are actions. */
	bottom?: "large" | "xlarge"
}

export interface StandardDialog extends Dialog {
	heading: HTMLElement
	body: HTMLElement
	actions: HTMLElement | null
}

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
	/** Red text under the title, for what is lost for good. */
	warning?: string
	/** What it affects, listed under the text. */
	items?: readonly string[]
	/** The confirming button's text, such as "Unfriend". */
	confirm: string
	cancel?: string
	/** Red for what can't be undone. */
	destructive?: boolean
	/** Seconds the confirming button counts down before it can be pressed. */
	wait?: number
}

/** Asks before a write. Resolves true only for the confirming button. */
export const confirm = (options: ConfirmOptions): Promise<boolean> =>
	new Promise((resolve) => {
		let answer = false

		const text = options.text
			? html`<p class="text-body-medium content-default margin-none">${options.text}</p>`
			: null

		const warning = options.warning
			? html`<div
					class="btr-confirm-warning flex items-start gap-small text-body-medium content-system-alert"
				>
					<span
						class="icon icon-regular-triangle-exclamation size-[var(--icon-size-small)] shrink-0"
						aria-hidden="true"
					></span>
					<span>${options.warning}</span>
				</div>`
			: null

		const list = options.items?.length
			? html`<ul
					class="btr-confirm-list flex flex-col gap-xsmall list-none margin-none padding-none"
				></ul>`
			: null

		for (const item of options.items ?? []) {
			list?.append(html`<li class="text-body-medium content-default text-truncate-end">${item}</li>`)
		}

		const description = warning ?? text
		const cancel = button({ label: options.cancel ?? "Cancel", fill: true })
		const yes = button({
			label: options.confirm,
			variant: options.destructive ? "alert" : "emphasis",
			fill: true,
			disabled: !!options.wait,
		})

		let left = options.wait ?? 0
		let timer: ReturnType<typeof setInterval> | undefined

		const countDown = () => {
			setButtonLabel(yes, left > 0 ? `${options.confirm} (${left})` : options.confirm)

			if (left-- <= 0) {
				clearInterval(timer)
				yes.disabled = false
			}
		}

		if (left > 0) {
			countDown()
			timer = setInterval(countDown, SECOND)
		}

		on(cancel, "click", () => void shown.close())
		on(yes, "click", () => {
			answer = true
			void shown.close()
		})

		const shown = dialog({
			title: options.title,
			body: [warning, text, list].filter((node): node is HTMLElement => !!node),
			actions: [cancel, yes],
			size: "small",
			role: "alertdialog",
			className: "btr-confirm",
			closeButton: false,
			gap: "small",
			bottom: "large",
			initialFocus: cancel,
			...(description && { description }),
			onClose: () => {
				clearInterval(timer)
				resolve(answer)
			},
		})
	})
