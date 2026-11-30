import { choice, defineSettings, setting, toggle } from "@/platform/settings/declare"

export const previewSettings = defineSettings("general", {
	hoverPreview: toggle({
		default: true,
		label: "Hover Previewer",
		desc: "Previews items when you hover them",
		mode: "general.hoverPreviewMode",
		panel: { page: "itemdetails", section: "previewer", order: 30 },
	}),
	// Set along with hoverPreview by its switch, and applies without a reload.
	hoverPreviewMode: setting({ default: "always", validValues: ["always", "never"] }),
	previewLayeredClothing: toggle({
		default: true,
		label: "Layered Clothing",
		desc: "Fits layered clothing to your avatar in previews",
		panel: { page: "itemdetails", section: "previewer", order: 40 },
	}),
})

export const assetToolSettings = defineSettings("itemdetails", {
	itemPreviewer: toggle({
		default: true,
		label: "Item Previewer",
		desc: "Shows the item on your avatar in 3D",
		panel: { page: "itemdetails", section: "previewer", order: 10 },
	}),
	itemPreviewerMode: choice({
		default: "always",
		options: [
			["never", "Never"],
			["animations", "For animations"],
			["always", "Always"],
		],
		label: "Open Automatically",
		desc: "When the previewer opens automatically",
		requires: "itemdetails.itemPreviewer",
		panel: { page: "itemdetails", section: "previewer", order: 20 },
	}),

	explorerButton: toggle({
		default: true,
		label: "Explorer Button",
		desc: "Adds a button to look inside models and packages",
		panel: { page: "itemdetails", order: 50 },
	}),
	downloadButton: toggle({
		default: true,
		label: "Download Button",
		desc: "Adds a button to download the item",
		panel: { page: "itemdetails", order: 60 },
	}),
	contentButton: toggle({
		default: true,
		label: "Content Button",
		desc: "Adds a button to open an item's template or texture",
		panel: { page: "itemdetails", order: 70 },
	}),
})
