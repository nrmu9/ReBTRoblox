import { defineSettingsText } from "@/platform/settings/text"
import { itemFactSettings } from "@/features/itemFacts/settings"

export const itemFactSettingsText = defineSettingsText(itemFactSettings, {
	partOfBundle: {
		label: "Part of Bundle",
		desc: "Shows which bundles an item comes in",
		panel: { page: "itemdetails", order: 80 },
	},
	previousPrice: {
		label: "Previous Price",
		desc: "Shows what an off-sale item last cost",
		panel: { page: "itemdetails", order: 90 },
	},
	ownedSince: {
		label: "Owned Since",
		desc: "Shows when you got an item you own",
		panel: { page: "itemdetails", order: 100 },
	},
	lastEquipped: {
		label: "Last Equipped",
		desc: "Shows when you last wore an item you own",
		panel: { page: "itemdetails", order: 110 },
	},
	friendsOwn: {
		label: "Friends Who Own It",
		desc: "Shows which of your friends own an item. Click to see them all",
		panel: { page: "itemdetails", order: 120 },
	},
})
