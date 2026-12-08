import { api, orNull } from "@/api"
import { html } from "@/dom/html"
import { openActivity } from "@/features/activity/dialog"
import { renderFriends } from "@/features/activity/logs"
import { getPresenceHistory } from "@/features/activity/presence"
import { formatDuration, onlineSince, seenNote, startOfDay } from "@/features/activity/shared"
import { fillGameIcons, gameRows, statCard, statsSince } from "@/features/activity/stats"
import { SETTINGS } from "@/platform/settings"
import { on } from "@/dom/events"
import { findAll, req } from "@/dom/query"
import { DAY } from "@/util/time"
import type { UserId } from "@/api/ids"

/** Adds a + when the count is at Roblox's cap. */
const count = (answer: Promise<number>, cap?: number) =>
	orNull(answer).then((value) =>
		value === null ? "?" : `${value.toLocaleString()}${cap !== undefined && value >= cap ? "+" : ""}`,
	)

export const renderYou = async (panel: HTMLElement, ownUserId: UserId | null): Promise<void> => {
	if (!ownUserId) {
		panel.replaceChildren(
			html`<p class="btr-activity-empty">Sign in to Roblox to see your own activity.</p>`,
		)
		return
	}

	const view = html`<div class="btr-panel-you">
		<div class="btr-activity-summary btr-stats-cards"></div>
		<div class="btr-panel-you-actions">
			<button type="button" class="btr-settings-button" data-tab="activity">Timeline</button>
			<button type="button" class="btr-settings-button" data-tab="stats">All stats</button>
		</div>
		<h3 class="btr-stats-heading">Most played this week</h3>
		<div class="btr-stats-games"></div>
		<h3 class="btr-stats-heading">People</h3>
		<div class="btr-panel-you-people"></div>
	</div>`

	for (const button of findAll(view, "button[data-tab]")) {
		on(button, "click", () => {
			void openActivity(ownUserId, "You", () => false, {
				isOwn: true,
				tab: button.dataset["tab"] === "stats" ? "stats" : "activity",
			})
		})
	}

	panel.replaceChildren(view)

	const [friends, followers, following, requests, segments] = await Promise.all([
		count(api.friends.count({ userId: ownUserId, list: "friends" })),
		count(api.friends.count({ userId: ownUserId, list: "followers" })),
		count(api.friends.count({ userId: ownUserId, list: "followings" })),
		// Roblox stops counting requests at 500.
		count(api.friends.requestCount(), 500),
		SETTINGS.get("profile.lastSeen") ? getPresenceHistory(ownUserId) : Promise.resolve([]),
	])

	const now = Date.now()
	const week = statsSince(segments, false, now - 7 * DAY)
	const today = onlineSince(segments, false, startOfDay(now))
	const recorded = segments.length > 0

	req(view, ".btr-stats-cards").append(
		statCard("Friends", friends),
		statCard("Followers", followers),
		statCard("Following", following),
		statCard("Friend requests", requests, "waiting for you"),
		statCard("Online today", recorded ? formatDuration(today) : "-"),
		statCard(
			"Online this week",
			recorded ? formatDuration(week.onlineTime) : "-",
			recorded ? `${formatDuration(week.gameTime)} in experiences` : "Needs Last Seen Online",
		),
	)

	const note = recorded
		? seenNote(
				[
					["today", startOfDay(now)],
					["the past 7 days", now - 7 * DAY],
				],
				segments,
				now,
			)
		: null

	if (note) {
		req(view, ".btr-stats-cards").after(html`<p class="btr-stats-none btr-stats-seen">${note}</p>`)
	}

	const games = req(view, ".btr-stats-games")
	games.append(
		...(week.games.length
			? gameRows(week.games, 3)
			: [html`<p class="btr-stats-none">No time in experiences this week.</p>`]),
	)

	const people = req(view, ".btr-panel-you-people")

	if (SETTINGS.get("profile.friendLog")) {
		await renderFriends(people, ownUserId, true, { group: "all" })
	} else {
		people.append(
			html`<p class="btr-activity-empty">
				Turn on Friend Log under Activity in the settings to record your friends, requests and
				followers.
			</p>`,
		)
	}

	await fillGameIcons(games)
}
