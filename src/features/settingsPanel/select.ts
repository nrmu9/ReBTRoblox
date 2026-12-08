import type { OpenSettingsModal } from "@/features/settingsPanel/state"
import { findAll } from "@/dom/query"
import { must } from "@/util"
import { dropdownFor } from "@/ui/dropdown"

const nativeValue = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")

/**
 * Shows a panel's selects as Roblox's dropdown. Each list opens inside the panel, so it takes the
 * panel's styles and stays out of the inert page. The hidden select stays the only place the value lives.
 */
export const selectUpgrader =
	(layer: HTMLElement, signal?: AbortSignal): ((select: HTMLSelectElement) => void) =>
	(select) => {
		const label = select.getAttribute("aria-label") ?? ""
		const size = select.dataset["size"] === "small" ? "small" : "medium"
		const shown = dropdownFor(select, { label, size, layer, ...(signal ? { signal } : {}) })

		if (!label) {
			shown.trigger.removeAttribute("aria-label")
		}

		// Its label's for= points at the trigger now.
		if (select.id) {
			shown.trigger.id = select.id
			select.removeAttribute("id")
		}

		select.after(shown.element)

		// The rest of the panel sets the value directly, which fires no event.
		Object.defineProperty(select, "value", {
			configurable: true,
			get: () => must(nativeValue?.get, "select value getter").call(select),
			set: (value: unknown) => {
				must(nativeValue?.set, "select value setter").call(select, value)
				shown.sync()
			},
		})
	}

export const upgradeSelects = (state: OpenSettingsModal) => {
	const modal: HTMLElement = state.settingsDiv
	const upgradeSelect = selectUpgrader(modal)

	for (const select of findAll(modal, ".btr-select select")) {
		upgradeSelect(select)
	}

	state["upgradeSelect"] = upgradeSelect
}
