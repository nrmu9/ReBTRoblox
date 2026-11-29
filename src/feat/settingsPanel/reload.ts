import { html } from "@/core/html"
import { SETTING_PATHS, SETTINGS, type SettingPath } from "@/feat/settings"
import type { SettingsModalState } from "@/feat/settingsPanel/state"

// Anything listed as live must handle being switched off again, not just on.
export const setupReloadPrompt = (modal: SettingsModalState) => {
	const APPLIES_LIVE: ReadonlySet<string> = new Set<SettingPath>([
		"general.syncSettings",
		"general.theme",
		"general.enableContextMenus",
		"general.robuxToUSDRate",
		"general.robuxToCashCustom",
		"general.hideSponsored",
		"navigation.noHamburger",
		"navigation.elements",
		"navigation.order",
		"navigation.hiddenItems",
		"home.hiddenSections",
		"messages.markAllAsRead",
		"messages.pageJump",
		"general.hideChat",
		"general.smallChatButton",
		"general.whatsNew",
		"general.voiceChatStatus",
		"general.hoverPreviewMode",
		"profile.liveTracking",
		"profile.activityLimit",
		"profile.friendLog",
		"itemdetails.itemPreviewer",
		"itemdetails.explorerButton",
		"itemdetails.downloadButton",
		"itemdetails.contentButton",
	])

	const bar: HTMLElement = modal.settingsDiv.$req(".btr-settings-reload")

	for (const row of modal.settingsDiv.$findAll(".btr-setting-row[data-path]")) {
		if (!APPLIES_LIVE.has(row.dataset.path)) {
			row.$find(".btr-setting-label")?.append(
				html`<span
					class="btr-setting-reload-mark"
					title="Applies after a reload"
					aria-label="Applies after a reload"
					>↻</span
				>`,
			)
		}
	}
	// Settings hold only booleans and strings, so values compare directly.
	const bootValues = new Map<string, unknown>(SETTING_PATHS.map((path) => [path, SETTINGS.get(path)]))

	const dirty = new Set<string>()

	bar.$req("button").$on("click", () => location.reload())

	SETTINGS.onChange((value, _isDefault, settingPath) => {
		if (!settingPath || APPLIES_LIVE.has(settingPath)) {
			return
		}

		if (bootValues.get(settingPath) === value) {
			dirty.delete(settingPath)
		} else {
			dirty.add(settingPath)
		}

		bar.hidden = dirty.size === 0

		for (const row of modal.settingsDiv.$findAll(".btr-setting-row[data-path]")) {
			row.classList.toggle("btr-setting-pending", dirty.has(row.dataset.path))
		}
	})
}
