import { defineFeature } from "@/runtime/define"
import { watch } from "@/dom/watch"
import { gameUniverseId } from "@/features/game/dom"
import { html } from "@/dom/html"
import { backgroundScript } from "@/platform/messaging"
import { formatNumber } from "@/util"
import { formatDay, purchasesText, timesText } from "@/features/spending/ui"
import { loggedInUserPromise } from "@/runtime/user"
import { find } from "@/dom/query"

export const addGameSpent = async (
	userId: number,
	universeId: number,
	signal: AbortSignal,
): Promise<void> => {
	// New purchases show up here soon after, rather than at the next check.
	backgroundScript.send("spendingRefresh", userId)

	const spent = await backgroundScript.ask("spendingGame", { userId, universeId })

	if (!spent || signal.aborted || (!spent.count && spent.complete)) {
		return
	}

	const stat = html`<li class="game-stat btr-game-spent">
		<p class="text-label text-overflow font-caption-header">Robux Spent</p>
		<p class="text-lead font-caption-body">
			<span class="icon-robux-16x16"></span> ${formatNumber(spent.robux)}
		</p>
	</li>`

	stat.title = !spent.complete
		? "Still reading your transaction history, so this may go up"
		: [
				`${purchasesText(spent.count)}${spent.last ? `, last on ${formatDay(spent.last)}` : ""}`,
				...spent.top.map(
					(item) =>
						`${item.name}${item.count > 1 ? ` ${timesText(item.count)}` : ""}: ${formatNumber(item.robux)}`,
				),
			].join("\n")

	watch(
		".game-stat-container",
		(list) => {
			if (!find(list, ".btr-game-spent")) {
				list.append(stat)
			}
		},
		{ signal },
	)
}

export const gameSpentFeature = defineFeature({
	id: "gameSpent",
	settings: "gamedetails.totalSpent",
	pages: "gamedetails",
	live: false,
	async run(ctx) {
		const universeId = await gameUniverseId(ctx)
		const userId = await loggedInUserPromise

		if (universeId && userId > 0 && !ctx.signal.aborted) {
			await addGameSpent(userId, universeId, ctx.signal)
		}
	},
})
