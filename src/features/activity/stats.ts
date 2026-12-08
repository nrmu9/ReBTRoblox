import { html } from "@/dom/html"
import { clockFormat } from "@/util/clock"
import type { PresenceSegment } from "@/features/activity/presence"
import {
	segmentEnd,
	formatDuration,
	startOfDay,
	nextDay,
	nextHour,
	seenNote,
	seenSince,
} from "@/features/activity/shared"
import { thumbnails } from "@/features/activity/logs"
import { barChart, weekHeatmap, type ChartBar } from "@/features/activity/chart"
import { on } from "@/dom/events"
import { dateFormat } from "@/util/date"
import { req, findAll } from "@/dom/query"
import { must } from "@/util"
import { DAY, HOUR } from "@/util/time"
import { Presence } from "@/api/enums"

interface GameTime {
	name: string
	placeId?: number
	time: number
	sessions: number
}

interface Session {
	from: number
	to: number
	games: Map<string, number>
}

// Switching games shows as a moment offline, so only a longer break ends a session.
const SESSION_BREAK = 10 * 60e3

export const statsSince = (segments: PresenceSegment[], online: boolean, since: number) => {
	let onlineTime = 0
	let gameTime = 0
	const days = new Set<number>()
	const games = new Map<string, GameTime>()
	const sessions: Session[] = []
	let session: Session | null = null

	segments.forEach((segment, index) => {
		if (segment.type === Presence.Offline) {
			return
		}

		const start = Math.max(segment.from, since)
		const end = segmentEnd(segments, index, online)

		if (end <= start) {
			return
		}

		const time = end - start
		onlineTime += time

		for (let day = startOfDay(start); day < end; day = nextDay(day)) {
			days.add(day)
		}

		const gameName = segment.type === Presence.InGame ? (segment.location ?? "Hidden experience") : null

		if (gameName) {
			gameTime += time
			const key = segment.placeId ? String(segment.placeId) : gameName
			const game = games.get(key) ?? {
				name: gameName,
				...(segment.placeId ? { placeId: segment.placeId } : {}),
				time: 0,
				sessions: 0,
			}
			game.time += time
			game.sessions++
			games.set(key, game)
		}

		if (!session || start - session.to >= SESSION_BREAK) {
			session = { from: start, to: end, games: new Map() }
			sessions.push(session)
		} else {
			session.to = Math.max(session.to, end)
		}

		if (gameName) {
			session.games.set(gameName, (session.games.get(gameName) ?? 0) + time)
		}
	})

	return {
		onlineTime,
		gameTime,
		days: days.size,
		games: [...games.values()].toSorted((a, b) => b.time - a.time),
		sessions: sessions.toSorted((a, b) => b.to - b.from - (a.to - a.from)),
	}
}

const eachOnlineHour = (
	segments: PresenceSegment[],
	online: boolean,
	since: number,
	fn: (from: number, to: number) => void,
) => {
	segments.forEach((segment, index) => {
		if (segment.type === Presence.Offline) {
			return
		}

		const end = segmentEnd(segments, index, online)

		for (let from = Math.max(segment.from, since); from < end;) {
			const to = Math.min(end, nextHour(from))
			fn(from, to)
			from = to
		}
	})
}

const hoursPerDay = (segments: PresenceSegment[], online: boolean, since: number): ChartBar[] => {
	const totals = new Map<number, number>()

	eachOnlineHour(segments, online, since, (from, to) => {
		const day = startOfDay(from)
		totals.set(day, (totals.get(day) ?? 0) + to - from)
	})

	if (!totals.size) {
		return []
	}

	const bars: ChartBar[] = []
	const today = startOfDay(Date.now())

	for (let day = Math.min(...totals.keys()); day <= today; day = nextDay(day)) {
		bars.push({ at: day, value: (totals.get(day) ?? 0) / HOUR })
	}

	return bars
}

/** Minutes online in each hour of the week, Monday first. */
const minutesByHour = (segments: PresenceSegment[], online: boolean, since: number) => {
	const cells = [...Array(7)].map(() => Array<number>(24).fill(0))

	eachOnlineHour(segments, online, since, (from, to) => {
		const date = new Date(from)
		const row = must(cells[(date.getDay() + 6) % 7], "weekday")
		row[date.getHours()] = (row[date.getHours()] ?? 0) + (to - from) / 60e3
	})

	return cells
}

const hoursLabel = (hours: number, decimals = 1) => `${Number(hours.toFixed(decimals))}h`

const STAT_PERIODS = [
	["7", "7 days"],
	["30", "30 days"],
	["all", "All time"],
] as const

export const statCard = (label: string, value: string, detail = "") =>
	html`<div class="btr-activity-stat">
		<div class="btr-activity-stat-label">${label}</div>
		<div class="btr-activity-stat-value">${value}</div>
		<div class="btr-activity-stat-detail">${detail}</div>
	</div>`

const statsSection = (segments: PresenceSegment[], online: boolean, since: number) => {
	const stats = statsSince(segments, online, since)
	const section = html`<div class="btr-stats"></div>`
	// All time has no length to compare against.
	const note =
		since > 0
			? seenNote([[`these ${Math.round((Date.now() - since) / DAY)} days`, since]], segments)
			: null

	if (note) {
		section.append(html`<p class="btr-stats-none btr-stats-seen">${note}</p>`)
	}

	if (!stats.onlineTime) {
		const watched = since === 0 ? segments.length > 0 : seenSince(segments, since) > 0
		section.append(
			html`<p class="btr-activity-empty">
				${watched ? "Not seen online in this period." : "Nothing was recorded in this period."}
			</p>`,
		)
		return section
	}

	const longest = must(stats.sessions[0], "session")

	section.append(
		html`<div class="btr-activity-summary btr-stats-cards"></div>`,
		html`<div class="btr-track-charts"></div>`,
		html`<h3 class="btr-stats-heading">Most played</h3>`,
		html`<div class="btr-stats-games"></div>`,
		html`<h3 class="btr-stats-heading">Longest sessions</h3>`,
		html`<div class="btr-stats-sessions"></div>`,
	)

	req(section, ".btr-stats-cards").append(
		statCard("Online", formatDuration(stats.onlineTime)),
		statCard("In experiences", formatDuration(stats.gameTime)),
		statCard("Days active", String(stats.days)),
		statCard(
			"Longest session",
			formatDuration(longest.to - longest.from),
			dateFormat(new Date(longest.from), "MMM D"),
		),
	)

	req(section, ".btr-track-charts").append(
		barChart("Time online per day", hoursPerDay(segments, online, since), {
			format: (hours) => formatDuration(hours * HOUR),
			axis: hoursLabel,
		}),
		weekHeatmap("When online", minutesByHour(segments, online, since), {
			cell: (minutes) => formatDuration(minutes * 60e3),
			format: (minutes) =>
				minutes ? `${formatDuration(minutes * 60e3)} online in all` : "Not seen online",
		}),
	)

	const gameList = req(section, ".btr-stats-games")
	gameList.append(...gameRows(stats.games, 10))

	if (!stats.games.length) {
		gameList.append(html`<p class="btr-stats-none">No time in experiences.</p>`)
	}

	const sessionList = req(section, ".btr-stats-sessions")

	for (const session of stats.sessions.slice(0, 5)) {
		const main = [...session.games].toSorted((a, b) => b[1] - a[1])[0]?.[0]

		sessionList.append(
			html`<div class="btr-stats-session">
				<span class="btr-stats-session-length">${formatDuration(session.to - session.from)}</span>
				<span class="btr-stats-session-what">${main ? `Mostly ${main}` : "On the website"}</span>
				<span class="btr-stats-session-when"
					>${dateFormat(new Date(session.from), `MMM D, ${clockFormat()}`)}</span
				>
			</div>`,
		)
	}

	return section
}

export const gameRows = (games: ReturnType<typeof statsSince>["games"], limit: number): HTMLElement[] => {
	const top = games[0]?.time ?? 1

	return games.slice(0, limit).map((game) => {
		const row = html`<div class="btr-stats-game">
			<span class="btr-stats-game-icon" data-place="${game.placeId ?? ""}"></span>
			<div class="btr-stats-game-text">
				<div class="btr-stats-game-line">
					<span class="btr-stats-game-name"></span>
					<span class="btr-stats-game-time">${formatDuration(game.time)}</span>
				</div>
				<div class="btr-stats-bar"><span></span></div>
				<div class="btr-stats-game-sessions">
					${game.sessions === 1 ? "1 session" : `${game.sessions} sessions`}
				</div>
			</div>
		</div>`

		req(row, ".btr-stats-game-name").append(
			game.placeId ? html`<a href="/games/${game.placeId}">${game.name}</a>` : game.name,
		)
		req(row, ".btr-stats-bar > span").style.width = `${(game.time / top) * 100}%`
		return row
	})
}

export const fillGameIcons = async (root: HTMLElement): Promise<void> => {
	const icons = [...findAll(root, ".btr-stats-game-icon")]
	const urlOf = await thumbnails(
		"place",
		icons.map((icon) => Number(icon.dataset["place"])).filter(Boolean),
	)

	for (const icon of icons) {
		const url = urlOf(Number(icon.dataset["place"]))

		if (url) {
			icon.append(html`<img alt="" src="${url}" />`)
		}
	}
}

/** Each period is built the first time it is shown, as a long history takes a while. */
export const renderStats = (
	panel: HTMLElement,
	segments: PresenceSegment[],
	online: boolean,
	state: { period: string },
) => {
	const toolbar = html`<div class="btr-friendlog-filters" role="group" aria-label="Period"></div>`
	const sections = new Map<string, HTMLElement>()

	const show = () => {
		if (!sections.has(state.period)) {
			const since = state.period === "all" ? 0 : Date.now() - Number(state.period) * DAY
			const section = statsSection(segments, online, since)

			section.dataset["period"] = state.period
			sections.set(state.period, section)
			panel.append(section)
			void fillGameIcons(section)
		}

		for (const [period, section] of sections) {
			section.hidden = period !== state.period
		}

		for (const chip of findAll(toolbar, "[data-period]")) {
			chip.setAttribute("aria-pressed", String(chip.dataset["period"] === state.period))
		}
	}

	for (const [period, label] of STAT_PERIODS) {
		const chip = html`<button type="button" class="btr-friendlog-filter" data-period="${period}">
			${label}
		</button>`

		on(chip, "click", () => {
			state.period = period
			show()
		})

		toolbar.append(chip)
	}

	panel.replaceChildren(toolbar)
	show()
}
