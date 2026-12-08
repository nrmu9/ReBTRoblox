import { html } from "@/dom/html"
import { leave } from "@/dom/leave"
import { injectScript } from "@/platform/messaging"
import { pageEvent } from "@/platform/pageEvents"
import { devHold, onRateLimits } from "@/platform/rateLimit"
import { SETTINGS } from "@/platform/settings"
import { stateLayer } from "@/ui/stateLayer"
import { toastArea } from "@/ui/toast"
import { req } from "@/dom/query"
import { on } from "@/dom/events"

const remaining = (seconds: number) =>
	seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`

export const startRateLimitNotice = (): void => {
	let note: HTMLElement | null = null
	let timer: ReturnType<typeof setInterval> | undefined
	let until = 0
	// A note closed by hand stays closed until that wait ends.
	let dismissed = 0

	const render = () => {
		const left = Math.ceil((until - Date.now()) / 1000)

		if (left <= 0 || until <= dismissed || !SETTINGS.get("general.rateLimitNotice")) {
			leave(note)
			note = null
			clearInterval(timer)
			timer = undefined
			return
		}

		if (!note) {
			note = html`<button
				type="button"
				class="btr-rate-limit-note relative clip group/interactable cursor-pointer bg-surface-100 stroke-muted stroke-standard radius-circle shadow-transient-high text-body-small content-default padding-x-medium padding-y-xsmall"
				role="status"
			>
				<span class="relative btr-rate-limit-text"></span>
			</button>`
			note.prepend(stateLayer())
			note.title =
				"Roblox is limiting requests, so ReBTRoblox is waiting before it sends more. Click to hide"
			on(note, "click", () => {
				dismissed = until
				render()
			})
			toastArea().append(note)
		}

		req(note, ".btr-rate-limit-text").textContent = `Rate limited by Roblox · ${remaining(left)}`
	}

	onRateLimits((limits) => {
		until = Math.max(0, ...Object.values(limits))

		if (until > Date.now() && !timer) {
			timer = setInterval(render, 1000)
		}

		render()
	})

	SETTINGS.onChange("general.rateLimitNotice", render)

	// Dev builds: btrRateLimit(seconds) in the page console.
	if (__DEV__) {
		const devRateLimitEvent = pageEvent("devRateLimit", (value) =>
			typeof value === "number" && value > 0 ? value : null,
		)

		injectScript.listen(devRateLimitEvent, (seconds) => devHold(Math.min(seconds, 300)))
	}
}
