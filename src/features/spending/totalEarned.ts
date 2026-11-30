import { watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { backgroundScript } from "@/platform/messaging"
import { formatNumber } from "@/util"
import type { SourceTotal } from "@/features/spending/earnData"
import type { EarningsSummary } from "@/features/spending/earnings"
import { row, section, stat } from "@/features/spending/totalSpent"
import {
	earningsScanningText,
	formatDay,
	onScanChange,
	openDialog,
	robuxAmount,
	salesText,
	type Dialog,
} from "@/features/spending/ui"
import { on } from "@/dom/events"
import { find } from "@/dom/query"

const sourceRow = (source: SourceTotal) =>
	row(
		source.label,
		source.key.startsWith("Sale:") ? salesText(source.count) : `x${formatNumber(source.count)}`,
		robuxAmount(source.robux),
	)

const render = (dialog: Dialog, summary: EarningsSummary) => {
	const { status, earned, received } = summary

	const intro = !status.earningsComplete
		? earningsScanningText(status)
		: summary.since !== null
			? `${summary.sales ? salesText(summary.sales) : "Earnings"} since ${formatDay(summary.since)}`
			: "You haven't earned any Robux yet"

	const stats = html`<div class="btr-spend-stats"></div>`
	stats.append(
		stat("Robux earned", robuxAmount(earned.robux), "From sales, payouts and rewards"),
		stat("Robux received", robuxAmount(received.robux), "Sent to you by other people"),
	)

	const notes = [
		summary.sales
			? "Sales count from when they're made, including ones Roblox still holds as pending."
			: "",
		status.earningsReachedLimit
			? "Roblox doesn't let the oldest part of your history be read, so it isn't counted."
			: "",
	]

	dialog.body.replaceChildren(
		html`<p class="text-body-medium content-default margin-none">${intro}</p>`,
		stats,
		section("Earned from", summary.sources.map(sourceRow), "Nothing yet"),
		section("Received", summary.receivedSources.map(sourceRow), "No Robux sent to you yet"),
		html`<p class="text-caption-medium content-muted margin-none">${notes.filter(Boolean).join(" ")}</p>`,
	)
}

const openTotalEarned = (userId: number) => {
	const controller = new AbortController()
	const dialog = openDialog("Total Earned", () => controller.abort())
	dialog.body.append(html`<p class="text-body-medium content-muted margin-none">Loading...</p>`)

	const load = async () => {
		const summary = await backgroundScript.ask("earningsSummary", userId)

		if (controller.signal.aborted) {
			return
		}

		if (!summary) {
			dialog.body.replaceChildren(
				html`<p class="text-body-medium content-system-alert margin-none">
					Couldn't read your earnings
				</p>`,
			)
			return
		}

		render(dialog, summary)
	}

	void load()
	onScanChange(userId, () => void load(), controller.signal)
}

export const initTotalEarned = (userId: number, signal: AbortSignal): void => {
	watch(
		"#transactions-web-app .dropdown-container.container-header",
		(filters) => {
			if (find(filters, ".btr-total-earned")) {
				return
			}

			const button = html`<button type="button" class="btn-secondary-md btr-total-earned">
				Total Earned
			</button>`
			on(button, "click", () => openTotalEarned(userId))

			// Beside Total Spent when it's there.
			const spent = find(filters, ".btr-total-spent")
			if (spent) {
				spent.after(button)
			} else {
				filters.append(button)
			}
		},
		{ signal },
	)
}
