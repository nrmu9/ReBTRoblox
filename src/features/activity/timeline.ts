import { displayNameOf, isGone, userNames } from "@/features/activity/users"
import { html } from "@/dom/html"
import { clockFormat } from "@/util/clock"
import { SETTINGS } from "@/platform/settings"
import { appendSubplace } from "@/features/social/subplaceName"
import { getPlayedTogether, type PresenceSegment } from "@/features/activity/presence"
import {
	JOIN_GAP,
	segmentEnd,
	lastSeenAt,
	formatDuration,
	onlineSince,
	startOfDay,
	nextDay,
	dayLabel,
	PAGE_DAYS,
	shownDays,
	showMore,
} from "@/features/activity/shared"
import { on } from "@/dom/events"
import { dateFormat, dateSince } from "@/util/date"
import { req } from "@/dom/query"
import { must } from "@/util"
import { quietStretches, type QuietStretch } from "@/features/activity/quiet"
import { DAY } from "@/util/time"
import { Presence } from "@/api/enums"
import type { UserId } from "@/api/ids"

/** Joins back to back sightings of a state into one. Who played along moves to its start. */
export const joinSightings = (segments: PresenceSegment[], together: Together) => {
	const joined: PresenceSegment[] = []
	const startOf = new Map<number, number>()

	for (const segment of segments) {
		const last = joined.at(-1)

		if (
			last &&
			last.type === segment.type &&
			last.location === segment.location &&
			last.placeId === segment.placeId &&
			segment.type !== Presence.Offline &&
			segment.from - last.to < JOIN_GAP
		) {
			last.to = Math.max(last.to, segment.to)
			startOf.set(segment.from, last.from)
		} else {
			joined.push({ ...segment })
			startOf.set(segment.from, segment.from)
		}
	}

	const joinedTogether: Together = new Map()

	for (const [from, people] of together) {
		const start = startOf.get(from) ?? from
		const all = [...(joinedTogether.get(start) ?? []), ...people]
		joinedTogether.set(start, [...new Map(all.map((person) => [person.userId, person])).values()])
	}

	return { segments: joined, together: joinedTogether }
}

/** The people a session was shared with, by the session's start. */
type Together = Map<number, Array<{ userId: UserId; name: string; gone?: boolean }>>

export const loadTogether = async (userId: UserId): Promise<Together> => {
	const together = await getPlayedTogether(userId)
	const ids = [...new Set(Object.values(together).flatMap((others) => others.map((other) => other.userId)))]
	const names = await userNames(ids)
	const result: Together = new Map()

	for (const [from, others] of Object.entries(together)) {
		const people = new Map(
			others.map((other) => [
				other.userId,
				{
					userId: other.userId,
					name: displayNameOf(names, other.userId),
					...(isGone(names, other.userId) ? { gone: true } : {}),
				},
			]),
		)

		result.set(Number(from), [...people.values()])
	}

	return result
}

const STATE_LABELS = ["Offline", "Online on the website", "In an experience", "In Studio"]

const stateText = (segment: PresenceSegment) =>
	segment.type === Presence.InGame && segment.location
		? `Playing ${segment.location}`
		: segment.type === Presence.InStudio && segment.location
			? `In Studio, ${segment.location}`
			: (STATE_LABELS[segment.type] ?? "")

interface Block {
	index: number
	start: number
	end: number
}

/** Online time cut at midnight, by the start of each day. */
export const blocksByDay = (segments: PresenceSegment[], online: boolean) => {
	const days = new Map<number, Block[]>()

	segments.forEach((segment, index) => {
		if (segment.type === Presence.Offline) {
			return
		}

		const end = Math.max(segmentEnd(segments, index, online), segment.from)
		let day = startOfDay(segment.from)

		do {
			const next = nextDay(day)
			const blocks = days.get(day) ?? []

			blocks.push({ index, start: Math.max(segment.from, day), end: Math.min(end, next) })
			days.set(day, blocks)
			day = next
		} while (day < end)
	})

	return days
}

/** Offline time the watcher checked, cut at midnight. Spells long enough for their own row are left to it. */
export const checkedOfflineByDay = (segments: PresenceSegment[], quiet: readonly QuietStretch[]) => {
	const days = new Map<number, Block[]>()

	segments.forEach((segment, index) => {
		if (
			segment.type !== Presence.Offline ||
			!segment.checks ||
			quiet.some((stretch) => segment.from >= stretch.from && segment.to <= stretch.to)
		) {
			return
		}

		let day = startOfDay(segment.from)

		do {
			const next = nextDay(day)
			const blocks = days.get(day) ?? []

			blocks.push({ index, start: Math.max(segment.from, day), end: Math.min(segment.to, next) })
			days.set(day, blocks)
			day = next
		} while (day < segment.to)
	})

	return days
}

const checkedText = (segment: PresenceSegment) => {
	const from = dateFormat(new Date(segment.from), clockFormat())
	const checks = segment.checks ?? 0

	return segment.to - segment.from < 60e3
		? `Checked at ${from}`
		: `${from} – ${dateFormat(new Date(segment.to), clockFormat())} · ${checks.toLocaleString()} check${checks === 1 ? "" : "s"}`
}

const entry = (segments: PresenceSegment[], index: number, online: boolean, together: Together) => {
	const segment = must(segments[index], "segment")
	const from = new Date(segment.from)
	const end = segmentEnd(segments, index, online)
	const current = online && index === segments.length - 1 && segment.type > 0

	const item = html`<li class="btr-activity-entry" data-type="${segment.type}">
		<span class="btr-activity-node" aria-hidden="true"></span>
		<div class="btr-activity-text">
			<div class="btr-activity-state"></div>
			<div class="btr-activity-when"></div>
		</div>
	</li>`

	const state = req(item, ".btr-activity-state")

	if (segment.type === Presence.Offline) {
		state.textContent = segment.checks ? "Offline when checked" : "Went offline"
	} else if (segment.type === Presence.InGame && segment.location && segment.placeId) {
		state.append("Playing ", html`<a href="/games/${segment.placeId}">${segment.location}</a>`)

		if (segment.subplaceId && SETTINGS.get("profile.currentSubplace")) {
			void appendSubplace(state, segment.subplaceId, segment.placeId)
		}
	} else {
		state.textContent = stateText(segment)
	}

	// Offline only matters for when it began, and a state seen once has no span.
	const when = req(item, ".btr-activity-when")

	if (segment.type === Presence.Offline) {
		when.textContent = segment.checks ? checkedText(segment) : dateFormat(from, clockFormat())
	} else if (!current && end - segment.from < 60e3) {
		when.textContent = `Seen at ${dateFormat(from, clockFormat())}`
	} else {
		const until = current ? "now" : dateFormat(new Date(end), clockFormat())
		when.textContent = `${dateFormat(from, clockFormat())} – ${until} · ${formatDuration(end - segment.from)}`
	}

	// Started before it was noticed, so the real start may be earlier.
	if (segment.type > 0 && !segment.exact) {
		when.title = "First seen at this time"
	}

	const people = segment.type === Presence.InGame ? together.get(segment.from) : undefined

	if (people?.length) {
		const line = html`<div class="btr-activity-with"></div>`
		line.append("With ")

		people.forEach((person, i) => {
			if (i > 0) {
				line.append(i === people.length - 1 ? " and " : ", ")
			}

			line.append(
				person.gone
					? person.name
					: html`<a href="/users/${person.userId}/profile">${person.name}</a>`,
			)
		})

		req(item, ".btr-activity-text").append(line)
	}

	return item
}

const dayRow = (
	segments: PresenceSegment[],
	online: boolean,
	together: Together,
	day: number,
	blocks: Block[],
	checked: Block[],
	expanded: Set<number>,
) => {
	const length = nextDay(day) - day
	const total = blocks.reduce((sum, block) => sum + block.end - block.start, 0)
	const label = dayLabel(day)

	const row = html`<div class="btr-activity-day">
		<button type="button" class="btr-activity-day-row">
			<span class="btr-activity-day-label">${label}</span>
			<span class="btr-activity-bar"></span>
			<span class="btr-activity-day-total">${formatDuration(total)}</span>
			<svg class="btr-activity-chevron" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
				<path
					d="M6 9l6 6 6-6"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					stroke-linejoin="round"
				/>
			</svg>
		</button>
		<div class="btr-activity-details">
			<div class="btr-activity-details-inner">
				<ol class="btr-activity-day-list"></ol>
			</div>
		</div>
	</div>`

	const toggle = req(row, ".btr-activity-day-row")
	const details = req(row, ".btr-activity-details")
	const list = req(row, ".btr-activity-day-list")

	// Filled on first open, as a long history has thousands of entries nobody unfolds.
	const fillList = () => {
		if (list.childElementCount) {
			return
		}

		const inBlocks = new Set(blocks.map((block) => block.index))

		for (let i = segments.length; i--;) {
			const segment = must(segments[i], "segment")
			const inDay =
				segment.type === Presence.Offline
					? segment.from >= day && segment.from < day + length
					: inBlocks.has(i)

			if (inDay) {
				list.append(entry(segments, i, online, together))
			}
		}
	}

	// Folded details stay in the page so opening can animate, but must not be reachable.
	const setOpen = (open: boolean) => {
		if (open) {
			fillList()
		}

		row.classList.toggle("btr-activity-day-open", open)
		toggle.setAttribute("aria-expanded", String(open))
		details.inert = !open
	}

	toggle.setAttribute(
		"aria-label",
		blocks.length ? `${label}, online ${formatDuration(total)}` : `${label}, offline when checked`,
	)
	on(toggle, "click", () => {
		const open = !expanded.has(day)

		if (open) {
			expanded.add(day)
		} else {
			expanded.delete(day)
		}

		setOpen(open)
	})

	setOpen(expanded.has(day))

	const bar = req(row, ".btr-activity-bar")

	// Under the online time, which a check can fall inside of.
	for (const block of checked) {
		const segment = must(segments[block.index], "segment")
		const piece = document.createElement("span")
		piece.className = "btr-activity-block"
		piece.dataset["type"] = String(Presence.Offline)
		piece.style.left = `${((block.start - day) / length) * 100}%`
		piece.style.width = `${((block.end - block.start) / length) * 100}%`
		piece.title = `Offline when checked
${checkedText(segment)}`
		bar.append(piece)
	}

	for (const block of blocks) {
		const segment = must(segments[block.index], "segment")
		const piece = document.createElement("span")
		piece.className = "btr-activity-block"
		piece.dataset["type"] = String(segment.type)
		const range = `${dateFormat(new Date(block.start), clockFormat())} – ${dateFormat(new Date(block.end), clockFormat())}`

		piece.style.left = `${((block.start - day) / length) * 100}%`
		piece.style.width = `${((block.end - block.start) / length) * 100}%`
		piece.title = `${stateText(segment)}
${range} · ${formatDuration(block.end - block.start)}`
		bar.append(piece)
	}

	if (day === startOfDay(Date.now())) {
		const now = html`<span class="btr-activity-now"></span>`
		now.style.left = `${((Date.now() - day) / length) * 100}%`
		bar.append(now)
	}

	return row
}

const spanLabel = (from: number, to: number) => {
	const sameYear = new Date(from).getFullYear() === new Date(to).getFullYear()
	const start = dateFormat(new Date(from), sameYear ? "MMM D" : "MMM D, YYYY")
	const end = dateFormat(new Date(to), "MMM D, YYYY")
	return startOfDay(from) === startOfDay(to) ? end : `${start} – ${end}`
}

const spellLength = (ms: number) =>
	ms >= 2 * DAY ? `${Math.floor(ms / DAY)}d` : `${Math.round(ms / 3600e3)}h`

const quietRow = ({ from, to, checks }: QuietStretch) => {
	const span = spanLabel(from, to)
	const seen = checks
		? `${span} · offline at all ${checks.toLocaleString()} check${checks === 1 ? "" : "s"}`
		: `${span} · offline whenever seen`

	return html`<div class="btr-activity-day btr-activity-quiet">
		<div
			class="btr-activity-day-row"
			title="${`${dateFormat(new Date(from), clockFormat())} – ${dateFormat(new Date(to), clockFormat())}. Roblox shows people who hide their status as offline too.`}"
		>
			<span class="btr-activity-day-label">Offline</span>
			<span class="btr-activity-quiet-span">${seen}</span>
			<span class="btr-activity-day-total">${spellLength(to - from)}</span>
		</div>
	</div>`
}

/** `intro` plays the opening animation, which live updates skip. */
export const render = (
	body: HTMLElement,
	segments: PresenceSegment[],
	online: boolean,
	together: Together,
	expanded: Set<number>,
	intro = false,
) => {
	const seen = lastSeenAt(segments)

	const summary = html`<div class="btr-activity-summary">
		<div class="btr-activity-stat">
			<div class="btr-activity-stat-label">${online ? "Status" : "Last seen"}</div>
			<div class="btr-activity-stat-value"></div>
		</div>
		<div class="btr-activity-stat">
			<div class="btr-activity-stat-label">Today</div>
			<div class="btr-activity-stat-value">
				${formatDuration(onlineSince(segments, online, startOfDay(Date.now())))}
			</div>
		</div>
		<div class="btr-activity-stat">
			<div class="btr-activity-stat-label">Last 7 days</div>
			<div class="btr-activity-stat-value">
				${formatDuration(onlineSince(segments, online, Date.now() - 7 * DAY))}
			</div>
		</div>
	</div>`

	const status = req(summary, ".btr-activity-stat-value")

	if (online) {
		status.textContent = "Online now"
	} else if (seen) {
		status.textContent = dateSince(new Date(seen))
		status.title = dateFormat(new Date(seen), `MMM D, YYYY, ${clockFormat()}`)
	} else {
		status.textContent = "Not yet"
	}

	const timeline = html`<div class="btr-activity-timeline">
		<div class="btr-activity-scale" aria-hidden="true"></div>
	</div>`

	const twelveHour = clockFormat().endsWith("A")
	req(timeline, ".btr-activity-scale").append(
		...[0, 6, 12, 18].map(
			(hour) =>
				html`<span
					>${twelveHour ? `${hour % 12 || 12} ${hour < 12 ? "AM" : "PM"}` : `${String(hour).padStart(2, "0")}:00`}</span
				>`,
		),
	)

	// Newest first, with a long offline spell placed between the days around it.
	const quiet = quietStretches(segments)
	const onlineDays = blocksByDay(segments, online)
	const checkedDays = checkedOfflineByDay(segments, quiet)
	const days = [...new Set([...onlineDays.keys(), ...checkedDays.keys()])]

	const rows: Array<{ at: number; make: () => HTMLElement }> = [
		...days.map((day) => ({
			at: day,
			make: () =>
				dayRow(
					segments,
					online,
					together,
					day,
					onlineDays.get(day) ?? [],
					checkedDays.get(day) ?? [],
					expanded,
				),
		})),
		...quiet.map((stretch) => ({ at: stretch.from, make: () => quietRow(stretch) })),
	].toSorted((a, b) => b.at - a.at)
	const limit = shownDays.get(body) ?? PAGE_DAYS

	rows.slice(0, limit).forEach(({ make }, index) => {
		const row = make()
		row.style.setProperty("--btr-index", String(index))
		timeline.append(row)
	})

	if (rows.length > limit) {
		timeline.append(
			showMore(`Show earlier days (${rows.length - limit} more)`, () => {
				shownDays.set(body, limit + PAGE_DAYS)
				render(body, segments, online, together, expanded)
			}),
		)
	}

	if (!rows.length) {
		timeline.replaceChildren(html`<p class="btr-activity-empty">Not seen online yet.</p>`)
	}

	body.classList.toggle("btr-activity-intro", intro)
	body.replaceChildren(summary, timeline)
}
