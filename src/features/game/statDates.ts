import { dateFormat, dateSince } from "@/util/date"
import { html } from "@/dom/html"
import { clockFormat } from "@/util/clock"

export const statDateText = (date: Date, clock: string) => ({
	day: dateFormat(date, "MMM D, YYYY"),
	time: dateFormat(date, clock),
})

export const statDateTitle = (date: Date, clock: string, now: number) =>
	`${dateFormat(date, `DDDD, MMMM D, YYYY, ${clock} (T)`)}, ${dateSince(date, now).toLowerCase()}`

/** The day, with the time under it, so the stat keeps its width. */
export const showStatDate = (label: HTMLElement, value: string) => {
	const date = new Date(value)

	if (Number.isNaN(date.getTime())) {
		return
	}

	const { day, time } = statDateText(date, clockFormat())

	// Roblox rewrites labels marked for its own date formatting.
	label.classList.remove("date-time-i18n")
	label.dataset["btrStatDate"] = "true"
	label.title = statDateTitle(date, clockFormat(true), Date.now())
	label.replaceChildren(day, html`<span class="btr-stat-time">${time}</span>`)
}
