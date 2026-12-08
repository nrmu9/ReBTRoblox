import { html } from "@/dom/html"
import { getActivityEvents, getActivityUsage, trackedUsageText } from "@/features/activity/data"
import { levelOf } from "@/features/activity/budget"
import { LIST_SETTINGS, onList, setOnList } from "@/features/activity/lists"
import { lineChart, type ChartMarker, type ChartPoint } from "@/features/activity/chart"
import { buildLog, icon, swap } from "@/features/activity/logs"
import { onActivityChange } from "@/features/activity/presence"
import { heldAt, SAMPLE_HOLD } from "@/features/activity/samples"
import { checkedAgo, checkNowButton } from "@/features/activity/shared"
import { openShell } from "@/features/activity/shell"
import type { EventOfKind, ProfileChangeEvent, SampleEvent, SampleField } from "@/features/activity/events"
import { assertNever } from "@/util/never"
import { gameSubject, groupSubject } from "@/features/activity/subjects"
import { everyText, TRACKED_INTERVALS } from "@/features/activity/schedule"
import { factorOf } from "@/features/activity/speeds"
import { clockFormat } from "@/util/clock"
import { SETTINGS } from "@/platform/settings"
import { req } from "@/dom/query"
import { dateFormat } from "@/util/date"
import { on } from "@/dom/events"
import { must } from "@/util"
import { DAY } from "@/util/time"

export type TrackedKind = "game" | "group"

export const isTracked = (kind: TrackedKind, id: number): boolean => onList(kind, id)

const PERIODS = [
	["1", "24 hours"],
	["7", "7 days"],
	["30", "30 days"],
	["all", "All time"],
] as const

const savedOf = (samples: SampleEvent[], field: SampleField): ChartPoint[] =>
	samples
		.filter((sample) => sample.field === field)
		.map((sample) => ({ at: sample.at, value: sample.after }))
		.toReversed()

/** A count saved on every check. */
const pointsOf = (samples: SampleEvent[], field: SampleField, since: number): ChartPoint[] =>
	savedOf(samples, field).filter((point) => point.at >= since)

/** A game's count saved only when it changed, filled back in at each check's time. */
const heldOf = (samples: SampleEvent[], field: SampleField, since: number): ChartPoint[] =>
	heldAt(
		savedOf(samples, field),
		pointsOf(samples, "players", since).map((point) => point.at),
	)

/** Likes as a share of all votes. */
const ratingOf = (samples: SampleEvent[], since: number): ChartPoint[] => {
	const dislikes = new Map(heldOf(samples, "dislikes", since).map((point) => [point.at, point.value]))

	return heldOf(samples, "likes", since)
		.filter((point) => dislikes.has(point.at))
		.map((point) => {
			const total = point.value + must(dislikes.get(point.at), "dislikes")
			return { at: point.at, value: total ? (point.value / total) * 100 : 0 }
		})
		.filter((point) => Number.isFinite(point.value))
}

const percent = (value: number, decimals = 1) => `${Number(value.toFixed(decimals))}%`

const card = (label: string, value: string, detail = "") =>
	html`<div class="btr-activity-stat">
		<div class="btr-activity-stat-label">${label}</div>
		<div class="btr-activity-stat-value">${value}</div>
		<div class="btr-activity-stat-detail">${detail}</div>
	</div>`

const signed = (value: number) =>
	value > 0 ? `+${value.toLocaleString("en-US")}` : value.toLocaleString("en-US")

/** From the first point to the last. A dash with fewer than two. */
const gainOf = (points: ChartPoint[]) => {
	const first = points[0]
	const last = points.at(-1)
	return points.length > 1 && first && last ? signed(last.value - first.value) : "–"
}

const lastOf = (points: ChartPoint[], format: (value: number) => string) => {
	const last = points.at(-1)
	return last ? format(last.value) : "–"
}

const renderOverview = async (
	panel: HTMLElement,
	kind: TrackedKind,
	subject: number,
	state: { period: string },
) => {
	const since = state.period === "all" ? undefined : Date.now() - Number(state.period) * DAY
	const from = since ?? -Infinity

	// Refetching keeps what is drawn, faded, rather than blanking it.
	panel.classList.add("btr-track-loading")
	const [usage, samples, happenings] = await Promise.all([
		getActivityUsage(),
		// From further back, for the counts last saved before the period.
		getActivityEvents(subject, ["sample"], since === undefined ? undefined : since - SAMPLE_HOLD).then(
			(events) => events ?? [],
		),
		getActivityEvents(subject, kind === "game" ? ["gameUpdated"] : ["shoutChanged"], since).then(
			(events) => events ?? [],
		),
	])
	panel.classList.remove("btr-track-loading")

	const toolbar = html`<div class="btr-friendlog-filters" role="group" aria-label="Period"></div>`

	for (const [period, label] of PERIODS) {
		const chip = html`<button
			type="button"
			class="btr-friendlog-filter"
			aria-pressed="${period === state.period}"
		>
			${label}
		</button>`

		on(chip, "click", () => {
			state.period = period
			void renderOverview(panel, kind, subject, state)
		})

		toolbar.append(chip)
	}

	// Unfolds the id from the log's subject.
	const id = kind === "game" ? (-subject - 2) / 2 : (-subject - 1) / 2

	const checked = html`<p class="btr-track-checked"></p>`
	const latest = samples[0]?.at
	checked.textContent = latest
		? `Last checked ${checkedAgo(latest)}, ${everyText(TRACKED_INTERVALS[kind] * factorOf(kind, id))}`
		: "Not checked yet"

	if (isTracked(kind, id)) {
		checked.append(checkNowButton({ kind, id }, () => void renderOverview(panel, kind, subject, state)))
	}

	const paused =
		usage && levelOf(usage.sampleBytes, usage.sampleLimitBytes) >= 2
			? html`<p class="btr-track-checked">Recording is paused. ${trackedUsageText(usage)}</p>`
			: ""

	const markers: ChartMarker[] = happenings
		.map((event) => ({ at: event.at, label: kind === "game" ? "Updated" : "Shout" }))
		.toReversed()

	const cards = html`<div class="btr-activity-summary btr-stats-cards"></div>`
	const charts = html`<div class="btr-track-charts"></div>`

	if (kind === "game") {
		const players = pointsOf(samples, "players", from)
		const visits = heldOf(samples, "visits", from)
		const favorites = heldOf(samples, "favorites", from)
		const rating = ratingOf(samples, from)
		const values = players.map((point) => point.value)
		const peak = players.find((point) => point.value === Math.max(...values))
		const likes = samples.find((sample) => sample.field === "likes")?.after
		const dislikes = samples.find((sample) => sample.field === "dislikes")?.after

		cards.append(
			card("Playing", players.at(-1)?.value.toLocaleString("en-US") ?? "–"),
			card(
				"Peak",
				peak ? peak.value.toLocaleString("en-US") : "–",
				peak ? dateFormat(new Date(peak.at), `MMM D, ${clockFormat()}`) : "",
			),
			card(
				"Average",
				values.length
					? Math.round(
							values.reduce((sum, value) => sum + value, 0) / values.length,
						).toLocaleString("en-US")
					: "–",
			),
			card("Visits gained", gainOf(visits)),
			card(
				"Favorites",
				favorites.at(-1)?.value.toLocaleString("en-US") ?? "–",
				favorites.length > 1 ? `${gainOf(favorites)} in this period` : "",
			),
			card(
				"Rating",
				lastOf(rating, percent),
				likes !== undefined && dislikes !== undefined
					? `${likes.toLocaleString("en-US")} likes, ${dislikes.toLocaleString("en-US")} dislikes`
					: "",
			),
		)

		charts.append(
			lineChart("Players", players, { markers, daily: "peak" }),
			lineChart("Visits", visits, { markers, daily: "gain" }),
			lineChart("Favorites", favorites, { markers, daily: "gain" }),
			lineChart("Rating", rating, { markers, format: percent, axis: percent }),
		)
	} else {
		const members = pointsOf(samples, "members", from)

		cards.append(
			card("Members", members.at(-1)?.value.toLocaleString("en-US") ?? "–"),
			card("Change", gainOf(members)),
		)

		charts.append(lineChart("Members", members, { markers, daily: "gain" }))
	}

	panel.replaceChildren(toolbar, checked, paused, cards, charts)
}

const LOG_GROUPS = [
	["all", "All"],
	["updates", "Updates"],
	["shouts", "Shouts"],
	["games", "New games"],
	["changes", "Name and description"],
] as const

/** Games and communities only log changes to their names and descriptions. */
type TrackedChange = Extract<ProfileChangeEvent, { field: "name" | "description" }>

type TrackedLogEvent = EventOfKind<"gameUpdated" | "shoutChanged" | "groupGameAdded"> | TrackedChange

const isTrackedLogEvent = (event: EventOfKind<TrackedLogEvent["kind"]>): event is TrackedLogEvent =>
	event.kind !== "profileChanged" || event.field === "name" || event.field === "description"

const logGroup = (event: TrackedLogEvent) => {
	switch (event.kind) {
		case "gameUpdated":
			return "updates"
		case "shoutChanged":
			return "shouts"
		case "groupGameAdded":
			return "games"
		case "profileChanged":
			return "changes"
		default:
			return assertNever(event, "tracked event")
	}
}

const changeEntry = (event: TrackedChange, item: HTMLElement, title: HTMLElement, body: HTMLElement) => {
	switch (event.field) {
		case "name":
			item.prepend(icon("names"))
			title.textContent = "Renamed"
			body.append(swap(event.before, event.after))
			break
		case "description": {
			item.prepend(icon("bio"))
			title.textContent = "Description changed"

			const details = html`<details class="btr-change-details">
				<summary>Compare</summary>
				<div class="btr-change-before"></div>
				<div class="btr-change-after"></div>
			</details>`

			req(details, ".btr-change-before").textContent = event.before || "(empty)"
			req(details, ".btr-change-after").textContent = event.after || "(empty)"
			body.append(details)
			break
		}
		default:
			assertNever(event, "tracked change")
	}
}

const logEntry = (event: TrackedLogEvent) => {
	const item = html`<div class="btr-change">
		<div class="btr-change-body">
			<div class="btr-change-title"></div>
		</div>
		<span class="btr-change-time">${dateFormat(new Date(event.at), clockFormat())}</span>
	</div>`

	const title = req(item, ".btr-change-title")
	const body = req(item, ".btr-change-body")

	switch (event.kind) {
		case "gameUpdated":
			item.prepend(icon("updates"))
			title.textContent = "Updated"
			break
		case "shoutChanged": {
			const { posterId, posterName, body: shout } = event.after
			item.prepend(icon("shouts"))
			title.append("Shout")

			if (posterId) {
				title.append(
					" by ",
					html`<a href="/users/${posterId}/profile">${posterName ?? "someone"}</a>`,
				)
			}

			const text = html`<div class="btr-change-shout"></div>`
			text.textContent = shout
			body.append(text)
			break
		}
		case "groupGameAdded": {
			const { name, placeId } = event.after
			item.prepend(icon("games"))
			title.append(
				"Published ",
				placeId ? html`<a href="/games/${placeId}">${name}</a>` : (name ?? "a game"),
			)
			break
		}
		case "profileChanged":
			changeEntry(event, item, title, body)
			break
		default:
			assertNever(event, "tracked event")
	}

	// Updates, shouts and new games carry Roblox's own times.
	if (!event.exact) {
		req(item, ".btr-change-time").title = "Noticed at this time"
	}

	return item
}

const renderLog = async (
	panel: HTMLElement,
	kind: TrackedKind,
	subject: number,
	state: { group: string },
) => {
	const events = (
		(await getActivityEvents(subject, [
			"gameUpdated",
			"shoutChanged",
			"groupGameAdded",
			"profileChanged",
		])) ?? []
	).filter(isTrackedLogEvent)

	if (!events.length) {
		panel.replaceChildren(
			html`<p class="btr-activity-empty">
				${kind === "game" ? "No updates seen yet." : "No shouts, new games or changes seen yet."}
			</p>`,
		)
		return
	}

	buildLog({
		panel,
		events,
		groups: LOG_GROUPS,
		groupOf: logGroup,
		entry: logEntry,
		state,
		hideEmpty: true,
	})
}

/** A game page needs its place, which only some openers know. */
const trackedHref = (kind: TrackedKind, id: number, href: string | undefined) => {
	const path = location.pathname.toLowerCase()
	if (kind === "group" && /^\/(communities|groups)\/(\d+)(\/|$)/.exec(path)?.[2] === String(id)) {
		return undefined
	}
	return href ?? (kind === "group" ? `/communities/${id}` : undefined)
}

/** By universe or community id. */
export const openTracked = (kind: TrackedKind, id: number, name: string, href?: string): void => {
	const subject = kind === "game" ? gameSubject(id) : groupSubject(id)
	const overviewState = { period: "7" }
	const logState = { group: "all" }

	const shell = openShell({
		title: kind === "game" ? "Game activity" : "Community activity",
		subtitle: name,
		subtitleHref: trackedHref(kind, id, href),
		tabs: [
			["overview", "Overview"],
			["log", "Log"],
		],
		onTab: (tab, panel) => {
			if (panel.childElementCount) {
				return
			}

			if (tab === "overview") {
				void renderOverview(panel, kind, subject, overviewState)
			} else {
				void renderLog(panel, kind, subject, logState)
			}
		},
	})

	const { action, panels } = shell

	const updateAction = () => {
		const tracked = isTracked(kind, id)
		action.setAttribute("aria-pressed", String(tracked))
		action.textContent = tracked ? "Tracking" : "Track"
		action.title = tracked ? "Stop checking on it" : "Keeps checking it in the background"
	}

	action.hidden = false
	on(action, "click", () => setOnList(kind, id, !isTracked(kind, id)))
	shell.onClose(SETTINGS.onChange(LIST_SETTINGS[kind], updateAction))
	updateAction()

	shell.selectTab("overview")

	shell.onClose(
		onActivityChange([subject], () => {
			if (panels.overview.childElementCount) {
				void renderOverview(panels.overview, kind, subject, overviewState)
			}

			if (panels.log.childElementCount) {
				void renderLog(panels.log, kind, subject, logState)
			}
		}),
	)
}
