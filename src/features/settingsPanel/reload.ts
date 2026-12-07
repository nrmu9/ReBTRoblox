import { html } from "@/dom/html"
import { SETTING_PATHS, SETTINGS, type SettingPath } from "@/platform/settings"
import type { OpenSettingsModal } from "@/features/settingsPanel/state"
import { on } from "@/dom/events"
import { req, findAll, find } from "@/dom/query"

// Anything listed as live must handle being switched off again, not just on.
export const setupReloadPrompt = (modal: OpenSettingsModal) => {
	const APPLIES_LIVE: ReadonlySet<string> = new Set<SettingPath>([
		"general.syncSettings",
		"general.theme",
		"general.enableContextMenus",
		"general.robuxToUSDRate",
		"general.robuxToCashCustom",
		"general.hideSponsored",
		"general.hiddenThings",
		"general.hiddenKeywords",
		"general.alwaysShown",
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
		"general.slashToSearch",
		"general.streamerMode",
		"navigation.hideMessageCount",
		"navigation.hideRequestCount",
		"inventory.defaultTab",
		"profile.friendsTab",
		"messages.defaultTab",
		"profile.usernameInTitle",
	])

	const bar: HTMLElement = req(modal.settingsDiv, ".btr-settings-reload")

	for (const row of findAll(modal.settingsDiv, ".btr-setting-row[data-path]")) {
		if (!APPLIES_LIVE.has(row.dataset["path"] ?? "")) {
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
	// Settings hold only booleans and strings, so values compare directly.
	const bootValues = new Map<string, unknown>(SETTING_PATHS.map((path) => [path, SETTINGS.get(path)]))

	const dirty = new Set<string>()

	on(req(bar, "button"), "click", () => location.reload())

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

		for (const row of findAll(modal.settingsDiv, ".btr-setting-row[data-path]")) {
			row.classList.toggle("btr-setting-pending", dirty.has(row.dataset["path"] ?? ""))
		}
	})
}
