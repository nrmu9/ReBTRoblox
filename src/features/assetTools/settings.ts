import { choice, defineSettings, setting, toggle } from "@/platform/settings/declare"

export const previewSettings = defineSettings("general", {
	hoverPreview: toggle(true),
	// Set along with hoverPreview by its switch, and applies without a reload.
	hoverPreviewMode: setting({ default: "always", validValues: ["always", "never"] }),
	previewLayeredClothing: toggle(true),
})

export const assetToolSettings = defineSettings("itemdetails", {
	itemPreviewer: toggle(true),
	itemPreviewerMode: choice(["never", "animations", "always"], "always"),

	explorerButton: toggle(true),
	downloadButton: toggle(true),
	contentButton: toggle(true),
})
