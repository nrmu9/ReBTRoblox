import { defineSettings, toggle } from "@/platform/settings/declare"

export const itemFactSettings = defineSettings("itemdetails", {
	partOfBundle: toggle({
		default: true,
		label: "Part of Bundle",
		desc: "Shows which bundles an item comes in",
		panel: { page: "itemdetails", order: 80 },
	}),
	previousPrice: toggle({
		default: true,
		label: "Previous Price",
		desc: "Shows what an off-sale item last cost",
		panel: { page: "itemdetails", order: 90 },
	}),
	ownedSince: toggle({
		default: true,
		label: "Owned Since",
		desc: "Shows when you got an item you own",
		panel: { page: "itemdetails", order: 100 },
	}),
	lastEquipped: toggle({
		default: true,
		label: "Last Equipped",
		desc: "Shows when you last wore an item you own",
		panel: { page: "itemdetails", order: 110 },
	}),
	friendsOwn: toggle({
		default: true,
		label: "Friends Who Own It",
		desc: "Shows which of your friends own an item. Click to see them all",
		panel: { page: "itemdetails", order: 120 },
	}),
})
