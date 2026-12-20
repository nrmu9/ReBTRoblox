import { defineFeature } from "@/runtime/define"
import { avatarOf, canViewInventory } from "@/features/profile/userData"
import { profileViewer } from "@/features/profile/viewer"
import { users } from "@/api/cache"
import { html } from "@/dom/html"
import { GROUP_LABELS, GROUP_ORDER, groupOfType } from "@/features/avatar/itemTypes"
import {
	createRebuilder,
	dialogMessage,
	itemCard,
	lookUpThumb,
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
import {
	getOutfitItems,
	getOutfits,
	loadOutfitsAhead,
	parseOutfitItems,
	type Outfit,
	type OutfitItem,
} from "@/features/avatar/outfits"
import type { Look } from "@/features/avatar/outfitRender"
import { addProfileMenuItem } from "@/features/profile/profileMenu"
import { loggedInUserPromise } from "@/runtime/user"
import { find, req } from "@/dom/query"
import { on } from "@/dom/events"
import type { UserId } from "@/api/ids"

const loadRenderer = () => import("@/features/avatar/outfitRender")

/** What a card opens: the look in 3D and its items. */
interface Shown {
	outfit: Outfit
	look: Look
	items: () => Promise<OutfitItem[] | null>
	empty: string
}

const savedOutfit = (outfit: Outfit): Shown => ({
	outfit,
	look: { type: "Outfit", id: outfit.id },
	items: () => getOutfitItems(outfit.id),
	empty: "This outfit has no items.",
})

const wornNow = (userId: UserId): Shown => {
	let worn: Promise<OutfitItem[] | null> | null = null

	return {
		outfit: { id: userId, name: "Current avatar" },
		look: { type: "Player", id: userId },
		items: () => {
			if (!worn) {
				const asked = avatarOf(userId).then((json) => json && parseOutfitItems(json))
				worn = asked
				void asked.then((found) => found || (worn = null))
			}

			return worn
		},
		empty: "They aren't wearing any items.",
	}
}

/** Roblox gives item files only to someone signed in, so nothing can be built while signed out. */
const canRender = async () => (await loggedInUserPromise) > 0

/** Leaving the page cuts a load short, which only matters once it is used. */
const preloadRenderer = () =>
	void canRender().then((signedIn) => (signedIn ? loadRenderer().catch(() => null) : null))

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

const prepare = async (look: Look) => {
	if (await canRender()) {
		const { prepareStage } = await loadRenderer()
		await prepareStage(look)
	}
}

const REST = 100

/** When the pointer stays on the element rather than passing over it. */
const onRest = (element: HTMLElement, run: () => void) => {
	let timer: ReturnType<typeof setTimeout> | undefined
	const cancel = () => clearTimeout(timer)

	on(element, "pointerenter", () => {
		cancel()
		timer = setTimeout(run, REST)
	})
	on(element, "pointerleave", cancel)
	// Opening the outfit takes the card off the page, which fires no pointerleave.
	on(element, "click", cancel)
}

const startStage = async (stage: Stage, look: Look, signal: AbortSignal) => {
	if (!(await canRender())) {
		stage.setState("failed", "Sign in to see outfits in 3D")
		return
	}

	const shown = await loadRenderer()
		.then(({ showOutfitStage }) =>
			showOutfitStage(stage.element, look, signal, () =>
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
	{ outfit, look, items: loadItems, empty }: Shown,
	card: HTMLElement,
	home: HTMLElement,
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
		body.replaceChildren(home)
		body.scrollTop = scroll
		req(card, "button").focus({ preventScroll: true })
	})

	const stage = outfitStage(outfit, find(card, ".btr-outfit-thumb img")?.src || null)
	const items = html`<div class="flex flex-col gap-medium"></div>`
	items.append(dialogMessage("Loading items…"))
	body.replaceChildren(stage.element, items)
	body.scrollTop = 0
	stage.element.focus({ preventScroll: true })

	void startStage(stage, look, view.signal)

	const found = await loadItems()

	// Back may have been pressed while it loaded.
	if (view.signal.aborted) {
		return
	}

	items.replaceChildren(
		...(!found
			? [dialogMessage("Couldn't load this outfit's items. Try again later.")]
			: found.length
				? groupedItems(found)
				: [dialogMessage(empty)]),
	)
}

const loadAhead = async (userId: UserId) => {
	void users.get(userId)
	preloadRenderer()

	for (const { id } of await loadOutfitsAhead(userId)) {
		void lookUpThumb("Outfit", id)
	}
}

const openOutfits = async (userId: UserId) => {
	let title = "Outfits"
	const dialog = openOutfitDialog(title)
	dialog.body.append(dialogMessage("Loading outfits…"))

	void users.get(userId).then((user) => {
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

	const addCard = (card: HTMLElement, shown: Shown, home: HTMLElement) => {
		const opener = req(card, "button")
		on(opener, "click", () => void showOutfit(dialog, shown, card, home, () => title))
		// On its way before the click that shows it.
		on(opener, "pointerenter", () => void shown.items(), { once: true })
		onRest(opener, () => void prepare(shown.look).catch(() => {}))
		list.append(card)
	}

	const add = (outfits: readonly Outfit[]) => {
		for (const outfit of outfits) {
			addCard(outfitCard(outfit, rebuild(outfit)), savedOutfit(outfit), list)
		}

		if (outfits.length && !list.isConnected && !dialog.body.dataset["btrShowing"]) {
			dialog.body.replaceChildren(list)
			preloadRenderer()
		}
	}

	const outfits = await getOutfits(userId, add)

	if (!outfits && list.childElementCount) {
		const rest = html`<li></li>`
		rest.append(dialogMessage("Couldn't load the rest. Try again later."))
		list.append(rest)
	} else if (!outfits) {
		dialog.body.replaceChildren(dialogMessage("Couldn't load outfits. Try again later."))
	} else if (!list.childElementCount) {
		// Roblox lists no outfits for someone whose inventory is private, but still shows what they wear.
		const hidden = (await canViewInventory(userId)) === false
		const shown = wornNow(userId)
		const home = html`<div class="flex flex-col gap-medium"></div>`
		home.append(
			dialogMessage(
				hidden
					? "Their inventory is private, so only what they're wearing now is shown."
					: "No saved outfits, so only what they're wearing now is shown.",
			),
			list,
		)
		addCard(outfitCard(shown.outfit, undefined, "Avatar"), shown, home)
		dialog.body.replaceChildren(home)
		preloadRenderer()
	}
}

export const addOutfitsViewer = (userId: UserId, signal: AbortSignal): void => {
	addProfileMenuItem(
		userId,
		{
			key: "outfits",
			label: () => "View outfits",
			run: () => void openOutfits(userId),
			onPoint: () => void loadAhead(userId),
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
