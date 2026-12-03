import { defineFeature } from "@/runtime/define"
import { profileViewer } from "@/features/profile/viewer"
import { api, orNull } from "@/api"
import { html } from "@/dom/html"
import { GROUP_LABELS, GROUP_ORDER, groupOfType } from "@/features/avatar/itemTypes"
import {
	createRebuilder,
	dialogMessage,
	itemCard,
	openOutfitDialog,
	outfitCard,
	outfitGrid,
	outfitName,
	outfitStage,
	showRebuilt,
	type MissingImage,
	type OutfitDialog,
	type Stage,
} from "@/features/avatar/outfitDialog"
import { getOutfitItems, getOutfits, type Outfit, type OutfitItem } from "@/features/avatar/outfits"
import { addProfileMenuItem } from "@/features/profile/profileMenu"
import { loggedInUserPromise } from "@/runtime/user"
import { find, req } from "@/dom/query"
import { on } from "@/dom/events"

const loadRenderer = () => import("@/features/avatar/outfitRender")

/** Roblox gives item files only to someone signed in, so nothing could be built without. */
const canRender = async () => (await loggedInUserPromise) > 0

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

const startStage = async (stage: Stage, outfitId: number, signal: AbortSignal) => {
	if (!(await canRender())) {
		stage.setState("failed", "Sign in to see outfits in 3D")
		return
	}

	const shown = await loadRenderer()
		.then(({ showOutfitStage }) =>
			showOutfitStage(stage.element, outfitId, signal, () =>
				stage.setState("failed", "The 3D view stopped. Open the outfit again to retry."),
			),
		)
		.catch(() => null)

	if (signal.aborted) {
		return
	}

	if (shown) {
		stage.onReset(shown.reset)
		stage.setState("ready")
	} else {
		stage.setState("failed", "Couldn't show this outfit in 3D")
	}
}

const showOutfit = async (
	dialog: OutfitDialog,
	outfit: Outfit,
	card: HTMLElement,
	list: HTMLElement,
	title: () => string,
) => {
	const body = dialog.body
	const scroll = body.scrollTop
	const view = new AbortController()
	const stop = () => view.abort()

	dialog.signal.addEventListener("abort", stop, { once: true })
	body.dataset["btrShowing"] = String(outfit.id)
	dialog.setTitle(outfitName(outfit.name))
	dialog.setBack(() => {
		stop()
		dialog.signal.removeEventListener("abort", stop)
		delete body.dataset["btrShowing"]
		dialog.setTitle(title())
		dialog.setBack(null)
		body.replaceChildren(list)
		body.scrollTop = scroll
		req(card, "button").focus({ preventScroll: true })
	})

	const stage = outfitStage(outfit, find<HTMLImageElement>(card, ".btr-outfit-thumb img")?.src || null)
	const items = html`<div class="flex flex-col gap-medium"></div>`
	items.append(dialogMessage("Loading items…"))
	body.replaceChildren(stage.element, items)
	body.scrollTop = 0
	stage.element.focus({ preventScroll: true })

	void startStage(stage, outfit.id, view.signal)

	const found = await getOutfitItems(outfit.id)

	// Back may have been pressed while it loaded.
	if (view.signal.aborted) {
		return
	}

	items.replaceChildren(
		...(!found
			? [dialogMessage("Couldn't load this outfit's items. Try again later.")]
			: found.length
				? groupedItems(found)
				: [dialogMessage("This outfit has no items.")]),
	)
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

	const list = outfitGrid()
	const rebuilder = createRebuilder(dialog.body, dialog.signal)

	// Pictures Roblox removed or never made are built by our renderer instead.
	const rebuild = (outfit: Outfit) => (thumb: HTMLElement, reason: MissingImage) => {
		void canRender().then((signedIn) => {
			if (!signedIn) {
				return
			}

			rebuilder.add(thumb, async () => {
				thumb.classList.add("btr-outfit-rebuilding")
				const url = await loadRenderer()
					.then(({ renderOutfitStill }) => renderOutfitStill(outfit.id))
					.catch(() => null)
				thumb.classList.remove("btr-outfit-rebuilding")

				if (url) {
					showRebuilt(thumb, url, reason)
				}
			})
		})
	}

	const add = (outfits: readonly Outfit[]) => {
		for (const outfit of outfits) {
			const card = outfitCard(outfit, rebuild(outfit))
			const opener = req(card, "button")
			on(opener, "click", () => void showOutfit(dialog, outfit, card, list, () => title))
			// On its way before the click that shows it.
			on(opener, "pointerenter", () => void getOutfitItems(outfit.id), { once: true })
			list.append(card)
		}

		if (outfits.length && !list.isConnected && !dialog.body.dataset["btrShowing"]) {
			dialog.body.replaceChildren(list)
			void canRender().then((signedIn) => (signedIn ? loadRenderer() : null))
		}
	}

	const outfits = await getOutfits(userId, add)

	if (!outfits && list.childElementCount) {
		const rest = html`<li></li>`
		rest.append(dialogMessage("Couldn't load the rest. Try again later."))
		list.append(rest)
	} else if (!list.childElementCount) {
		dialog.body.replaceChildren(
			dialogMessage(outfits ? "No saved outfits." : "Couldn't load outfits. Try again later."),
		)
	}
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
