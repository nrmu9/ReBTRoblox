import { defineSettingsText } from "@/platform/settings/text"
import { activitySettings } from "@/features/activity/settings"

export const activitySettingsText = defineSettingsText(activitySettings, {
	lastSeen: {
		label: "Last Seen Online",
		desc: "Shows when someone was last online and what they were doing. It also turns all activity recording on or off. It's based on what ReBTRoblox has seen on this device",
		requires: "none",
		panel: { page: "activity", order: 10 },
	},
	liveTracking: {
		label: "Track Friends in the Background",
		// Chrome stops background connections, so it records friends only through open Roblox tabs.
		desc: __MV3__
			? "Firefox only. In Chrome, friends are recorded while a Roblox tab is open"
			: "Keeps recording your friends' activity while your browser is open, even without a Roblox tab",
		requires: "profile.lastSeen",
		panel: { page: "activity", order: 20 },
	},
	friendLog: {
		label: "Friend Log",
		desc: "Records friends you add and lose, friend requests, and who follows and unfollows you",
		requires: "profile.lastSeen",
		panel: { page: "activity", order: 30 },
	},
	unfriendAlert: {
		label: "Unfriend Alerts",
		desc: "Tells you on Roblox when you lose a friend, and who it was",
		requires: "profile.friendLog",
		panel: { page: "activity", order: 40 },
	},
	keepHidden: {
		options: {
			watched: "People you watch",
			friends: "People you watch and your friends",
			opened: "Everyone whose profile you open",
		},
		label: "Keep Hidden Profile Details",
		desc: "Saves bios, past usernames and friend lists so they still show once someone hides them. Friend lists come from people you watch, and with the last choice from any friends page you open",
		requires: "profile.lastSeen",
		panel: { page: "activity", order: 45 },
	},
	activityLimit: {
		options: {
			"100": "100 MB",
			"250": "250 MB",
			"500": "500 MB",
			"1000": "1 GB",
			"2000": "2 GB",
			"0": "No limit",
		},
		label: "Storage Limit",
		desc: "Recording stops when it reaches this size. Nothing is deleted automatically",
		requires: "none",
		panel: { page: "activity", section: "stored", order: 10 },
	},
	trackedLimit: {
		options: {
			"25": "25 MB",
			"50": "50 MB",
			"100": "100 MB",
			"250": "250 MB",
			"500": "500 MB",
			"0": "No limit",
		},
		label: "Tracked Counts Limit",
		desc: "Player and member counts of tracked games and communities stop at this size. Other activity keeps recording",
		requires: "none",
		panel: { page: "activity", section: "stored", order: 15 },
	},
})
