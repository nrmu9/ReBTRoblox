import { api, isApiError } from "@/api"
import { modifyAngularTemplate } from "@/core/angularTemplates"
import { defineFeature, type FeatureContext } from "@/core/features/define"
import { html } from "@/core/html"
import { injectScript } from "@/core/messaging"
import { query, queryAll } from "@/core/query"
import { delay } from "@/core/util"
import { RobloxApi } from "@/rbx/RobloxApi"

// The asset type ids the tools offer to remove.
const VALID_ASSET_TYPES = [10, 13, 40, 3, 24, 2, 11, 12, 21]

const RATE_LIMITED = 429
const REMOVE_ATTEMPTS = 4
const REMOVE_PAUSE = 300
const FAILED_LABEL_TIME = 4000

const updateButtons = () => {
	query(".btr-it-btn")?.classList.toggle("disabled", !query(".btr-it-box:checked"))
}

let patched = false

// Templates are compiled once per document, so they are changed once.
const patchTemplates = () => {
	if (patched) {
		return
	}

	patched = true

	modifyAngularTemplate("assets-explorer", (template) => {
		const visibility = `$ctrl.staticData.isOwnPage && (${VALID_ASSET_TYPES.map(
			(x) => `$ctrl.currentData.AssetTypeId === ${x}`,
		).join(" || ")})`

		for (const title of template.$findAll(".assets-explorer-title")) {
			title.after(
				html` <div class="header-content" ng-show="${visibility}">
					<a
						class="btn btn-secondary-sm btr-it-btn btr-it-remove disabled"
						style="float:right;margin-left:10px;"
						>Remove</a
					>
				</div>`,
			)
		}

		for (const cont of template.$findAll("#assetsItems .item-card-container")) {
			cont.append(
				html` <span class="checkbox btr-it-checkbox" ng-if="item.Creator.Id !== 1 && ${visibility}">
					<input
						type="checkbox"
						id="btr-it-box{{$index}}"
						class="btr-it-box"
						data-index="{{$index}}"
					/>
					<label
						for="btr-it-box{{$index}}"
						style="position:absolute;left:6px;top:6px;width:auto;"
					></label>
				</span>`,
			)
		}
	})

	injectScript.listen("inventoryUpdateEnd", updateButtons)
}

interface Removal {
	card: HTMLElement
	box: HTMLInputElement
	isBadge: boolean
	id: number
}

const checkedItems = (): Removal[] => {
	const items: Removal[] = []

	for (const box of queryAll<HTMLInputElement>(".btr-it-box:checked")) {
		const card = box.closest<HTMLElement>(".item-card")
		const matches = card
			?.$find<HTMLAnchorElement>(".item-card-link")
			// Creator Store items link to store/asset.
			?.href.match(/(?:\/(catalog|library|game-pass|badges|store\/asset)\/|[?&]id=)(\d+)/)

		if (card && matches && Number.isSafeInteger(+matches[2])) {
			items.push({ card, box, isBadge: matches[1]?.toLowerCase() === "badges", id: +matches[2] })
		}
	}

	return items
}

// One at a time, so Roblox is not asked faster than it allows.
const removeOne = async (item: Removal): Promise<"removed" | "skipped" | "failed"> => {
	try {
		if (!item.isBadge) {
			const data = await RobloxApi.economy.getAssetDetails(item.id)

			if (!VALID_ASSET_TYPES.includes(data?.AssetTypeId)) {
				return "skipped"
			}
		}

		for (let attempt = 0; attempt < REMOVE_ATTEMPTS; attempt++) {
			try {
				await (item.isBadge
					? api.inventory.deleteBadge({ badgeId: item.id })
					: api.inventory.deleteAsset({ assetId: item.id }))
				return "removed"
			} catch (err) {
				if (!isApiError(err) || err.status !== RATE_LIMITED) {
					return "failed"
				}

				await delay((err.retryAfter ?? 2 ** (attempt + 1)) * 1000)
			}
		}
	} catch (err) {
		console.error("[btr] could not remove", item.id, err)
	}

	return "failed"
}

const listenForClicks = ({ signal }: FeatureContext) => {
	let isRemoving = false
	let lastPressed: number | null = null

	document
		.$on("change", ".btr-it-box", updateButtons, { signal })
		.$on<MouseEvent>(
			"click",
			".btr-it-checkbox",
			(e) => {
				const checkbox = e.currentTarget.$req<HTMLInputElement>(".btr-it-box")
				const id = +checkbox.dataset.index!

				// Shift-click checks or unchecks the whole range since the last box.
				if (e.shiftKey && lastPressed != null && id !== lastPressed) {
					const from = Math.min(id, lastPressed)
					const to = Math.max(id, lastPressed)
					const value = !checkbox.checked

					for (let i = from; i <= to; i++) {
						const box = query<HTMLInputElement>(`#btr-it-box${i}`)
						if (box) {
							box.checked = value
						}
					}

					updateButtons()
					e.preventDefault()
				}

				lastPressed = id
			},
			{ signal },
		)
		.$on(
			"click",
			".btr-it-remove",
			async () => {
				if (isRemoving) {
					return
				}

				if (!query(".btr-it-box:checked")) {
					return
				}

				isRemoving = true
				const items = checkedItems()

				const button = query<HTMLElement>(".btr-it-remove")
				const label = button?.textContent ?? "Remove"

				let removed = 0
				let failed = 0

				for (const [index, item] of items.entries()) {
					if (button) {
						button.textContent = `Removing ${index + 1}/${items.length}`
					}

					const outcome = await removeOne(item)
					item.card.classList.toggle("btr-it-failed", outcome === "failed")

					if (outcome === "removed") {
						item.card.remove()
						removed++
						await delay(REMOVE_PAUSE)
					} else if (outcome === "skipped") {
						// Not a type the inventory tools handle.
						item.box.checked = false
					} else {
						failed++
					}
				}

				isRemoving = false

				if (button) {
					button.textContent = failed ? `Couldn't remove ${failed}` : label

					if (failed) {
						setTimeout(() => (button.textContent = label), FAILED_LABEL_TIME)
					}
				}

				updateButtons()

				if (removed) {
					injectScript.call("refreshInventory")
				}
			},
			{ signal },
		)
}

/** Checkboxes on your own inventory's removable items and a button that removes the checked ones. */
export const inventoryToolsFeature = defineFeature({
	id: "inventoryTools",
	settings: ["inventory.enabled", "inventory.inventoryTools"],
	pages: "inventory",
	// The checkboxes are in Angular's compiled templates.
	live: false,
	page: { name: "inventoryTools", eager: true },
	run(ctx) {
		patchTemplates()
		listenForClicks(ctx)
	},
})
