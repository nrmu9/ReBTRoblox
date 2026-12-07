import { choice, defineSettings, hidden, setting, toggle } from "@/platform/settings/declare"

export const activitySettings = defineSettings("profile", {
	lastSeen: toggle(true),
	liveTracking: toggle(true),
	friendLog: toggle(true),
	unfriendAlert: toggle(true),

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
	activityLimit: choice(["100", "250", "500", "1000", "2000", "0"], "250"),
	trackedLimit: choice(["25", "50", "100", "250", "500", "0"], "100"),
})
