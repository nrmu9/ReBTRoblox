import { defineFeature } from "@/runtime/define"
import { watch } from "@/dom/watch"
import { gameUniverseId } from "@/features/game/dom"
import { html } from "@/dom/html"
import { backgroundScript } from "@/platform/messaging"
import type { MessageAnswer } from "@/platform/messages"
import { formatNumber } from "@/util"
import { formatDay, onScanChange, purchasesText, timesText } from "@/features/spending/ui"
import { loggedInUserPromise } from "@/runtime/user"
import type { UserId } from "@/api/ids"

type GameSpent = NonNullable<MessageAnswer<"spendingGame">>

const statOf = (spent: GameSpent): HTMLElement => {
	const stat = html`<li class="game-stat btr-game-spent">
		<p class="text-label text-overflow font-caption-header">Robux Spent</p>
		<p class="text-lead font-caption-body">
			<span class="icon-robux-16x16"></span> ${formatNumber(spent.robux)}
		</p>
	</li>`

	stat.title = !spent.complete
		? "Still reading your transaction history. This may go up"
		: [
				`${purchasesText(spent.count)}${spent.last ? `, last on ${formatDay(spent.last)}` : ""}`,
				...spent.top.map(
					(item) =>
						`${item.name}${item.count > 1 ? ` ${timesText(item.count)}` : ""}: ${formatNumber(item.robux)}`,
				),
			].join("\n")

	return stat
}

export const addGameSpent = async (
	userId: UserId,
	universeId: number,
	signal: AbortSignal,
): Promise<void> => {
	let list: Element | null = null
	let shown: HTMLElement | null = null

	const place = () => {
		if (list && shown && !shown.isConnected) {
			list.append(shown)
		}
	}

	// Asking makes the background check for new purchases. The scan's notice then redraws the stat.
	const update = async () => {
		const spent = await backgroundScript.ask("spendingGame", { userId, universeId })

		if (!spent || signal.aborted) {
			return
		}

		const stat = spent.count || !spent.complete ? statOf(spent) : null

		if (stat && shown?.isConnected) {
			shown.replaceWith(stat)
		} else {
			shown?.remove()
		}

		shown = stat
		place()
	}

	await update()
	onScanChange(userId, () => void update(), signal)

	watch(
		".game-stat-container",
		(container) => {
			list = container
			place()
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
