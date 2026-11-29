import { html } from "@/core/html"
import { formatNumber } from "@/core/util"
import { RobuxToCash } from "@/feat/robuxToCash"
import { previousPrice } from "@/feat/itemFacts/parse"
import type { ShowFact } from "@/feat/itemFacts/rows"

export const showPreviousPrice = (details: Record<string, unknown> | null, show: ShowFact) => {
	const previous = previousPrice(details)

	if (!previous) {
		return
	}

	const value = html`<span class="btr-item-fact-price"
		><span class="icon-robux-16x16"></span
		><span>${previous.price ? formatNumber(previous.price) : "Free"}</span></span
	>`

	if (previous.price && RobuxToCash.isEnabled()) {
		value.append(html`<span class="content-muted"> (${RobuxToCash.convert(previous.price)})</span>`)
	}

	if (previous.endedAt) {
		value.append(
			html`<span class="content-muted">
				· until ${new Date(previous.endedAt).$format("MMM DD, YYYY")}</span
			>`,
		)
	}

	show("price", "Previous price", value)
}
