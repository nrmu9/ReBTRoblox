import { html } from "@/dom/html"
import { req } from "@/dom/query"

export interface RowProgress {
	/** `share` from 0 to 1, or null while it isn't known. */
	show(text: string, share: number | null): void
	/** Takes the bar away and leaves `message`, or the row's own text. */
	end(message?: string): void
}

/** Progress of a long task, in place of a settings row's description. */
export const rowProgress = (text: HTMLElement): RowProgress => {
	const own = text.textContent ?? ""
	const bar = html`<span class="btr-activity-meter btr-row-progress" role="progressbar" hidden
		><span></span
	></span>`
	const fill = req(bar, "span")

	bar.setAttribute("aria-label", "Progress")
	text.after(bar)

	return {
		show(message, share) {
			text.textContent = message
			bar.hidden = false
			bar.toggleAttribute("data-unknown", share === null)

			if (share === null) {
				bar.removeAttribute("aria-valuenow")
				fill.style.width = ""
			} else {
				const percent = Math.round(share * 100)
				bar.setAttribute("aria-valuenow", String(percent))
				fill.style.width = `${percent}%`
			}
		},
		end(message = own) {
			text.textContent = message
			bar.hidden = true
			fill.style.width = ""
		},
	}
}

const number = (value: number) => value.toLocaleString("en-US")

/** "Exporting 5,000 of 12,000 entries", or without the numbers while there are none. */
export const countedText = (doing: string, done: number, total: number): string =>
	total ? `${doing} ${number(done)} of ${number(total)} entries` : `${doing}…`
