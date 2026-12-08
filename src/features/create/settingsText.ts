import { defineSettingsText } from "@/platform/settings/text"
import { createSettings } from "@/features/create/settings"

export const createSettingsText = defineSettingsText(createSettings, {
	enabled: {
		label: "Creator Hub features",
		desc: "Turns on ReBTRoblox's changes to the Creator Hub",
		panel: { page: "create", master: true },
	},
	assetOptions: {
		label: "Modify Asset Options",
		desc: "Adds extra links to your creations' menus",
		panel: { page: "create", order: 20 },
	},
	downloadVersion: {
		label: "Downloadable Version History",
		desc: "Lets you download older versions of your places and assets",
		panel: { page: "create", order: 10 },
	},
	fixPasskeys: {
		label: "Fix Passkeys in Firefox",
		desc: __MV3__
			? "Firefox only. Chrome doesn't need it"
			: "Lets a passkey from Bitwarden or another password manager pass the Creator Hub's 2-step verification. It opens a small roblox.com window to do it",
		search: "security key bitwarden 2sv two step",
		panel: { page: "create", order: 30 },
	},
})
