import { defineSettings, toggle } from "@/platform/settings/declare"

export const avatarSettings = defineSettings("avatar", {
	enabled: toggle({
		default: true,
		label: "Avatar editor features",
		panel: { page: "avatar", master: true },
	}),
	removeAccessoryLimits: toggle({
		default: true,
		label: "Remove Accessory Limits",
		desc: "Lets you wear more accessories at once",
		panel: { page: "avatar", order: 10 },
	}),
	removeLayeredLimits: toggle({
		default: true,
		label: "Remove Layered Clothing Limits",
		desc: "Lets you wear more layered clothing at once",
		requires: "avatar.removeAccessoryLimits",
		panel: { page: "avatar", order: 20 },
	}),
	fullRangeBodyColors: toggle({
		default: true,
		label: "Full Range Body Colors",
		desc: "Lets you pick any body color",
		panel: { page: "avatar", order: 30 },
	}),
	adjustAccessories: toggle({
		default: true,
		label: "Adjust Accessories",
		desc: "Adds an Adjust button to move, rotate and resize your accessories",
		panel: { page: "avatar", order: 40 },
	}),
	ignoreR6Warning: toggle({
		default: false,
		label: "Skip R6 Switch Warning",
		desc: "Switches to R6 without asking first",
		panel: { page: "avatar", order: 50 },
	}),
	inventorySearch: toggle({
		default: true,
		label: "Search and Filters",
		desc: "Adds a search bar to the avatar editor that finds your items across every category, with filters for type, creator, limiteds, UGC and off sale items, and sorting",
		panel: { page: "avatar", order: 60 },
	}),
	stickyPreview: toggle({
		default: true,
		label: "Sticky Avatar Preview",
		desc: "Keeps your avatar in view while you scroll through your items",
		panel: { page: "avatar", order: 70 },
	}),
	quickOutfits: toggle({
		default: true,
		label: "Quick Outfits",
		desc: "Adds a button beside Play on game pages to change into one of your saved outfits before you join. You can undo it right after",
		requires: "none",
		panel: { page: "avatar", order: 80 },
	}),
})
