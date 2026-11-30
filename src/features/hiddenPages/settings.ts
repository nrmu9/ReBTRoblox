import { defineSettings, toggle } from "@/platform/settings/declare"

export const bannedProfileSettings = defineSettings("profile", {
	bannedProfiles: toggle({
		default: true,
		label: "View Banned Profiles",
		desc: "Shows what's still public about a banned account, where Roblox shows an error",
		requires: "none",
		panel: { page: "profile", order: 190 },
	}),
})

export const hiddenItemSettings = defineSettings("itemdetails", {
	hiddenItems: toggle({
		default: true,
		label: "View Hidden Items",
		desc: "Shows the page of a moderated or hidden item or bundle, where Roblox sends you back to the Marketplace",
		requires: "none",
		panel: { page: "itemdetails", order: 130 },
	}),
})
