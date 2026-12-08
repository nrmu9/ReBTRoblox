import { html } from "@/dom/html"
import { on } from "@/dom/events"
import { req } from "@/dom/query"
import { iconButton } from "@/ui/button"
import { textInput } from "@/ui/input"

export interface PagerOptions {
	/** Called with a page counted from 1 when the arrows or the page box ask for one. */
	onPage: (page: number) => void
	/** For pages counted as they load. With no total there is no box to type a page into. */
	unknownTotal?: boolean
}

export interface Pager {
	element: HTMLElement
	readonly page: number
	/** Shows a page as current without calling onPage. */
	setPage(page: number): void
	/** The pager hides below two pages. */
	setPages(pages: number): void
	/** Without a total, whether there is a page after this one. */
	setMore(more: boolean): void
}

// Foundation leaves a disabled button in place, faded and without its pointer.
const setEnabled = (button: HTMLButtonElement, enabled: boolean) => {
	button.disabled = !enabled
	button.classList.toggle("opacity-[0.5]", !enabled)
	button.classList.toggle("cursor-pointer", enabled)
}

/** Previous and next in Roblox Foundation's icon buttons, with the page between them. */
export const createPager = (options: PagerOptions): Pager => {
	const element = html`<div
		class="btr-page-nav flex items-center justify-center gap-small text-body-medium content-default"
	></div>`

	const prev = iconButton({ icon: "regular-chevron-large-left", label: "Previous page", size: "small" })
	const next = iconButton({ icon: "regular-chevron-large-right", label: "Next page", size: "small" })
	const mid = html`<div class="btr-pager-mid flex items-center gap-small text-no-wrap"></div>`
	element.append(prev, mid, next)

	let page = 1
	let pages = 1
	let more = false

	const update = () => {
		setEnabled(prev, page > 1)
		setEnabled(next, options.unknownTotal ? more : page < pages)
	}

	const ask = (to: number) => {
		if (to >= 1 && (options.unknownTotal || to <= pages) && to !== page) {
			options.onPage(to)
		}
	}

	on(prev, "click", () => ask(page - 1))
	on(next, "click", () => ask(page + 1))

	let showPage: (page: number) => void

	if (options.unknownTotal) {
		mid.append(html`<span>Page <span class="btr-pager-cur"></span></span>`)
		const current = req(mid, ".btr-pager-cur")
		showPage = (shown) => (current.textContent = String(shown))
	} else {
		const box = textInput({
			label: "Page",
			value: "1",
			size: "small",
			inputMode: "numeric",
			className: "btr-pager-box",
		})
		const input = box.input

		mid.append(
			html`<span>Page</span>`,
			box.element,
			html`<span>of <span class="btr-pager-total">1</span></span>`,
		)

		// Sized by digit count so it needs no layout and fits before the pager is on the page.
		const fit = () => (input.style.width = `${Math.min(6, Math.max(1, input.value.length))}ch`)

		showPage = (shown) => {
			input.value = String(shown)
			fit()
		}

		on(input, "input", fit)
		on(input, "keydown", (ev) => ev.key === "Enter" && input.blur())
		on(input, "blur", () => {
			const typed = parseInt(input.value, 10)

			if (Number.isNaN(typed)) {
				showPage(page)
			} else {
				const to = Math.max(1, Math.min(pages, typed))
				showPage(to)
				ask(to)
			}
		})
	}

	const pager: Pager = {
		element,
		get page() {
			return page
		},
		setPage(to) {
			page = to
			showPage(to)
			update()
		},
		setPages(count) {
			pages = Math.max(1, count)
			const total = mid.querySelector(".btr-pager-total")

			if (total) {
				total.textContent = String(pages)
			}

			element.style.display = pages < 2 ? "none" : ""
			update()
		},
		setMore(hasMore) {
			more = hasMore
			update()
		},
	}

	pager.setPage(1)

	if (!options.unknownTotal) {
		pager.setPages(1)
	}

	return pager
}
