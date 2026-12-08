import { defineSettingsText } from "@/platform/settings/text"
import { avatarSettings } from "@/features/avatar/settings"

export const avatarSettingsText = defineSettingsText(avatarSettings, {
	enabled: {
		label: "Avatar editor features",
		desc: "Turns on ReBTRoblox's changes to the avatar editor",
		panel: { page: "avatar", master: true },
	},
	removeAccessoryLimits: {
		label: "Remove Accessory Limits",
		desc: "Lets you wear more accessories at once",
		panel: { page: "avatar", order: 10 },
	},
	removeLayeredLimits: {
		label: "Remove Layered Clothing Limits",
		desc: "Lets you wear more layered clothing at once",
		requires: "avatar.removeAccessoryLimits",
		panel: { page: "avatar", order: 20 },
	},
	fullRangeBodyColors: {
		label: "Full Range Body Colors",
		desc: "Lets you pick any body color",
		panel: { page: "avatar", order: 30 },
	},
	adjustAccessories: {
		label: "Adjust Accessories",
		desc: "Adds an Adjust button to move, rotate and resize your accessories",
		panel: { page: "avatar", order: 40 },
	},
	ignoreR6Warning: {
		label: "Skip R6 Switch Warning",
		desc: "Switches to R6 without asking first",
		panel: { page: "avatar", order: 50 },
	},
	inventorySearch: {
		label: "Search and Filters",
		desc: "Adds a search bar to the avatar editor that finds your items across every category. It can sort them and filter by type, creator, limiteds, UGC and off-sale items",
		panel: { page: "avatar", order: 60 },
	},
	stickyPreview: {
		label: "Sticky Avatar Preview",
		desc: "Keeps your avatar in view while you scroll through your items",
		panel: { page: "avatar", order: 70 },
	},
})
