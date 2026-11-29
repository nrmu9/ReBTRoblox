import { html } from "@/core/html"
import { leave } from "@/core/leave"
import { injectScript } from "@/core/messaging"
import { devHold, onRateLimits } from "@/core/rateLimit"
import { SETTINGS } from "@/feat/settings"

const remaining = (seconds: number) =>
	seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`

export const startRateLimitNotice = (): void => {
	let note: HTMLElement | null = null
	let timer: ReturnType<typeof setInterval> | undefined
	let until = 0
	// Closed by hand, it stays closed for that wait.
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
				<div
					aria-hidden="true"
					class="absolute inset-[0] transition-colors group-hover/interactable:bg-[var(--color-state-hover)] group-active/interactable:bg-[var(--color-state-press)]"
				></div>
				<span class="relative btr-rate-limit-text"></span>
			</button>`
			note.title =
				"Roblox is limiting requests, so ReBTRoblox is waiting before it sends more. Click to hide"
			note.$on("click", () => {
				dismissed = until
				render()
			})
			;(document.body ?? document.documentElement).append(note)
		}

		note.$req(".btr-rate-limit-text").textContent = `Rate limited by Roblox · ${remaining(left)}`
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
		injectScript.listen("devRateLimit", (seconds: unknown) => {
			if (typeof seconds === "number" && seconds > 0) {
				devHold(Math.min(seconds, 300))
			}
		})
	}
}
