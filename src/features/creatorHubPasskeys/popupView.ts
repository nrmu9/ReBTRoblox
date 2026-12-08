import { html } from "@/dom/html"
import { find } from "@/dom/query"
import type { PasskeyErrorName, Theme } from "@/features/creatorHubPasskeys/protocol"

// The popup's page, drawn over Roblox's challenge page from document_start.
// It copies Roblox's look with Builder Sans, which the page loads, its modal colours and 8px buttons.

export type PopupState =
	| { readonly kind: "waiting" }
	| { readonly kind: "signed" }
	| { readonly kind: "failed"; readonly name: PasskeyErrorName }

export interface PopupActions {
	/** Cancel while waiting, Close after a failure, or Escape. */
	cancel(): void
	retry(): void
}

export const FONT = `"Builder Sans", "Helvetica Neue", Helvetica, Arial, sans-serif`
const TITLE = "Confirm passkey – Roblox"

/** Roblox's modal colours, from its StyleGuide. */
export const COLOURS = {
	light: { bg: "#ffffff", text: "#202227", muted: "#494d5a", control: "27, 37, 75" },
	dark: { bg: "#272930", text: "#f7f7f8", muted: "#d5d7dd", control: "208, 217, 251" },
} as const satisfies Record<Theme, Record<string, string>>

const CSS = `
:host { all: initial; position: fixed; inset: 0; z-index: 2147483647; display: block; }
.root { box-sizing: border-box; height: 100%; display: flex; align-items: center; justify-content: center;
	padding: 16px 24px; background: var(--bg); color: var(--muted); font: 400 15px/20px ${FONT};
	text-align: center; -webkit-font-smoothing: antialiased; user-select: none; }
.state { display: flex; flex-direction: column; align-items: center; width: 100%; animation: in 0.2s ease-out; }
.icon { position: relative; display: grid; place-items: center; width: 48px; height: 48px; margin-bottom: 12px;
	border-radius: 50%; background: rgba(var(--control), 0.12); color: var(--text); }
.icon > svg { width: 24px; height: 24px; fill: none; stroke: currentColor; stroke-width: 1.8;
	stroke-linecap: round; stroke-linejoin: round; }
.icon > .ring { position: absolute; inset: -4px; width: 56px; height: 56px; stroke-width: 2;
	stroke-dasharray: 40 130; opacity: 0.8; animation: spin 0.9s linear infinite; }
.signed .icon { background: rgba(2, 183, 87, 0.16); color: #02b757; }
.failed .icon { background: rgba(223, 40, 31, 0.14); color: #df281f; }
.dark .failed .icon { color: #f2675d; }
h1 { margin: 0; color: var(--text); font: 700 20px/26px ${FONT}; }
p { margin: 4px 0 0; }
.buttons { display: flex; gap: 8px; margin-top: 18px; }
.buttons:empty { display: none; }
button { height: 36px; min-width: 96px; padding: 0 16px; border: 0; border-radius: 8px; cursor: pointer;
	background: rgba(var(--control), 0.12); color: var(--text); font: 500 16px/1 ${FONT};
	transition: background-color 0.12s, opacity 0.12s; }
button:hover { background: rgba(var(--control), 0.2); }
button.cta { background: var(--text); color: var(--bg); }
button.cta:hover { opacity: 0.88; }
button:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }
@keyframes in { from { opacity: 0; transform: translateY(4px); } }
@keyframes spin { to { transform: rotate(360deg); } }
@media (max-height: 200px) { .icon { display: none; } }
.first { animation: none; }
@media (prefers-reduced-motion: reduce) { .state { animation: none; } }
`

export const ICONS = {
	// A person with a key, as passkeys are drawn.
	passkey: `<circle cx="9" cy="7.5" r="3.5"/><path d="M3 19.5c0-3.3 2.7-6 6-6 1.1 0 2.2.3 3.1.9"/>
		<circle cx="17.5" cy="11.5" r="2.5"/><path d="M17.5 14v7M17.5 17.5h1.8M17.5 20h1.3"/>`,
	check: `<path d="M5.5 12.5l4.2 4.2 8.8-9.2"/>`,
	alert: `<path d="M12 6v8.5M12 18v.01" stroke-width="2.6"/>`,
} as const

type IconName = keyof typeof ICONS

/** Around the icon while the password manager is asked. */
const RING = `<svg class="ring" viewBox="0 0 56 56" aria-hidden="true"><circle cx="28" cy="28" r="26.5"/></svg>`

/** The theme the Creator Hub gave, or the browser's. */
export const resolveTheme = (theme: Theme | null): Theme =>
	theme ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")

/** Constant markup only. */
export const glyph = (markup: string) =>
	html<SVGSVGElement>(`<svg viewBox="0 0 24 24" aria-hidden="true">${markup}</svg>`)

const TEXT = {
	waiting: { title: "Use your passkey", line: "Your password manager will ask for it." },
	signed: { title: "Passkey confirmed", line: "Taking you back to the Creator Hub." },
	cancelled: { title: "Passkey not used", line: "It was cancelled or timed out." },
	failed: { title: "Passkey not used", line: "Your password manager couldn't use it." },
} as const

const textFor = (state: PopupState) =>
	state.kind === "failed"
		? TEXT[state.name === "NotAllowedError" ? "cancelled" : "failed"]
		: TEXT[state.kind]

export const showPopupView = (theme: Theme | null, actions: PopupActions) => {
	const resolved = resolveTheme(theme)
	const colours = COLOURS[resolved]
	const host = document.createElement("div")
	const shadow = host.attachShadow({ mode: "closed" })
	const style = document.createElement("style")
	const root = document.createElement("div")
	const rootStyle = document.documentElement.style

	style.textContent = CSS
	root.className = `root ${resolved}`
	root.style.cssText = `--bg: ${colours.bg}; --text: ${colours.text}; --muted: ${colours.muted}; --control: ${colours.control};`
	shadow.append(style, root)

	// Opaque from the first paint, with no scrollbar from the page under it.
	rootStyle.setProperty("overflow", "hidden", "important")
	rootStyle.setProperty("background", colours.bg, "important")
	rootStyle.setProperty("color-scheme", resolved, "important")
	document.documentElement.append(host)

	const title = () => {
		document.title = TITLE
	}

	// Again once the page's own elements are in, so its fixed ones stay under this.
	document.addEventListener(
		"DOMContentLoaded",
		() => {
			if (host.isConnected) {
				document.documentElement.append(host)
				title()
			}
		},
		{ once: true },
	)

	let shown: PopupState | null = null

	const show = (state: PopupState) => {
		if (state.kind === "waiting" && shown?.kind === "waiting") {
			return
		}

		const text = textFor(state)
		const name: IconName =
			state.kind === "signed" ? "check" : state.kind === "failed" ? "alert" : "passkey"
		// The first state stays put when the page's DOMContentLoaded moves it, rather than fading in again.
		const view = html`<div
			class="state ${state.kind} ${shown ? "" : "first"}"
			role="status"
			aria-live="polite"
		>
			<div class="icon"></div>
			<h1>${text.title}</h1>
			<p>${text.line}</p>
			<div class="buttons"></div>
		</div>`

		const box = find(view, ".icon")
		const buttons = find(view, ".buttons")
		box?.append(glyph(ICONS[name]))

		if (state.kind === "waiting") {
			box?.append(html<SVGSVGElement>(RING))
		}

		const button = (label: string, run: () => void, cta = false) => {
			const element = document.createElement("button")
			element.type = "button"
			element.textContent = label
			element.className = cta ? "cta" : ""
			element.addEventListener("click", run)
			buttons?.append(element)
		}

		if (state.kind === "waiting") {
			button("Cancel", actions.cancel)
		} else if (state.kind === "failed") {
			button("Close", actions.cancel)
			button("Try again", actions.retry, true)
		}

		shown = state
		root.replaceChildren(view)
		title()
	}

	// Keys rather than a focused button, which would draw its focus ring on every failure.
	const onKey = (ev: KeyboardEvent) => {
		if (!host.isConnected) {
			return
		}

		if (ev.key === "Escape") {
			ev.preventDefault()
			actions.cancel()
		} else if (ev.key === "Enter" && shown?.kind === "failed" && !find(root, "button:focus")) {
			ev.preventDefault()
			actions.retry()
		}
	}

	window.addEventListener("keydown", onKey, true)

	return {
		show,
		/** Restores the page. This URL wasn't one the background opened. */
		remove() {
			window.removeEventListener("keydown", onKey, true)
			host.remove()
			rootStyle.removeProperty("overflow")
			rootStyle.removeProperty("background")
			rootStyle.removeProperty("color-scheme")
		},
	}
}
