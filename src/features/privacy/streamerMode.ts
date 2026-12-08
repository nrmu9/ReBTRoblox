import { defineFeature } from "@/runtime/define"

// The rows of "Devices where you're logged in". css/early.css hides their locations.
const SESSION_ROW =
	"ul:has(> li:first-child .icon-regular-circle-question):has(> li .icon-regular-chevron-large-right) > li:not(:first-child)"
const HIDE = "btr-streamer-hide"
// The session dialog lists device, location, last active and delays. Only its position marks the location.
const DIALOG_LOCATION = '[role="dialog"] ul > li:nth-child(2) .text-body-medium'
const OPEN_WAIT = 5000

/** Streamer Mode hides the location in a signed-in device's dialog. */
export const streamerSessionsFeature = defineFeature({
	id: "streamerSessions",
	settings: "general.streamerMode",
	pages: "account",
	run({ on, observe, signal }) {
		let openedAt = 0
		const hidden: Element[] = []

		const opening = (ev: Event) => {
			if (ev.target instanceof Element && ev.target.closest(SESSION_ROW)) {
				openedAt = Date.now()
			}
		}

		on(document, "click", opening, { capture: true })
		on(document, "keydown", opening, { capture: true })

		// A mutation callback runs before the dialog is painted.
		observe(document.body, { childList: true, subtree: true }, () => {
			if (Date.now() - openedAt > OPEN_WAIT) {
				return
			}

			const lines = document.querySelectorAll(DIALOG_LOCATION)

			for (let i = 0; i < lines.length; i++) {
				const line = lines[i]

				if (line && !line.classList.contains(HIDE)) {
					line.classList.add(HIDE)
					hidden.push(line)
				}
			}
		})

		signal.addEventListener(
			"abort",
			() => {
				for (const line of hidden) {
					line.classList.remove(HIDE)
				}
			},
			{ once: true },
		)
	},
})
