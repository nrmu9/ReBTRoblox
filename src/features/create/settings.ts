import { defineSettings, toggle } from "@/platform/settings/declare"

export const createSettings = defineSettings("create", {
	enabled: toggle({
		default: true,
		label: "Creator Hub features",
		desc: "Turns on ReBTRoblox's changes to the Creator Hub",
		panel: { page: "create", master: true },
	}),
	assetOptions: toggle({
		default: false,
		label: "Modify Asset Options",
		desc: "Adds extra links to your creations' menus",
		panel: { page: "create", order: 20 },
	}),
	downloadVersion: toggle({
		default: true,
		label: "Downloadable Version History",
		desc: "Lets you download older versions of your places and assets",
		panel: { page: "create", order: 10 },
	}),
	fixPasskeys: toggle({
		default: true,
		label: "Fix Passkeys in Firefox",
		desc: __MV3__
			? "Firefox only. Chrome doesn't need it"
			: "Lets a passkey saved in Bitwarden or another password manager pass the Creator Hub's 2-step verification, from a small roblox.com window",
		search: "security key bitwarden 2sv two step",
		panel: { page: "create", order: 30 },
	}),
})
