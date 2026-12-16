import { onList, setOnList } from "@/features/activity/lists"
import { SETTINGS } from "@/platform/settings"
import { getActivityEvents, refreshWatched } from "@/features/activity/data"
import { getPresenceHistory, onActivityChange, type PresenceSegment } from "@/features/activity/presence"
import { openShell } from "@/features/activity/shell"
import {
	blocksByDay,
	checkedOfflineByDay,
	joinSightings,
	loadTogether,
	render,
	type Together,
} from "@/features/activity/timeline"
import { quietStretches } from "@/features/activity/quiet"
import { renderChanges, renderFriends } from "@/features/activity/logs"
import { renderStats } from "@/features/activity/stats"
import { on } from "@/dom/events"
import { req } from "@/dom/query"
import { delay } from "@/util/delay"
import type { UserId } from "@/api/ids"

const isWatched = (userId: UserId): boolean => onList("watched", userId)

/** Ms the timeline waits for who played along before it shows without them. */
const TOGETHER_PATIENCE = 400

type Tab = "activity" | "stats" | "friends" | "changes"

/** `isOnline` is asked again on every change, as the profile keeps it current. */
export const openActivity = async (
	userId: UserId,
	name: string,
	isOnline: () => boolean,
	options: { tab?: Tab; isOwn?: boolean; savedFriends?: boolean } = {},
): Promise<void> => {
	refreshWatched(userId)

	const statsState = { period: "30" }
	const friendFilter = { group: "all" }
	const changeFilter = { group: "all" }
	let shown: PresenceSegment[] | null = null

	const profilePath = `/users/${userId}/profile`

	const shell = openShell({
		title: "Activity",
		subtitle: name,
		// Not on their profile itself, where the link would only reload it.
		subtitleHref:
			/^\/users\/(\d+)(\/|$)/.exec(location.pathname)?.[1] === String(userId) ? undefined : profilePath,
		tabs: [
			["activity", "Activity"],
			["stats", "Stats"],
			["friends", "People"],
			["changes", "Changes"],
		],
		onTab: (tab, panel) => {
			if (panel.childElementCount || !shown) {
				return
			}

			if (tab === "stats") {
				renderStats(panel, shown, isOnline(), statsState)
			} else if (tab === "friends") {
				void renderFriends(panel, userId, !!options.isOwn, friendFilter, options.savedFriends)
			} else if (tab === "changes") {
				void renderChanges(panel, userId, changeFilter)
			}
		},
	})

	const { panels, tabs, action } = shell

	// Until the history is in, only Activity shows.
	const friendsTab = req(tabs, '[data-tab="friends"]')
	const changesTab = req(tabs, '[data-tab="changes"]')
	friendsTab.hidden = changesTab.hidden = true
	shell.selectTab("activity")

	const loadEvents = () => (options.isOwn ? Promise.resolve(null) : getActivityEvents(userId))

	let playedTogether: Together = new Map()
	let drawn = false

	const togetherLoaded = loadTogether(userId).then(
		(found) => {
			playedTogether = found

			if (drawn) {
				redraw()
			}
		},
		(err: unknown) => console.error(err),
	)

	let [history, events] = await Promise.all([getPresenceHistory(userId), loadEvents()])
	// Names can take Roblox a while, so the rest shows without them.
	await Promise.race([togetherLoaded, delay(TOGETHER_PATIENCE)])

	const { segments, together } = joinSightings(history, playedTogether)
	shown = segments

	const latest = Math.max(
		...blocksByDay(segments, isOnline()).keys(),
		...checkedOfflineByDay(segments, quietStretches(segments)).keys(),
	)
	const expanded = new Set(Number.isFinite(latest) ? [latest] : [])

	render(panels.activity, segments, isOnline(), together, expanded, true)
	drawn = true

	const updateTabs = () => {
		const watched = !options.isOwn && isWatched(userId)
		friendsTab.hidden =
			!options.isOwn &&
			!watched &&
			!options.savedFriends &&
			!events?.some((event) => event.kind !== "profileChanged")
		changesTab.hidden = !watched && !events?.some((event) => event.kind === "profileChanged")
	}

	updateTabs()

	if (!options.isOwn) {
		const updateWatch = () => {
			const watched = isWatched(userId)
			action.setAttribute("aria-pressed", String(watched))
			action.textContent = watched ? "Watching" : "Watch"
			action.title = watched
				? "Stop checking on them"
				: "Keeps checking their status, friends and profile in the background"
		}

		action.hidden = false
		on(action, "click", () => setOnList("watched", userId, !isWatched(userId)))
		shell.onClose(
			SETTINGS.onChange("profile.watchedUsers", () => {
				updateWatch()
				updateTabs()
			}),
		)
		updateWatch()
	}

	shell.selectTab(options.tab ?? "activity")

	function redraw() {
		const joined = joinSightings(history, playedTogether)
		render(panels.activity, joined.segments, isOnline(), joined.together, expanded)
		shown = joined.segments

		if (panels.stats.childElementCount) {
			renderStats(panels.stats, shown, isOnline(), statsState)
		}
	}

	shell.onClose(
		onActivityChange([userId], async (change, at) => {
			if (change.presence === "full") {
				;[history, playedTogether] = await Promise.all([
					getPresenceHistory(userId),
					loadTogether(userId),
				])
				redraw()
			} else if (change.presence === "extend") {
				// Only seen in the same state for longer, so nothing needs reading again.
				const last = history.at(-1)

				if (last) {
					history = [...history.slice(0, -1), { ...last, to: Math.max(last.to, at) }]
				}

				redraw()
			}

			if (!change.events) {
				return
			}

			events = await loadEvents()
			updateTabs()

			if (panels.friends.childElementCount) {
				void renderFriends(
					panels.friends,
					userId,
					!!options.isOwn,
					friendFilter,
					options.savedFriends,
				)
			}

			if (panels.changes.childElementCount) {
				void renderChanges(panels.changes, userId, changeFilter)
			}
		}),
	)
}
