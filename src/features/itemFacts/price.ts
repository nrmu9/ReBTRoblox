import type { CatalogItem } from "@/api/endpoints/catalog"
import { html } from "@/dom/html"
import { formatNumber } from "@/util"
import { RobuxToCash } from "@/features/robux/robuxToCash"
import { previousPrice } from "@/features/itemFacts/parse"
import type { ShowFact } from "@/features/itemFacts/rows"
import { dateFormat } from "@/util/date"

export const showPreviousPrice = (details: CatalogItem | null, show: ShowFact) => {
	const previous = previousPrice(details)

	if (!previous) {
		return
	}

	const value = previous.price
		? html`<span class="btr-item-fact-price"
				><span class="icon-robux-16x16"></span><span>${formatNumber(previous.price)}</span></span
			>`
		: html`<span class="btr-item-fact-price"><span>Free</span></span>`

	if (previous.price && RobuxToCash.isEnabled()) {
		value.append(html`<span class="content-muted"> (${RobuxToCash.convert(previous.price)})</span>`)
	}

	if (previous.endedAt) {
		value.append(
			html`<span class="content-muted">
				· until ${dateFormat(new Date(previous.endedAt), "MMM DD, YYYY")}</span
			>`,
		)
	}

	show("price", "Previous price", value)
}
