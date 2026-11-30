import { defineFeature } from "@/runtime/define"
import { isId } from "@/platform/pageInput"
import { watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { dialogMessage, openOutfitDialog, outfitCard, outfitGrid } from "@/features/avatar/outfitDialog"
import { getOutfits, type AvatarLook, type Outfit } from "@/features/avatar/outfits"
import { toast as showToast, type Toast } from "@/ui/toast"
import { stateLayer } from "@/ui/stateLayer"
import { putOnLook, readCurrentLook, readOutfitLook, type WearResult } from "@/features/avatar/wearOutfit"
import { loggedInUserPromise } from "@/runtime/user"
import { req } from "@/dom/query"
import { on } from "@/dom/events"

let busy = false

const failureText = (result: Extract<WearResult, { ok: false }>, failed: string) =>
	result.reason === "challenge"
		? "Roblox asked to check it's you. Use the avatar editor for this one."
		: result.reason === "limited"
			? "Too many changes at once. Try again in a minute."
			: failed

const undo = async (toast: Toast, previous: AvatarLook, outfitLook: AvatarLook) => {
	if (busy) {
		return
	}

	busy = true
	toast.update("Putting your avatar back…")
	const result = await putOnLook(previous, outfitLook)
	busy = false

	toast.update(
		result.ok
			? "Your avatar is back the way it was"
			: failureText(result, "Couldn't undo the change. Try again."),
	)
}

const wear = async (outfit: Outfit) => {
	if (busy) {
		return
	}

	busy = true
	const toast = showToast({ text: `Changing into ${outfit.name}…` })

	// Read before writing, so Undo has the avatar as it was.
	const [previous, look] = await Promise.all([readCurrentLook(), readOutfitLook(outfit.id)])

	if (!previous || !look) {
		busy = false
		toast.update(`Couldn't load ${outfit.name}. Try again.`)
		return
	}

	const result = await putOnLook(look, previous)
	busy = false

	if (!result.ok) {
		// Part of it may have gone through, which Undo takes back.
		toast.update(
			failureText(result, "Couldn't change your outfit. Try again."),
			result.applied ? { label: "Undo", run: () => void undo(toast, previous, look) } : undefined,
		)
		return
	}

	const note = result.refused ? ` (${result.refused} items couldn't be worn)` : ""
	toast.update(`Now wearing ${outfit.name}${note}`, {
		label: "Undo",
		run: () => void undo(toast, previous, look),
	})
}

const openPicker = async (userId: number) => {
	const dialog = openOutfitDialog("Your outfits")
	dialog.body.append(dialogMessage("Loading your outfits…"))

	const outfits = await getOutfits(userId)
	dialog.body.replaceChildren()

	if (!outfits) {
		dialog.body.append(dialogMessage("Couldn't load your outfits. Try again later."))
		return
	}

	if (!outfits.length) {
		dialog.body.append(dialogMessage("You have no saved outfits. Make one in the avatar editor."))
		return
	}

	const grid = outfitGrid()

	for (const outfit of outfits) {
		const card = outfitCard(outfit)
		on(req(card, "button"), "click", () => {
			dialog.close()
			void wear(outfit)
		})
		grid.append(card)
	}

	dialog.body.append(
		html`<p class="text-body-small content-muted margin-none">
			Pick one to wear it now. You can undo it after.
		</p>`,
		grid,
	)
}

// Beside Play, so a different outfit is one click away before joining.
export const addQuickOutfits = (userId: number, signal: AbortSignal): void => {
	const button = html<HTMLButtonElement>`<button
		type="button"
		class="foundation-web-icon-button relative clip group/interactable focus-visible:outline-focus cursor-pointer flex items-center justify-center padding-none stroke-none select-none radius-medium bg-action-standard content-action-standard btr-play-outfits"
		title="Wear one of your outfits"
		aria-label="Wear one of your outfits"
		aria-haspopup="dialog"
	>
		<span class="icon icon-regular-person-standing size-600" aria-hidden="true"></span>
	</button>`

	button.prepend(stateLayer())
	on(button, "click", () => void openPicker(userId))

	// Roblox can redraw the button row, which takes the button with it.
	watch(
		`#game-details-play-button-container [data-testid="play-button"]`,
		(play) => {
			const container = play.parentElement

			if (container && !container.contains(button)) {
				container.append(button)
			}
		},
		{ signal },
	)

	signal.addEventListener("abort", () => button.remove(), { once: true })
}

export const quickOutfitsFeature = defineFeature({
	id: "quickOutfits",
	settings: "avatar.quickOutfits",
	pages: "gamedetails",
	async run({ signal }) {
		const userId = await loggedInUserPromise

		if (isId(userId) && !signal.aborted) {
			addQuickOutfits(userId, signal)
		}
	},
})
