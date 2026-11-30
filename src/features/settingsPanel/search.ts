import type { OpenSettingsModal } from "@/features/settingsPanel/state"
import { on } from "@/dom/events"
import { req, findAll } from "@/dom/query"

export const setupSearch = (modal: OpenSettingsModal) => {
	const input = req(modal.settingsDiv, ".btr-settings-search input") as HTMLInputElement
	const empty = req(modal.settingsDiv, ".btr-settings-empty")
	const main = req(modal.settingsDiv, ".btr-settings")

	const clear = req(modal.settingsDiv, ".btr-settings-search-clear")

	const run = () => {
		clear.hidden = !input.value
		const words = input.value.toLowerCase().split(/\s+/).filter(Boolean)
		modal["searching"] = words.length > 0
		main.classList.toggle("btr-settings-searching", modal["searching"])

		let any = false

		for (const page of Object.values(modal.contentDivs) as HTMLElement[]) {
			let pageHits = 0

			for (const row of findAll<HTMLElement>(page, ".btr-setting-row")) {
				const text =
					`${row.textContent} ${row.dataset["search"] ?? ""} ${row.dataset["path"] ?? ""} ${page.dataset["label"]}`.toLowerCase()
				const hit = !modal["searching"] || words.every((word) => text.includes(word))

				row.classList.toggle("btr-setting-filtered", !hit)
				pageHits += hit ? 1 : 0
			}

			for (const card of findAll<HTMLElement>(page, ".btr-setting-card")) {
				card.classList.toggle(
					"btr-setting-filtered",
					modal["searching"] && !card.querySelector(".btr-setting-row:not(.btr-setting-filtered)"),
				)
			}

			page.classList.toggle("btr-page-hit", modal["searching"] && pageHits > 0)
			any ||= pageHits > 0
		}

		empty.hidden = !modal["searching"] || any
		req(modal.settingsDiv, ".btr-settings-title").textContent = modal["searching"]
			? "Search"
			: ((modal.currentContent && modal.contentDivs[modal.currentContent]?.dataset["label"]) ?? "")
	}

	on(input, "input", run)

	on(clear, "click", (ev: Event) => {
		ev.preventDefault()
		input.value = ""
		run()
		input.focus()
	})

	modal["clearSearch"] = () => {
		if (input.value) {
			input.value = ""
			run()
		}
	}
}
