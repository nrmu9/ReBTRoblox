import { storage } from "@/platform/extensionStorage"
import { defineFeature } from "@/runtime/define"
import { injectScript } from "@/platform/messaging"
import { SETTINGS } from "@/platform/settings"
import { compareVersions } from "@/features/whatsNew/version"

export type { Release } from "@/features/whatsNew/whatsNewMajor"

const loadShow = () => import("@/features/whatsNew/show").then((show) => show.styled.then(() => show))
let loaded = false

/** Several updates before a page is seen keep the oldest version, so the card covers all. */
export const recordUpdate = (details: chrome.runtime.InstalledDetails): void => {
	const to = chrome.runtime.getManifest().version

	if (
		details.reason !== "update" ||
		!details.previousVersion ||
		compareVersions(to, details.previousVersion) <= 0
	) {
		return
	}

	void storage.get("whatsNew").then(({ whatsNew: pending }) => {
		const from =
			pending && compareVersions(pending.from, details.previousVersion!) < 0
				? pending.from
				: details.previousVersion!

		return storage.set("whatsNew", { from, to })
	})
}

export const showCurrentNotes = (): void => {
	void loadShow().then((show) => {
		loaded = true
		show.showCurrentNotes()
	})
}

/** The card or dialog about what changed since the last version seen. */
export const whatsNewFeature = defineFeature({
	id: "whatsNew",
	pages: "www",
	run({ watch, signal, onSettingChange }) {
		const read = () =>
			void storage.get("whatsNew").then(({ whatsNew: pending }) => {
				if (!pending || !SETTINGS.get("general.whatsNew")) {
					if (loaded) {
						void loadShow().then((show) => show.hideNotes())
					}
					return
				}

				void loadShow().then((show) => {
					loaded = true
					show.showPending(pending.from, pending.to, () => void storage.remove("whatsNew"))
				})
			})

		// Dismissed on one tab, gone from the others.
		storage.onChanged("whatsNew", read, { signal })

		onSettingChange("general.whatsNew", read)
		watch("body", read, { once: true })

		// Dev builds: btrWhatsNew() or btrWhatsNew("4.3.0") in the page console. Nothing is stored.
		if (__DEV__) {
			injectScript.listen("devWhatsNew", (from: unknown) => {
				void loadShow().then((show) => {
					loaded = true
					show.showSince(typeof from === "string" ? from : null)
				})
			})
		}
	},
})
