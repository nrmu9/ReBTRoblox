import { html } from "@/dom/html"
import { on } from "@/dom/events"
import { req } from "@/dom/query"
import { textInput } from "@/ui/input"

// Pagers for pages still in Roblox's older design. src/ui/pager.ts is the Foundation one.

export interface LegacyPager extends HTMLElement {
	curPage: number
	maxPage: number
	setPage(page: number): void
	setMaxPage(maxPage: number): void
	onsetpage?: (page: number) => void
}

/** Arrows around a page box and the total. Hidden below two pages. */
export function createPager(): LegacyPager {
	const pager = html` <div class="btr-pager-holder">
		<ul class="btr-pager">
			<li class="btr-pager-prev">
				<button class="btn-generic-left-sm">
					<span class="icon-left"></span>
				</button>
			</li>
			<li class="btr-pager-mid btr-pager-select flex items-center gap-small">
				<span>Page</span><span>of <span class="btr-pager-total"></span></span>
			</li>
			<li class="btr-pager-next">
				<button class="btn-generic-right-sm">
					<span class="icon-right"></span>
				</button>
			</li>
		</ul>
	</div>` as LegacyPager

	const box = textInput({
		label: "Page",
		value: "1",
		size: "small",
		inputMode: "numeric",
		className: "btr-pager-box",
	})
	box.input.classList.add("btr-pager-cur")
	req(pager, ".btr-pager-mid > span").after(box.element)

	const prev = req<HTMLButtonElement>(pager, ".btr-pager-prev button")
	const next = req<HTMLButtonElement>(pager, ".btr-pager-next button")
	const tot = req(pager, ".btr-pager-total")
	const cur = box.input

	// Sized by digit count so it needs no layout and fits before the pager is on the page.
	const fit = () => (cur.style.width = `${Math.min(6, Math.max(1, cur.value.length))}ch`)

	pager.curPage = 1
	pager.maxPage = 1

	pager.setPage = (page) => {
		pager.curPage = page
		cur.value = String(page)
		fit()
		prev.disabled = page <= 1
		next.disabled = page >= pager.maxPage
	}

	pager.setMaxPage = (maxPage) => {
		pager.maxPage = maxPage
		tot.textContent = String(maxPage)
		pager.style.display = maxPage < 2 ? "none" : ""
		next.disabled = pager.curPage >= maxPage
	}

	pager.setPage(1)
	pager.setMaxPage(1)

	on(prev, "click", (ev) => {
		ev.preventDefault()

		if (pager.curPage > 1) {
			pager.onsetpage?.(pager.curPage - 1)
		}
	})

	on(next, "click", (ev) => {
		ev.preventDefault()

		if (pager.curPage < pager.maxPage) {
			pager.onsetpage?.(pager.curPage + 1)
		}
	})

	on(cur, "input", fit)
	on(cur, "keydown", (e) => e.key === "Enter" && cur.blur())
	on(cur, "blur", () => {
		let page = parseInt(cur.value, 10)

		if (!Number.isNaN(page) && pager.onsetpage) {
			page = Math.max(1, Math.min(pager.maxPage, page))

			if (pager.curPage !== page) {
				pager.onsetpage(page)
			} else {
				pager.setPage(page)
			}
		} else {
			cur.value = String(pager.curPage)
			fit()
		}
	})

	return pager
}

export interface RobloxPagerOptions {
	/** How many pages there are, at least 1. */
	pages: number
	/** Gets the page to show, counted from 1. Called for the first page at once. */
	show: (page: number) => void
}

/** Roblox's older previous and next pager, as under its friends lists. */
export const robloxPager = (options: RobloxPagerOptions): HTMLElement => {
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
		current.textContent = String(page)
		prev.disabled = page <= 1
		next.disabled = page >= pages
		options.show(page)
	}

	on(prev, "click", () => go(page - 1))
	on(next, "click", () => go(page + 1))
	go(1)

	return element
}
