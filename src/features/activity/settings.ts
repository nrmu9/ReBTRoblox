import { choice, defineSettings, hidden, setting, toggle } from "@/platform/settings/declare"

export const activitySettings = defineSettings("profile", {
	lastSeen: toggle({
		default: true,
		label: "Last Seen Online",
		desc: "Shows when someone was last online and what they were doing, and turns all activity recording on or off. It's based on what ReBTRoblox has seen on this device",
		requires: "none",
		panel: { page: "activity", order: 10 },
	}),
	liveTracking: toggle({
		default: true,
		label: "Track Friends in the Background",
		// Chrome stops a background connection, so there friends are recorded only through open Roblox tabs.
		desc: __MV3__
			? "Firefox only. In Chrome, friends are recorded while a Roblox tab is open"
			: "Keeps recording your friends' activity while your browser is open, even without a Roblox tab",
		requires: "profile.lastSeen",
		panel: { page: "activity", order: 20 },
	}),
	friendLog: toggle({
		default: true,
		label: "Friend Log",
		desc: "Records friends you add and lose, friend requests, and who follows and unfollows you",
		requires: "profile.lastSeen",
		panel: { page: "activity", order: 30 },
	}),
	unfriendAlert: toggle({
		default: true,
		label: "Unfriend Alerts",
		desc: "Tells you on Roblox when you lose a friend, and who it was",
		requires: "profile.friendLog",
		panel: { page: "activity", order: 40 },
	}),

	// Private settings never reach the page, where any script could read them.
	watchedUsers: hidden({ default: "", private: true }),
	// JSON lists of the universe and community ids being tracked
	trackedGames: hidden({ default: "", private: true }),
	trackedGroups: hidden({ default: "", private: true }),
	// Set by the Checking speed row.
	checkSpeed: setting({
		default: "normal",
		validValues: ["slowest", "slow", "normal", "fast", "faster", "fastest"],
	}),
	// JSON map of `${kind}:${id}` to a speed, for anything not at checkSpeed.
	checkSpeeds: hidden({ default: "", private: true }),
	activityLimit: choice({
		default: "250",
		options: [
			["100", "100 MB"],
			["250", "250 MB"],
			["500", "500 MB"],
			["1000", "1 GB"],
			["2000", "2 GB"],
			["0", "No limit"],
		],
		label: "Storage Limit",
		desc: "Recording stops when it reaches this size. Nothing is deleted automatically",
		requires: "none",
		panel: { page: "activity", section: "stored", order: 10 },
	}),
	trackedLimit: choice({
		default: "100",
		options: [
			["25", "25 MB"],
			["50", "50 MB"],
			["100", "100 MB"],
			["250", "250 MB"],
			["500", "500 MB"],
			["0", "No limit"],
		],
		label: "Tracked Counts Limit",
		desc: "Player and member counts of tracked games and communities stop at this size. Other activity keeps recording",
		requires: "none",
		panel: { page: "activity", section: "stored", order: 15 },
	}),
})
