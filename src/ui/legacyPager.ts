import { html } from "@/core/html"

/** setMaxPage and the total only exist on the selectable variant; no caller mixes the two. */
export interface Pager extends HTMLElement {
	curPage: number
	maxPage: number
	setPage(page: number): void
	setMaxPage(maxPage: number): void
	togglePrev(enabled: boolean): void
	toggleNext(enabled: boolean): void
	onsetpage?: (page: number) => void
	onprevpage?: () => void
	onnextpage?: () => void
}

export function createPager(noSelect?: boolean, hideWhenEmpty?: boolean): Pager {
	const pager = html` <div class="btr-pager-holder">
		<ul class="btr-pager">
			<li class="btr-pager-prev">
				<button class="btn-generic-left-sm">
					<span class="icon-left"></span>
				</button>
			</li>
			<li class="btr-pager-mid"><span>Page </span><span class="btr-pager-cur"></span></li>
			<li class="btr-pager-next">
				<button class="btn-generic-right-sm">
					<span class="icon-right"></span>
				</button>
			</li>
		</ul>
	</div>` as Pager

	if (!noSelect) {
		pager.$req(".btr-pager-mid").replaceWith(
			html` <li class="btr-pager-mid">
				<span>Page</span><input class="btr-pager-cur" type="text" value="1" /><span
					>of <span class="btr-pager-total"></span
				></span>
			</li>`,
		)
	}

	const prev = pager.$req(".btr-pager-prev")
	const next = pager.$req(".btr-pager-next")
	const cur = pager.$req<HTMLInputElement>(".btr-pager-cur")

	pager.curPage = 1
	pager.maxPage = 1

	pager.togglePrev = (enabled) => {
		prev.$req<HTMLButtonElement>("button").disabled = !enabled
	}
	pager.toggleNext = (enabled) => {
		next.$req<HTMLButtonElement>("button").disabled = !enabled
	}

	pager.setPage = (page) => {
		pager.curPage = page

		if (noSelect) {
			cur.textContent = String(page)
			pager.togglePrev(page > 1)
		} else {
			cur.value = String(page)
			pager.togglePrev(page > 1)
			pager.toggleNext(page < pager.maxPage)
		}
	}

	pager.setPage(1)

	prev.$req("button").$on("click", (ev) => {
		pager.onprevpage?.()
		ev.preventDefault()
	})

	next.$req("button").$on("click", (ev) => {
		pager.onnextpage?.()
		ev.preventDefault()
	})

	if (!noSelect) {
		const tot = pager.$req(".btr-pager-total")

		pager.onprevpage = () => {
			if (pager.curPage > 1) {
				pager.onsetpage?.(pager.curPage - 1)
			}
		}
		pager.onnextpage = () => {
			if (pager.curPage < pager.maxPage) {
				pager.onsetpage?.(pager.curPage + 1)
			}
		}

		pager.setMaxPage = (maxPage) => {
			pager.maxPage = maxPage
			tot.textContent = String(maxPage)

			if (hideWhenEmpty) {
				pager.style.display = maxPage < 2 ? "none" : ""
			}

			pager.toggleNext(pager.curPage < maxPage)
		}

		pager.setMaxPage(1)

		{
			const updateInputWidth = () => {
				cur.style.width = "0px"
				cur.style.width = `${Math.max(32, Math.min(100, cur.scrollWidth + 12))}px`
			}

			cur.addEventListener("input", updateInputWidth)
			cur.addEventListener("change", updateInputWidth)

			// Reflects width changes made through the value property, which neither event covers.
			const descriptor: PropertyDescriptor = {
				configurable: true,

				get() {
					delete this.value
					const result = this.value
					Object.defineProperty(cur, "value", descriptor)
					return result
				},
				set(x) {
					delete this.value
					this.value = x
					Object.defineProperty(cur, "value", descriptor)
					updateInputWidth()
				},
			}

			Object.defineProperty(cur, "value", descriptor)
		}

		cur.$on<KeyboardEvent>("keydown", (e) => e.keyCode === 13 && cur.blur())
		cur.$on("blur", () => {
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
			}
		})
	}

	return pager
}
