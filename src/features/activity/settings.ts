import { choice, defineSettings, json, setting, toggle } from "@/platform/settings/declare"
import { readIdList } from "@/platform/settings/json"
import { readOverrides } from "@/features/activity/schedule"

export const activitySettings = defineSettings("profile", {
	lastSeen: toggle(true),
	liveTracking: toggle(true),
	friendLog: toggle(true),
	unfriendAlert: toggle(true),

	// Private settings never reach the page, where any script could read them.
	watchedUsers: json({ default: [], read: readIdList, private: true }),
	// The universe and community ids being tracked
	trackedGames: json({ default: [], read: readIdList, private: true }),
	trackedGroups: json({ default: [], read: readIdList, private: true }),
	// Set by the Checking speed row.
	checkSpeed: setting({
		default: "normal",
		validValues: ["slowest", "slow", "normal", "fast", "faster", "fastest"],
	}),
	// `${kind}:${id}` to a speed, for anything not at checkSpeed.
	checkSpeeds: json({ default: {}, read: readOverrides, private: true }),
	activityLimit: choice(["100", "250", "500", "1000", "2000", "0"], "250"),
	trackedLimit: choice(["25", "50", "100", "250", "500", "0"], "100"),
})
