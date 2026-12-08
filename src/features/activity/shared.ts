import { html } from "@/dom/html"
import type { PresenceSegment } from "@/features/activity/presence"
import { forceCheck, type ForceTarget } from "@/features/activity/data"
import { on } from "@/dom/events"
import { dateFormat } from "@/util/date"
import { must } from "@/util"
import { lastAnswer, type CheckTimes } from "@/features/activity/schedule"

// Pages check only every quarter hour or so, so sightings this close are one stretch.
export const JOIN_GAP = 30 * 60e3

export const DAY = 24 * 60 * 60e3

// Ends when the next one began if that was seen live, otherwise when last seen.
export const segmentEnd = (segments: PresenceSegment[], index: number, online: boolean) => {
	const segment = must(segments[index], "segment")
	const next = segments[index + 1]

	if (!next && online && segment.type > 0) {
		return Date.now()
	}

	return next?.exact ? next.from : segment.to
}

/** How much of since..now was watched. Gaps up to JOIN_GAP are only the time between checks. */
export const seenSince = (segments: PresenceSegment[], since: number, now = Date.now()): number => {
	let total = 0
	let counted = since

	segments.forEach((segment, index) => {
		const next = segments[index + 1]
		const end = Math.min(now, next && next.from - segment.to <= JOIN_GAP ? next.from : segment.to)
		const start = Math.max(segment.from, counted)

		if (end > start) {
			total += end - start
			counted = end
		}
	})

	return total
}

/** A line saying how little was watched, or null when nearly all of it was. */
export const seenNote = (
	parts: Array<[label: string, since: number]>,
	segments: PresenceSegment[],
	now = Date.now(),
) => {
	const seen = parts.map(([label, since]) => [label, seenSince(segments, since, now), now - since] as const)

	// Nothing watched at all is for the caller to say.
	if (seen.every(([, watched, length]) => watched >= length * 0.9 || watched === 0)) {
		return null
	}

	const amounts = seen.map(([label, watched]) => `${formatDuration(watched)} of ${label}`)
	return `Seen for ${amounts.join(" and ")}. Activity is only seen while a browser with ReBTRoblox is open.`
}

export const lastSeenAt = (segments: PresenceSegment[]): number | null => {
	for (let i = segments.length; i--;) {
		if ((segments[i]?.type ?? 0) > 0) {
			return segmentEnd(segments, i, false)
		}
	}

	return null
}

export const formatDuration = (ms: number) => {
	if (ms <= 0) {
		return "0m"
	}

	const minutes = Math.round(ms / 60e3)

	if (minutes < 1) {
		return "<1m"
	}

	const hours = Math.floor(minutes / 60)
	return hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`
}

export const onlineSince = (segments: PresenceSegment[], online: boolean, since: number) => {
	let total = 0

	segments.forEach((segment, index) => {
		if (segment.type > 0) {
			total += Math.max(0, segmentEnd(segments, index, online) - Math.max(segment.from, since))
		}
	})

	return total
}

export const checkedAgo = (at: number) => {
	const minutes = Math.round((Date.now() - at) / 60e3)

	if (minutes < 1) {
		return "just now"
	}

	if (minutes < 60) {
		return minutes === 1 ? "a minute ago" : `${minutes} minutes ago`
	}

	const hours = Math.round(minutes / 60)

	if (hours < 48) {
		return hours === 1 ? "an hour ago" : `${hours} hours ago`
	}

	return `on ${dateFormat(new Date(at), "MMM D")}`
}

const NO_ANSWER = "Couldn't check yet. Roblox didn't answer"
const LAST_FAILED = ", but the last try failed"

/** Uses answered times only. A try that failed since is mentioned. */
export const checkedLine = (parts: Array<[string, number | undefined]>, failedAt?: number): string | null => {
	const ran = parts.filter((part): part is [string, number] => !!part[1])

	if (!ran.length) {
		return failedAt ? NO_ANSWER : null
	}

	const line = ran
		.map(([what, at], i) =>
			i
				? `${what} ${checkedAgo(at)}`
				: `${what.charAt(0).toUpperCase()}${what.slice(1)} checked ${checkedAgo(at)}`,
		)
		.join(", ")

	return failedAt && failedAt > Math.max(...ran.map(([, at]) => at)) ? line + LAST_FAILED : line
}

/** "Checked 5 minutes ago", from answers only. */
export const checkedText = (times: CheckTimes | null | undefined): string => {
	const at = lastAnswer(times)

	if (!at) {
		return times?.failedAt ? NO_ANSWER : "Not checked yet"
	}

	return `Checked ${checkedAgo(at)}${times?.failedAt && times.failedAt > at ? LAST_FAILED : ""}`
}

export const startOfDay = (time: number) => new Date(time).setHours(0, 0, 0, 0)

/** Not done by zeroing the minutes, as that can land at or before `time` when clocks go back. */
export const nextHour = (time: number) => {
	const date = new Date(time)
	return time + 60 * 60e3 - (date.getMinutes() * 60e3 + date.getSeconds() * 1e3 + date.getMilliseconds())
}

// Steps the date rather than adding 24 hours, as DST days aren't 24 hours long.
export const nextDay = (day: number) => {
	const date = new Date(day)
	date.setDate(date.getDate() + 1)
	return date.getTime()
}

export const dayLabel = (day: number) => {
	if (day === startOfDay(Date.now())) {
		return "Today"
	}

	if (day === startOfDay(Date.now() - DAY)) {
		return "Yesterday"
	}

	return dateFormat(
		new Date(day),
		new Date(day).getFullYear() === new Date().getFullYear() ? "DDD, MMM D" : "DDD, MMM D, YYYY",
	)
}

export const PAGE_DAYS = 30
export const PAGE_ROWS = 150
export const shownDays = new WeakMap<HTMLElement, number>()

export const showMore = (label: string, onClick: () => void) => {
	const button = html`<button type="button" class="btr-activity-more">${label}</button>`
	on(button, "click", onClick)
	return button
}

export const dayHeading = (day: number) => html`<h3 class="btr-log-day">${dayLabel(day)}</h3>`

/** `onDone` redraws what it belongs to, as a check that finds nothing new announces no change. */
export const checkNowButton = (target: ForceTarget, onDone?: () => void): HTMLButtonElement => {
	const button = html<HTMLButtonElement>`<button type="button" class="btr-track-check-now">
		Check now
	</button>`

	const settle = (text: string) => {
		button.textContent = text
		setTimeout(() => {
			button.disabled = false
			button.textContent = "Check now"
		}, 4000)
	}

	on(button, "click", async () => {
		button.disabled = true
		button.textContent = "Checking…"

		const result = await forceCheck(target)

		if (result?.ok) {
			settle("Checked")
			onDone?.()
		} else if (result?.wait) {
			settle(`Again in ${Math.ceil(result.wait / 1000)}s`)
		} else {
			settle("Could not check")
		}
	})

	return button
}
