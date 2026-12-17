import { defineFeature, type FeatureContext } from "@/runtime/define"
import { find } from "@/dom/query"
import { initPreview } from "@/features/assetTools/previewer"
import { ITEM, itemButtons, itemRoute } from "@/features/itemDetails/dom"
import { AssetCache } from "@/engine/AssetCache"
import { holdBack } from "@/engine/pace"
import { loggedInUserPromise } from "@/runtime/user"
import type { ItemPreviewer } from "@/engine/Preview"
import type { ToolItem } from "@/features/assetTools/item"

type Preview = Awaited<ReturnType<typeof initPreview>>

/** The 3D previewer over the thumbnail in `parent`. Its setting hides it without a rebuild. */
export const mountItemPreviewer = (
	ctx: FeatureContext,
	item: ToolItem,
	parent: () => HTMLElement | null | undefined,
	isCurrent: () => boolean,
	/** One for the same item that is loading already. */
	started?: Promise<Preview>,
) => {
	// setVisible detaches and reattaches the previewer, so it's only built once.
	let previewer: ItemPreviewer | null = null
	let building = false

	// Stops drawing and frees its WebGL context once the page moves on.
	ctx.signal.addEventListener("abort", () => previewer?.destroy(), { once: true })

	const apply = () => {
		if (!ctx.settings.get("itemdetails.itemPreviewer")) {
			previewer?.setVisible(false)
			return
		}

		if (previewer) {
			previewer.setVisible(true)
			return
		}

		if (building) {
			return
		}

		building = true

		const loading = started ?? initPreview(item)
		started = undefined

		void loading.then((preview) => {
			building = false

			if (!preview) {
				return
			}

			const target = parent()

			if (
				ctx.signal.aborted ||
				!isCurrent() ||
				!ctx.settings.get("itemdetails.itemPreviewer") ||
				!target
			) {
				preview.destroy()
				return
			}

			previewer = preview
			preview.setParent(target)
		})
	}

	apply()
	ctx.onSettingChange("itemdetails.itemPreviewer", apply)
}

/** The item from the address, long before the page shows it. Roblox's asset lookup says its type. */
const itemFromRoute = async (ctx: FeatureContext): Promise<ToolItem | null> => {
	const route = itemRoute(ctx)

	if (
		!ctx.settings.get("itemdetails.itemPreviewer") ||
		ctx.settings.get("itemdetails.itemPreviewerMode") === "never" ||
		(await loggedInUserPromise) <= 0
	) {
		return null
	}

	if (route?.category === "bundles") {
		return { kind: "Bundle", id: route.id }
	}

	if (route?.category !== "catalog") {
		return null
	}

	const assetTypeId = (await AssetCache.resolveAsset(route.id).catch(() => null))?.assetTypeId
	return assetTypeId === undefined ? null : { kind: "Asset", id: route.id, assetTypeId }
}

const isSameItem = (a: ToolItem, b: ToolItem) =>
	a.kind === b.kind &&
	a.id === b.id &&
	(a.kind === "Bundle" || b.kind === "Bundle" || a.assetTypeId === b.assetTypeId)

export const itemPreviewerFeature = defineFeature({
	id: "itemPreviewer",
	settings: "itemdetails.enabled",
	pages: "itemdetails",
	async run(ctx) {
		const shown = itemButtons(ctx)
		// Roblox's page takes seconds to build, so the preview loads meanwhile.
		const early = await Promise.race([shown.then(() => null), itemFromRoute(ctx)])
		const hurry = early ? holdBack() : null
		const preview = early && !ctx.signal.aborted ? initPreview(early) : undefined
		const buttons = await shown
		hurry?.()
		const matches = early && buttons && isSameItem(early, buttons.item)

		if (!matches) {
			void preview?.then((found) => found?.destroy())
		}

		if (buttons) {
			mountItemPreviewer(
				ctx,
				buttons.item,
				() => find(document, ITEM.thumbnail)?.parentElement,
				() => buttons.element.isConnected,
				matches ? preview : undefined,
			)
		}
	},
})
