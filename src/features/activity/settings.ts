import { choice, defineSettings, json, setting, toggle } from "@/platform/settings/declare"
import { readIdList, readIdsOf } from "@/platform/settings/json"
import { readOverrides } from "@/features/activity/schedule"
import { isGroupId, isUserId } from "@/api/ids"

export const activitySettings = defineSettings("profile", {
	lastSeen: toggle(true),
	liveTracking: toggle(true),
	friendLog: toggle(true),
	unfriendAlert: toggle(true),
	keepHidden: choice(["watched", "friends", "opened"], "friends"),

	// Private settings never reach the page, where any script could read them.
	watchedUsers: json({ default: [], read: readIdsOf(isUserId), private: true }),
	// Universe ids and community ids.
	trackedGames: json({ default: [], read: readIdList, private: true }),
	trackedGroups: json({ default: [], read: readIdsOf(isGroupId), private: true }),
	checkSpeed: setting({
		default: "normal",
		validValues: ["slowest", "slow", "normal", "fast", "faster", "fastest"],
	}),
	// `${kind}:${id}` to a speed, for anything not at checkSpeed.
	checkSpeeds: json({ default: {}, read: readOverrides, private: true }),
	activityLimit: choice(["100", "250", "500", "1000", "2000", "0"], "250"),
	trackedLimit: choice(["25", "50", "100", "250", "500", "0"], "100"),
})
