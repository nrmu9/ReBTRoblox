import { html } from "@/core/html"
import { leave } from "@/core/leave"
import { stateLayer } from "@/feat/spending/ui"
import { toastArea } from "@/feat/toasts"

const SHOWN_FOR = 8000

export interface AvatarToast {
	element: HTMLElement
	/** Replaces the text and action, and starts the timer again. */
	update(text: string, action?: { label: string; run: () => void }): void
	close(): void
}

/** A short status note in the corner, optionally with one action such as Undo. */
export const avatarToast = (text: string, action?: { label: string; run: () => void }): AvatarToast => {
	const toast = html`<div
		class="btr-avatar-toast bg-surface-100 stroke-muted stroke-standard radius-large shadow-transient-high flex items-center gap-small"
		role="status"
	>
		<span class="text-body-medium content-default btr-avatar-toast-text"></span>
		<button
			type="button"
			class="foundation-web-button relative clip group/interactable focus-visible:outline-focus cursor-pointer flex items-center justify-center stroke-none padding-y-none select-none radius-medium text-label-small height-800 padding-x-small bg-action-standard content-action-standard btr-avatar-toast-action"
			hidden
		></button>
		<button
			type="button"
			class="flex stroke-none bg-none cursor-pointer relative clip group/interactable focus-visible:outline-focus padding-small radius-circle btr-avatar-toast-close"
			aria-label="Dismiss"
		>
			<span class="icon icon-regular-x size-[var(--icon-size-small)]"></span>
		</button>
	</div>`

	const textEl = toast.$req(".btr-avatar-toast-text")
	const actionButton = toast.$req<HTMLButtonElement>(".btr-avatar-toast-action")
	const closeButton = toast.$req(".btr-avatar-toast-close")
	let timer: ReturnType<typeof setTimeout> | undefined
	let run: (() => void) | null = null

	closeButton.prepend(stateLayer())

	const close = () => {
		clearTimeout(timer)
		leave(toast)
	}

	const update = (next: string, nextAction?: { label: string; run: () => void }) => {
		textEl.textContent = next
		run = nextAction?.run ?? null
		actionButton.hidden = !nextAction
		actionButton.replaceChildren(stateLayer(), html`<span>${nextAction?.label ?? ""}</span>`)

		clearTimeout(timer)
		timer = setTimeout(close, SHOWN_FOR)
	}

	actionButton.$on("click", () => run?.())
	closeButton.$on("click", close)
	// Hovering keeps it, so a slow reader can still press Undo.
	toast.$on("mouseenter", () => clearTimeout(timer))
	toast.$on("mouseleave", () => {
		timer = setTimeout(close, SHOWN_FOR)
	})

	update(text, action)
	toastArea().append(toast)

	return { element: toast, update, close }
}
