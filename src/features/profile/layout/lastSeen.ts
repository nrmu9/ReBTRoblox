import { defineFeature, type FeatureContext } from "@/runtime/define"
import { refreshWatched } from "@/features/activity/data"
import { openActivity } from "@/features/activity/open"
import {
	getPresenceHistory,
	onPresenceHistoryChange,
	type PresenceSegment,
} from "@/features/activity/presence"
import { lastSeenAt } from "@/features/activity/shared"
import { addWatchMenuItem } from "@/features/activity/watchMenu"
import { clockFormat } from "@/util/clock"
import { waitForRobloxResponse } from "@/api/robloxResponses"
import { profileViewer } from "@/features/profile/viewer"
import { loggedInUser } from "@/runtime/user"
import { presence } from "@/api/cache"
import { dateSince, dateFormat } from "@/util/date"
import { req } from "@/dom/query"
import { listOf } from "@/api/check"
import { readPresence } from "@/api/endpoints/presence"
import { MINUTE } from "@/util/time"
import { Presence } from "@/api/enums"
import { toUserId, type UserId } from "@/api/ids"

/** A segment that ended this recently is still going. */
const CURRENT_FOR = MINUTE

/** The Last Seen Online stat in About, which opens their activity. */
const showLastSeen = (ctx: FeatureContext, userId: UserId, stat: HTMLElement) => {
	refreshWatched(userId)

	let segments: PresenceSegment[] = []
	let presenceOnline = false

	// Live changes since the page loaded say more than its presence.
	const isOnline = () => {
		const current = segments.at(-1)
		return current && current.to > Date.now() - CURRENT_FOR ? current.type > 0 : presenceOnline
	}

	const render = () => {
		if (ctx.signal.aborted) {
			return
		}

		const online = isOnline()

		// Shown with no history too, as the dialog is where watching starts.
		const when = lastSeenAt(segments)
		const value = req(stat, ".btr-stats-lastseen")
		value.textContent = online ? "Now" : when ? dateSince(new Date(when)) : "Not seen yet"
		// Only time this browser was open is seen, so they may have been on since.
		value.title = online
			? ""
			: `${when ? `${dateFormat(new Date(when), `MMM D, YYYY, ${clockFormat()}`)}. ` : ""}Seen only while your browser is open`
		stat.style.display = ""
	}

	// The history is on this device, so the stat shows straight away.
	void getPresenceHistory(userId).then((history) => {
		segments = history
		render()
	})

	const stop = onPresenceHistoryChange(userId, (history) => {
		segments = history
		render()
	})
	ctx.signal.addEventListener("abort", stop, { once: true })

	void waitForRobloxResponse(
		(url, json) => url.includes("presence.roblox.com/v1/presence/users") && !!presenceOf(json, userId),
	)
		.then((json) => (json ? presenceOf(json, userId) : presence.list([userId]).then(([found]) => found)))
		.then((found) => {
			presenceOnline = (found?.userPresenceType ?? Presence.Offline) > Presence.Offline
			render()
		})

	ctx.on(req(stat, ".btr-lastseen-toggle"), "click", () => {
		const name =
			document.querySelector(".stylistic-alts-username")?.textContent?.trim() ||
			document.title.replace(/ - Roblox$/, "")

		void openActivity(userId, name, isOnline, { isOwn: userId === loggedInUser })
	})
}

const presenceOf = (json: unknown, userId: UserId) =>
	listOf(json, "userPresences", readPresence)?.find((entry) => entry.userId === userId)

/** When they were last online, in About, and a menu entry to watch them. */
export const lastSeenFeature = defineFeature({
	id: "lastSeen",
	settings: ["profile.enabled", "profile.lastSeen"],
	pages: "profile",
	live: false,
	async run(ctx) {
		const userId = toUserId(Number.parseInt(ctx.params[0] ?? "", 10))

		if (!Number.isSafeInteger(userId)) {
			return
		}

		// Its row of stats stays hidden until About has loaded.
		void ctx.waitFor(".btr-profile-about div.btr-stats-lastseen-stat").then((stat) => {
			if (stat) {
				showLastSeen(ctx, userId, stat)
			}
		})

		// After the same wait as the other menu entries, so it keeps its place among them.
		const viewer = await profileViewer(ctx)

		if (viewer && !viewer.own) {
			addWatchMenuItem(userId, ctx.signal)
		}
	},
})
