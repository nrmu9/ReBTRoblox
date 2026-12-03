import { clockFormat } from "@/util/clock"
import { dateFormat, dateSince } from "@/util/date"

/** The day and time they joined, with the seconds and how long ago on hover. */
export const showJoinDate = (element: HTMLElement, joined: Date): void => {
	element.textContent = dateFormat(joined, `M/D/YYYY, ${clockFormat()}`)
	element.title = `${dateFormat(joined, `MMMM D, YYYY, ${clockFormat(true)} (T)`)} · ${dateSince(joined)}`
}
