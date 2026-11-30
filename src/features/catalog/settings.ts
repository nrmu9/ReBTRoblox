import { defineSettings, toggle } from "@/platform/settings/declare"

export const catalogSettings = defineSettings("catalog", {
	enabled: toggle({
		default: true,
		label: "Marketplace features",
		panel: { page: "catalog", master: true },
	}),
	showOwnedAssets: toggle({
		default: false,
		label: "Show Owned Items",
		desc: "Marks items you already own",
		panel: { page: "catalog", order: 10 },
	}),
})
