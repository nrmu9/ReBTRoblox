import { defineFeature } from "@/runtime/define"
import { html } from "@/dom/html"
import { routePlaceId } from "@/features/game/dom"
import { on } from "@/dom/events"
import { find } from "@/dom/query"

const RESET_AFTER = 2000

const shareButton = (placeId: number, jobId: string) => {
	const button = html<HTMLButtonElement>`<button
		type="button"
		class="btn-control-xs btn-full-width btr-copy-server-link"
		title="Copies a link that joins this server"
	>
		Share
	</button>`

	on(button, "click", async (ev: Event) => {
		ev.preventDefault()
		ev.stopPropagation()

		// Roblox's start page takes the server's id.
		const link = `https://www.roblox.com/games/start?placeId=${placeId}&gameInstanceId=${jobId}`

		try {
			await navigator.clipboard.writeText(link)
			button.textContent = "Link copied"
		} catch {
			button.textContent = "Couldn't copy"
		}

		setTimeout(() => {
			button.textContent = "Share"
		}, RESET_AFTER)
	})

	return button
}

export const serverLinksFeature = defineFeature({
	id: "serverLinks",
	settings: "gamedetails.serverTools",
	pages: "gamedetails",
	live: false,
	run(ctx) {
		const placeId = routePlaceId(ctx)

		ctx.watch<HTMLElement>(
			"[data-btr-instance-id]",
			(join) => {
				const jobId = join.dataset["btrInstanceId"]

				if (
					jobId &&
					!(join.parentElement && find(join.parentElement, ":scope > .btr-copy-server-link"))
				) {
					join.after(shareButton(placeId, jobId))
				}
			},
			{ late: true },
		)
	},
})
