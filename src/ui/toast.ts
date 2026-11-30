import { html } from "@/core/html"
import { leave } from "@/core/leave"
import { button, roundButton } from "@/ui/button"
import type { BtrClass } from "@/ui/types"
import { on } from "@/core/events"

/** The one corner every notice stacks in, newest at the bottom. */
export const toastArea = (): HTMLElement => {
	let area = document.querySelector<HTMLElement>(".btr-toasts")

	if (!area) {
		area = document.createElement("div")
		area.className = "btr-toasts"
	}

	// Inside the body, where Roblox's theme class sets the colours; before there is one, the root.
	if (area.parentNode !== document.body) {
		;(document.body ?? document.documentElement).append(area)
	}

	return area
}

export interface ToastAction {
	label: string
	run: () => void
}

export type ToastTone = "default" | "alert"

export interface ToastOptions {
	text?: string
	/** Shown instead of the text, stacked; it then needs its own way to close. */
	content?: readonly Node[]
	action?: ToastAction
	/** A close button; on by default for text toasts. */
	dismissible?: boolean
	/** How long it shows, in ms, counted again after the pointer leaves it; null keeps it. */
	duration?: number | null
	tone?: ToastTone
	className?: BtrClass
}

export interface Toast {
	element: HTMLElement
	/** Replaces the text and action, and starts the timer again. */
	update(text: string, action?: ToastAction): void
	close(): Promise<void>
}

const SHOWN_FOR = 8000

const BOX = "btr-toast bg-surface-100 stroke-muted stroke-standard radius-large shadow-transient-high"

/** A short notice in the corner, optionally with one action such as Undo. */
export const toast = (options: ToastOptions): Toast => {
	const custom = !!options.content
	const element = html`<div
		class="${BOX} ${custom ? "flex flex-col gap-small" : "btr-toast-line flex items-center gap-small"}"
		role="status"
	></div>`
	const duration = options.duration === undefined ? SHOWN_FOR : options.duration
	const alert = options.tone === "alert"
	let timer: ReturnType<typeof setTimeout> | undefined
	let run: (() => void) | null = null

	const close = () => {
		clearTimeout(timer)
		return leave(element)
	}

	const restart = () => {
		clearTimeout(timer)

		if (duration !== null) {
			timer = setTimeout(close, duration)
		}
	}

	if (options.className) {
		element.classList.add(options.className)
	}

	element.classList.toggle("content-system-alert", alert)

	const text = html`<span class="text-body-medium ${alert ? "" : "content-default"} btr-toast-text"></span>`
	const actionButton = button({
		label: "",
		size: "small",
		className: "btr-toast-action",
		onClick: () => run?.(),
	})

	const update = (next: string, action?: ToastAction) => {
		text.textContent = next
		run = action?.run ?? null
		actionButton.hidden = !action
		actionButton.lastElementChild!.textContent = action?.label ?? ""
		restart()
	}

	if (custom) {
		element.append(...(options.content ?? []))
	} else {
		element.append(text, actionButton)

		if (options.dismissible ?? true) {
			element.append(
				roundButton({
					icon: "regular-x",
					label: "Dismiss",
					size: "small",
					className: "btr-toast-close",
					onClick: () => void close(),
				}),
			)
		}
	}

	// Hovering keeps it, so a slow reader can still press Undo.
	on(element, "mouseenter", () => clearTimeout(timer))
	on(element, "mouseleave", restart)

	update(options.text ?? "", options.action)
	toastArea().append(element)

	return { element, update, close }
}
