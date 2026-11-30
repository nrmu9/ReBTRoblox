import { html } from "@/core/html"
import { on } from "@/core/events"
import { req } from "@/core/query"

export interface PagerOptions {
	/** How many pages there are, at least 1. */
	pages: number
	/** Called with the page to show, counted from 1, including the first at once. */
	show: (page: number) => void
	/** The text between the arrows; the number alone by default. */
	label?: (page: number) => string
}

export interface Pager {
	element: HTMLElement
	go(page: number): void
	readonly page: number
}

/** Roblox's older previous and next pager, as under profile and group lists. */
export const pager = (options: PagerOptions): Pager => {
	const element = html`<div class="pager-holder">
		<ul class="pager">
			<li class="pager-prev">
				<button
					type="button"
					class="btn-generic-left-sm"
					aria-label="Previous page"
					title="Previous page"
				>
					<span class="icon-left"></span>
				</button>
			</li>
			<li class="pager-cur"><span></span></li>
			<li class="pager-next">
				<button type="button" class="btn-generic-right-sm" aria-label="Next page" title="Next page">
					<span class="icon-right"></span>
				</button>
			</li>
		</ul>
	</div>`

	const prev = req<HTMLButtonElement>(element, ".pager-prev button")
	const next = req<HTMLButtonElement>(element, ".pager-next button")
	const current = req(element, ".pager-cur span")
	const pages = Math.max(1, options.pages)
	let page = 1

	const go = (to: number) => {
		page = Math.min(Math.max(to, 1), pages)
		current.textContent = options.label?.(page) ?? String(page)
		prev.disabled = page <= 1
		next.disabled = page >= pages
		options.show(page)
	}

	on(prev, "click", () => go(page - 1))
	on(next, "click", () => go(page + 1))
	go(1)

	return {
		element,
		go,
		get page() {
			return page
		},
	}
}
