import { defineSettings, toggle } from "@/platform/settings/declare"

export const groupSettings = defineSettings("groups", {
	enabled: toggle({
		default: true,
		label: "Community page features",
		desc: "Turns on ReBTRoblox's changes to community pages",
		panel: { page: "groups", master: true },
	}),
	modifyLayout: toggle({
		default: true,
		label: "Modify Layout",
		desc: "Rearranges the community page and adds a payouts tab",
		panel: { page: "groups", order: 10 },
	}),
	exactCounts: toggle({
		default: true,
		label: "Exact Member Counts",
		desc: "Shows exact member counts on community pages",
		panel: { page: "groups", order: 20 },
	}),
	communityStats: toggle({
		default: true,
		label: "Created Date and Visits",
		desc: "Shows when a community was made and the total visits of its public experiences",
		requires: "none",
		panel: { page: "groups", order: 40 },
	}),
	pendingTab: toggle({
		default: true,
		label: "Pending Requests",
		desc: "Adds Joined and Pending tabs to your communities list, so you can see the communities you've asked to join",
		requires: "none",
		panel: { page: "groups", order: 50 },
	}),
	bulkLeave: toggle({
		default: true,
		label: "Leave Several at Once",
		desc: "Adds Select to your communities list to leave several in one go. Ones you own can't be picked. It lists them and asks first",
		requires: "none",
		panel: { page: "groups", order: 60 },
	}),
})
