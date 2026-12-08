import { html } from "@/dom/html"
import { find } from "@/dom/query"
import { COLOURS, FONT, glyph, ICONS, resolveTheme } from "@/features/creatorHubPasskeys/popupView"
import type { Theme } from "@/features/creatorHubPasskeys/protocol"

// A note under Roblox's 2-step dialog while the popup is open, in case it ends up behind the window.

const GAP = 12

const CSS = `
:host { all: initial; position: fixed; left: 0; right: 0; bottom: 24px; z-index: 2147483647; display: flex;
	justify-content: center; padding: 0 16px; pointer-events: none; }
.note { display: flex; align-items: center; gap: 8px; max-width: 100%; box-sizing: border-box; padding: 8px 8px 8px 12px;
	border-radius: 8px; background: var(--bg); color: var(--muted); font: 400 14px/20px ${FONT};
	box-shadow: 0 4px 16px rgba(0, 0, 0, 0.24); pointer-events: auto; animation: in 0.2s ease-out;
	-webkit-font-smoothing: antialiased; }
svg { flex: none; width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.8;
	stroke-linecap: round; stroke-linejoin: round; }
button { flex: none; height: 28px; padding: 0 10px; border: 0; border-radius: 6px; cursor: pointer;
	background: rgba(var(--control), 0.12); color: var(--text); font: 500 14px/1 ${FONT}; }
button:hover { background: rgba(var(--control), 0.2); }
button:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }
@keyframes in { from { opacity: 0; transform: translateY(4px); } }
@media (prefers-reduced-motion: reduce) { .note { animation: none; } }
`

/** Returns a function that removes the note. */
export const showFrameNote = (theme: Theme | null, showWindow: () => void): (() => void) => {
	const colours = COLOURS[resolveTheme(theme)]
	const host = document.createElement("div")
	const shadow = host.attachShadow({ mode: "closed" })
	const style = document.createElement("style")
	const note = html`<div class="note" role="status">
		<span>Finish in the roblox.com window</span>
		<button type="button">Show window</button>
	</div>`

	style.textContent = CSS
	note.style.cssText = `--bg: ${colours.bg}; --text: ${colours.text}; --muted: ${colours.muted}; --control: ${colours.control};`
	note.prepend(glyph(ICONS.passkey))
	find(note, "button")?.addEventListener("click", showWindow)
	shadow.append(style, note)
	document.documentElement.append(host)

	// Right under Roblox's dialog when it exists and has room. Otherwise at the bottom.
	const dialog = find(document, ".modal-dialog .modal-content")

	const place = () => {
		const rect = dialog?.isConnected ? dialog.getBoundingClientRect() : null
		const top = rect && rect.height > 0 ? rect.bottom + GAP : null

		if (top !== null && top + note.offsetHeight + GAP <= window.innerHeight) {
			host.style.setProperty("top", `${Math.round(top)}px`)
			host.style.setProperty("bottom", "auto")
		} else {
			host.style.removeProperty("top")
			host.style.removeProperty("bottom")
		}
	}

	const observer = new ResizeObserver(place)

	if (dialog) {
		observer.observe(dialog)
	}

	window.addEventListener("resize", place)
	place()

	return () => {
		observer.disconnect()
		window.removeEventListener("resize", place)
		host.remove()
	}
}
