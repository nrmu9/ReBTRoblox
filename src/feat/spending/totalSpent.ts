import { watch } from "@/core/hook"
import { html } from "@/core/html"
import { backgroundScript } from "@/core/messaging"
import { btrLocalStorage } from "@/core/storage"
import { formatNumber, getJson } from "@/core/util"
import { estimateMoney, itemTypeLabel, parsePrices, type RobuxPrices } from "@/feat/spending/data"
import type { SpendingSummary } from "@/feat/spending/scan"
import {
	formatDay,
	formatMoney,
	onScanChange,
	openDialog,
	purchasesText,
	robuxAmount,
	scanningText,
	type Dialog,
} from "@/feat/spending/ui"

// Total Spent on the transactions page: a button beside the filters opening
// what you have spent on your account all told, in Robux from your purchases,
// and in money from the Robux you bought and your Premium months, priced as
// Roblox's Buy Robux page prices them today. It reads the shared transaction
// scan, so it opens at once and fills in as the scan goes.

const PRICES_KEY = "spendingPrices"
const PRICES_FOR = 24 * 60 * 60e3

/** Today's Robux and Premium prices in your currency, kept for a day. */
const getPrices = async (): Promise<RobuxPrices | null> => {
	const cached = btrLocalStorage.getItem(PRICES_KEY)

	if (cached) {
		return parsePrices(cached)
	}

	const json = await getJson("https://premiumfeatures.roblox.com/v1/products?skipPremiumUserCheck=true")
	const prices = parsePrices(json)

	if (prices) {
		btrLocalStorage.setItem(PRICES_KEY, json, { expires: Date.now() + PRICES_FOR })
	}

	return prices
}

/** A label and amount row, as in the transactions page's summary table. */
const row = (label: string, detail: string, amount: Node | string) => {
	const item = html`<li class="btr-spend-row">
		<span class="btr-spend-row-label text-body-medium">${label}</span>
		<span class="btr-spend-row-detail text-body-small content-muted">${detail}</span>
		<span class="btr-spend-row-amount text-body-medium"></span>
	</li>`
	item.$req(".btr-spend-row-amount").append(amount)
	return item
}

const section = (title: string, rows: HTMLElement[], empty: string) => {
	const part = html`<section class="flex flex-col gap-small">
		<h3 class="text-title-medium margin-none">${title}</h3>
		<ul class="btr-spend-rows"></ul>
	</section>`

	const list = part.$req(".btr-spend-rows")

	if (rows.length) {
		list.append(...rows)
	} else {
		list.replaceWith(html`<p class="text-body-small content-muted margin-none">${empty}</p>`)
	}

	return part
}

const stat = (label: string, value: Node | string, note: string) => {
	const card = html`<div
		class="btr-spend-stat bg-shift-100 radius-medium padding-medium flex flex-col gap-xsmall"
	>
		<span class="text-caption-medium content-muted">${label}</span>
		<span class="btr-spend-stat-value text-heading-small"></span>
		<span class="text-caption-small content-muted">${note}</span>
	</div>`
	card.$req(".btr-spend-stat-value").append(value)
	return card
}

const render = (dialog: Dialog, summary: SpendingSummary, prices: RobuxPrices | null) => {
	const { status, spent, trades, types } = summary
	const money = prices ? estimateMoney(summary.robuxIn, prices) : null

	const moneyRows =
		money?.lines.map((line) =>
			row(
				line.kind === "PremiumStipend"
					? `Premium, ${formatNumber(line.each)} Robux a month`
					: `${formatNumber(line.each)} Robux`,
				`x${formatNumber(line.count)}`,
				line.price === null ? "Unknown price" : formatMoney(line.price, money.currency),
			),
		) ?? []

	const typeRows = types.map((type) =>
		row(itemTypeLabel(type.type), purchasesText(type.count), robuxAmount(type.robux)),
	)

	if (trades.count) {
		typeRows.push(
			row("Robux given in trades", `x${formatNumber(trades.count)}`, robuxAmount(trades.robux)),
		)
	}

	const intro = !status.complete
		? scanningText(status)
		: summary.since !== null
			? `${purchasesText(spent.count)} since ${formatDay(summary.since)}`
			: "You haven't bought anything with Robux yet"

	const stats = html`<div class="btr-spend-stats"></div>`
	stats.append(
		stat("Robux spent", robuxAmount(spent.robux + trades.robux), "On items, passes and in experiences"),
		stat(
			"Money spent",
			money ? formatMoney(money.total, money.currency) : "Unknown",
			money ? "Robux and Premium you bought, at today's prices" : "Couldn't get Roblox's prices",
		),
	)

	const notes = [
		"Roblox's history only says how many Robux you got, not what you paid, so money is worked out from today's prices.",
		money?.unpriced
			? `${formatNumber(money.unpriced)} Robux bought in amounts Roblox doesn't sell today aren't priced.`
			: "",
		status.reachedLimit
			? "Roblox doesn't let the oldest part of your history be read, so it isn't counted."
			: "",
	]

	dialog.body.replaceChildren(
		html`<p class="text-body-medium content-default margin-none">${intro}</p>`,
		stats,
		section("Spent on", typeRows, "Nothing yet"),
		section("Robux bought", moneyRows, "No Robux bought or Premium in your history"),
		html`<p class="text-caption-medium content-muted margin-none">${notes.filter(Boolean).join(" ")}</p>`,
	)
}

const openTotalSpent = (userId: number) => {
	const controller = new AbortController()
	const dialog = openDialog("Total Spent", () => controller.abort())
	dialog.body.append(html`<p class="text-body-medium content-muted margin-none">Loading...</p>`)

	const prices = getPrices()

	const load = async () => {
		const summary = await backgroundScript.ask("spendingSummary", userId)

		if (controller.signal.aborted) {
			return
		}

		if (!summary) {
			dialog.body.replaceChildren(
				html`<p class="text-body-medium content-system-alert margin-none">
					Couldn't read your spending
				</p>`,
			)
			return
		}

		render(dialog, summary, await prices)
	}

	void load()
	onScanChange(userId, () => void load(), controller.signal)
}

/** Adds the Total Spent button beside the transaction filters, until `signal` aborts. */
export const initTotalSpent = (userId: number, signal: AbortSignal): void => {
	watch(
		"#transactions-web-app .dropdown-container.container-header",
		(filters) => {
			if (filters.$find(".btr-total-spent")) {
				return
			}

			const button = html`<button type="button" class="btn-secondary-md btr-total-spent">
				Total Spent
			</button>`
			button.$on("click", () => openTotalSpent(userId))
			filters.append(button)
		},
		{ signal },
	)
}
