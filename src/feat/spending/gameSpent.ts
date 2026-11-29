import { watch } from "@/core/hook"
import { html } from "@/core/html"
import { backgroundScript } from "@/core/messaging"
import { formatNumber } from "@/core/util"
import { formatDay, purchasesText } from "@/feat/spending/ui"

// Total Spent on Experience: how many Robux you have spent in a game, among
// its stats beside Your Playtime, from the shared transaction scan. Shown once
// you have spent something there, or while the first scan is still reading
// your history, so it never claims nothing was spent before it knows.

/** Adds the stat for the game `universeId`, until `signal` aborts. */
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
		: `${purchasesText(spent.count)}${spent.last ? `, last on ${formatDay(spent.last)}` : ""}`

	watch(
		".game-stat-container",
		(list) => {
			if (!list.$find(".btr-game-spent")) {
				list.append(stat)
			}
		},
		{ signal },
	)
}
