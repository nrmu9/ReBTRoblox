import { defineFeature } from "@/runtime/define"
import { profileViewer } from "@/features/profile/viewer"
import { api, orNull } from "@/api"
import { html } from "@/dom/html"
import { GROUP_LABELS, GROUP_ORDER, groupOfType } from "@/features/avatar/itemTypes"
import {
	dialogMessage,
	itemCard,
	openOutfitDialog,
	outfitCard,
	outfitGrid,
	type OutfitDialog,
} from "@/features/avatar/outfitDialog"
import { getOutfitItems, getOutfits, type Outfit, type OutfitItem } from "@/features/avatar/outfits"
import { addProfileMenuItem } from "@/features/profile/profileMenu"
import { req } from "@/dom/query"
import { on } from "@/dom/events"

const groupedItems = (items: OutfitItem[]): HTMLElement[] =>
	GROUP_ORDER.flatMap((group) => {
		const inGroup = items.filter((item) => groupOfType(item.assetTypeId) === group)

		if (!inGroup.length) {
			return []
		}

		const section = html`<section class="flex flex-col gap-small">
			<h3 class="text-title-medium content-default margin-none">${GROUP_LABELS[group]}</h3>
		</section>`
		const grid = outfitGrid()
		grid.append(...inGroup.map(itemCard))
		section.append(grid)

		return [section]
	})

const showOutfit = async (dialog: OutfitDialog, outfit: Outfit, list: HTMLElement, title: () => string) => {
	const body = dialog.body
	const scroll = body.scrollTop

	body.dataset["btrShowing"] = String(outfit.id)
	dialog.setTitle(outfit.name)
	dialog.setBack(() => {
		delete body.dataset["btrShowing"]
		dialog.setTitle(title())
		dialog.setBack(null)
		body.replaceChildren(list)
		body.scrollTop = scroll
	})
	body.replaceChildren(dialogMessage("Loading items…"))

	const items = await getOutfitItems(outfit.id)

	// Back may have been pressed while it loaded.
	if (body.dataset["btrShowing"] !== String(outfit.id)) {
		return
	}

	body.replaceChildren(
		...(!items
			? [dialogMessage("Couldn't load this outfit. Try again later.")]
			: items.length
				? groupedItems(items)
				: [dialogMessage("This outfit has no items.")]),
	)
	body.scrollTop = 0
}

const openOutfits = async (userId: number) => {
	let title = "Outfits"
	const dialog = openOutfitDialog(title)
	dialog.body.append(dialogMessage("Loading outfits…"))

	void orNull(api.users.byId({ userId })).then((user) => {
		if (user) {
			title = `${user.name}'s outfits`

			if (!dialog.body.dataset["btrShowing"]) {
				dialog.setTitle(title)
			}
		}
	})

	const outfits = await getOutfits(userId)

	if (!outfits) {
		dialog.body.replaceChildren(dialogMessage("Couldn't load outfits. Try again later."))
		return
	}

	if (!outfits.length) {
		dialog.body.replaceChildren(dialogMessage("No saved outfits."))
		return
	}

	const list = outfitGrid()

	for (const outfit of outfits) {
		const card = outfitCard(outfit)
		on(req(card, "button"), "click", () => void showOutfit(dialog, outfit, list, () => title))
		list.append(card)
	}

	dialog.body.replaceChildren(list)
}

export const addOutfitsViewer = (userId: number, signal: AbortSignal): void => {
	addProfileMenuItem(
		userId,
		{
			key: "outfits",
			label: () => "View outfits",
			run: () => void openOutfits(userId),
		},
		signal,
	)
}

export const outfitsViewerFeature = defineFeature({
	id: "outfitsViewer",
	settings: "profile.outfitsViewer",
	pages: "profile",
	async run(ctx) {
		const viewer = await profileViewer(ctx)

		if (viewer) {
			addOutfitsViewer(viewer.userId, ctx.signal)
		}
	},
})
