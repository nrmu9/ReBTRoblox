import { emit } from "@/dom/btrEvents"
import { storage, type ActivityLevel } from "@/platform/extensionStorage"
import { defineFeature } from "@/runtime/define"
import { html } from "@/dom/html"
import { formatBytes } from "@/features/activity/data"
import { SETTINGS } from "@/platform/settings"
import { toastArea } from "@/ui/toast"
import { leave } from "@/dom/leave"
import { req } from "@/dom/query"
import { on } from "@/dom/events"

// Dismissing a notice hides it until the next level.

let toast: HTMLElement | null = null

const show = (state: ActivityLevel | undefined, dismissed: number) => {
	const previous = toast
	toast = null

	if (!state || state.level <= dismissed || !SETTINGS.get("profile.lastSeen")) {
		leave(previous)
		return
	}

	previous?.remove()

	const usage = `${formatBytes(state.bytes)} of ${formatBytes(state.limitBytes)}`

	toast = html`<div class="btr-activity-toast" role="status" data-level="${state.level}">
		<div class="btr-activity-toast-text">
			<strong
				>${state.level >= 2 ? "Activity history is full" : "Activity history is nearly full"}</strong
			>
			<span
				>${
					state.level >= 2
						? `It's using ${usage}. New activity isn't being recorded.`
						: `It's using ${usage}. Recording stops when it's full.`
				}</span
			>
		</div>
		<div class="btr-activity-toast-actions">
			<button type="button" class="btr-activity-toast-manage">Manage</button>
			<button type="button" class="btr-activity-toast-dismiss">Dismiss</button>
		</div>
	</div>`

	on(req(toast, ".btr-activity-toast-manage"), "click", () => emit("btr-open-settings", "activity"))

	on(req(toast, ".btr-activity-toast-dismiss"), "click", () => {
		void storage.set("activityLevelDismissed", state.level)
	})

	toastArea().append(toast)
}

/** A notice when activity history is nearly or fully out of room. */
export const activityWarningFeature = defineFeature({
	id: "activityWarning",
	pages: "www",
	run({ watch, signal }) {
		const read = () =>
			void storage
				.get(["activityLevel", "activityLevelDismissed"])
				.then((data) => show(data.activityLevel, Number(data.activityLevelDismissed ?? 0)))

		storage.onChanged(
			["activityLevel", "activityLevelDismissed"],
			(changes) => {
				// Back under the limit, a later warning should show again.
				if (changes.activityLevel?.newValue?.level === 0) {
					void storage.set("activityLevelDismissed", 0)
				}

				read()
			},
			{ signal },
		)

		watch("body", read, { once: true })
	},
})
