import { defineSettings, toggle } from "@/platform/settings/declare"

export const createSettings = defineSettings("create", {
	enabled: toggle({
		default: true,
		label: "Creator Hub features",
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
})
