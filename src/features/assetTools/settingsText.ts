import { defineSettingsText } from "@/platform/settings/text"
import { previewSettings, assetToolSettings } from "@/features/assetTools/settings"

export const previewSettingsText = defineSettingsText(previewSettings, {
	hoverPreview: {
		label: "Hover Previewer",
		desc: "Previews items when you hover them",
		mode: "general.hoverPreviewMode",
		panel: { page: "itemdetails", section: "previewer", order: 30 },
	},
	previewLayeredClothing: {
		label: "Layered Clothing",
		desc: "Fits layered clothing to your avatar in previews",
		panel: { page: "itemdetails", section: "previewer", order: 40 },
	},
})

export const assetToolSettingsText = defineSettingsText(assetToolSettings, {
	itemPreviewer: {
		label: "Item Previewer",
		desc: "Shows the item on your avatar in 3D",
		panel: { page: "itemdetails", section: "previewer", order: 10 },
	},
	itemPreviewerMode: {
		options: { never: "Never", animations: "For animations", always: "Always" },
		label: "Open Automatically",
		desc: "When the previewer opens automatically",
		requires: "itemdetails.itemPreviewer",
		panel: { page: "itemdetails", section: "previewer", order: 20 },
	},
	explorerButton: {
		label: "Explorer Button",
		desc: "Adds a button to look inside models and packages",
		panel: { page: "itemdetails", order: 50 },
	},
	downloadButton: {
		label: "Download Button",
		desc: "Adds a button to download the item",
		panel: { page: "itemdetails", order: 60 },
	},
	contentButton: {
		label: "Content Button",
		desc: "Adds a button to open an item's template or texture",
		panel: { page: "itemdetails", order: 70 },
	},
})
