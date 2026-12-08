import { defineFeature } from "@/runtime/define"
import { html } from "@/dom/html"
import { isId } from "@/platform/pageInput"
import { onLabelsChange, personLabels } from "@/features/profile/labels"
import { labelDot } from "@/features/profile/labelChips"
import { toUserId } from "@/api/ids"

const TILE = ".friends-carousel-tile"
const TILE_DOTS = 3

const tileUser = (tile: Element) =>
	toUserId(
		Number(
			/\/users\/(\d+)\/profile/.exec(
				tile.querySelector("a[href*='/profile']")?.getAttribute("href") ?? "",
			)?.[1],
		),
	)

/** Dots on Roblox's friend tiles on Home and profiles, since chips don't fit under the names. */
export const friendTileLabelsFeature = defineFeature({
	id: "friendTileLabels",
	settings: "profile.friendLabels",
	pages: "www",
	run(ctx) {
		const marked = new Map<Element, HTMLElement>()

		const show = (tile: Element, dots: HTMLElement) => {
			const userId = tileUser(tile)
			const labels = isId(userId) ? personLabels(userId) : []
			const names = labels.map((label) => label.name).join(", ")

			dots.replaceChildren(...labels.slice(0, TILE_DOTS).map((label) => labelDot(label.color)))
			dots.hidden = !labels.length
			dots.title = names
			dots.setAttribute("aria-label", `Labels: ${names}`)
		}

		ctx.watch(TILE, (tile) => {
			const avatar = tile.querySelector(".avatar")

			if (marked.has(tile) || !avatar) {
				return
			}

			const dots = html`<span class="btr-tile-labels" role="img"></span>`
			avatar.classList.add("btr-tile-labels-host")
			avatar.append(dots)
			marked.set(tile, dots)
			show(tile, dots)
		})

		const stop = onLabelsChange(() =>
			marked.forEach((dots, tile) => (tile.isConnected ? show(tile, dots) : marked.delete(tile))),
		)

		ctx.signal.addEventListener("abort", () => {
			stop()
			marked.forEach((dots) => dots.remove())
		})
	},
})
