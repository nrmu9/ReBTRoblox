import { defineFeature } from "@/runtime/define"
import { html } from "@/dom/html"
import { req, find } from "@/dom/query"
import { GAME, routePlaceId } from "@/features/game/dom"
import { AssetCache } from "@/engine/AssetCache"
import { AssetType } from "@/engine/Constants"
import { getAssetFileType } from "@/engine/assetTypes"
import { initExplorer } from "@/features/assetTools/explorer"
import { startDownload } from "@/dom/download"
import { on } from "@/dom/events"

const download = (placeId: number) =>
	AssetCache.loadBuffer(placeId, (ab: ArrayBuffer | null) => {
		if (!ab) {
			return
		}

		const blobUrl = URL.createObjectURL(new Blob([ab]))
		const splitPath = window.location.pathname.split("/")
		const type = getAssetFileType(AssetType.Place, ab)

		startDownload(blobUrl, `${splitPath[splitPath.length - 1]}.${type}`)
		URL.revokeObjectURL(blobUrl)
	})

const addExplorer = async (placeId: number, menu: HTMLElement, list: HTMLElement) => {
	const btnCont = await initExplorer(placeId, AssetType.Place)

	if (!btnCont) {
		return
	}

	req(btnCont, ".btr-explorer-button").style.display = "none"
	btnCont.style.position = "absolute"
	btnCont.style.width = `${menu.clientWidth}px`
	btnCont.style.height = `${0}px`
	btnCont.style.left = `${menu.offsetLeft}px`
	btnCont.style.top = `${menu.offsetTop + menu.clientHeight}px`

	menu.after(btnCont)

	list.append(
		html`<li>
			<a class="btr-open-in-explorer"><div>Open in Explorer</div></a>
		</li>`,
	)

	on(menu, "click", ".btr-open-in-explorer", () => {
		req(btnCont, ".btr-explorer-button").click()
	})
}

/** Only the games you can edit have Edit in their ... menu, and those get Download and Explorer. */
export const placeDownloadFeature = defineFeature({
	id: "placeDownload",
	pages: "gamedetails",
	async run(ctx) {
		const placeId = routePlaceId(ctx)
		const page = await ctx.waitFor(GAME.page)
		const placeEdit = page && (await ctx.waitFor(GAME.editPlace, { root: page }))
		const list = placeEdit?.parentElement?.parentElement
		const menu = find<HTMLElement>(document, GAME.contextMenu)

		if (!list || !menu || ctx.signal.aborted) {
			return
		}

		list.append(
			html`<li>
				<a class="btr-download-place"><div>Download</div></a>
			</li>`,
		)

		on(menu, "click", ".btr-download-place", () => download(placeId))
		await addExplorer(placeId, menu, list)
	},
})
