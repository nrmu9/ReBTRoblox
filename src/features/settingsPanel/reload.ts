import { html } from "@/dom/html"
import { SETTING_PATHS, SETTINGS } from "@/platform/settings"
import type { OpenSettingsModal } from "@/features/settingsPanel/state"
import { on } from "@/dom/events"
import { req, findAll, find } from "@/dom/query"
import { appliesLive } from "@/features/settingsPanel/liveSettings"

export const setupReloadPrompt = (modal: OpenSettingsModal) => {
	const bar: HTMLElement = req(modal.settingsDiv, ".btr-settings-reload")

	for (const row of findAll(modal.settingsDiv, ".btr-setting-row[data-path]")) {
		if (!appliesLive(row.dataset["path"] ?? "")) {
			find(row, ".btr-setting-label")?.append(
				html`<span
					class="btr-setting-reload-mark"
					title="Applies after a reload"
					aria-label="Applies after a reload"
					>↻</span
				>`,
			)
		}
	}
	// Stored values are only booleans and strings, so they compare directly.
	const bootValues = new Map<string, unknown>(
		SETTING_PATHS.map((path) => [path, SETTINGS.getDynamic(path)]),
	)

	const dirty = new Set<string>()

	on(req(bar, "button"), "click", () => location.reload())

	SETTINGS.onChange((_value, _isDefault, settingPath) => {
		if (!settingPath || appliesLive(settingPath)) {
			return
		}

		if (bootValues.get(settingPath) === SETTINGS.getDynamic(settingPath)) {
			dirty.delete(settingPath)
		} else {
			dirty.add(settingPath)
		}

		bar.hidden = dirty.size === 0

		for (const row of findAll(modal.settingsDiv, ".btr-setting-row[data-path]")) {
			row.classList.toggle("btr-setting-pending", dirty.has(row.dataset["path"] ?? ""))
		}
	})
}
