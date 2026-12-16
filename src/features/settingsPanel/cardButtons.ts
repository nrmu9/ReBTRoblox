import { html } from "@/dom/html"
import { on } from "@/dom/events"
import { find, req } from "@/dom/query"
import { SETTINGS } from "@/platform/settings"
import {
	availableButtons,
	CARD_BUTTON_NAMES,
	isButtonShown,
	onCardButtonsChange,
	setButtonShown,
} from "@/features/quickPlay/buttons"
import { eyeButton, gripIcon, sortable } from "@/features/settingsPanel/navigation"
import type { OpenSettingsModal } from "@/features/settingsPanel/state"

/** A placeholder, replaced by addCardButtons. */
export const cardButtonsRow = () => html`<div class="btr-settings-card-buttons"></div>`

export const addCardButtons = (modal: OpenSettingsModal) => {
	const card = html`<div class="btr-setting-card">
		<div
			class="btr-setting-row"
			data-search="game card buttons play private servers bookmark hide order move"
		>
			<div class="btr-setting-text">
				<span class="btr-setting-label">Game Card Buttons</span>
				<span class="btr-setting-desc">
					Drag the buttons into the order you want and click the eye to show or hide one. When a
					card is too small for all of them, the last ones are left out
				</span>
			</div>
		</div>
		<ol class="btr-nav-list"></ol>
	</div>`
	req(modal.settingsDiv, ".btr-settings-card-buttons").replaceWith(card)

	const head = req(card, ".btr-setting-row")
	const list = req(card, ".btr-nav-list")
	// Saving redraws the list, so the moved row's handle gets the focus back.
	let focusKey: string | null = null

	const render = () => {
		find(head, ".btr-nav-reset")?.remove()

		if (SETTINGS.get("general.quickPlayOrder").length) {
			const reset = html<HTMLButtonElement>`<button type="button" class="btr-nav-reset">
				Reset order
			</button>`
			on(reset, "click", () => SETTINGS.reset("general.quickPlayOrder"))
			head.append(reset)
		}

		list.replaceChildren(
			...availableButtons().map((button) => {
				const name = CARD_BUTTON_NAMES[button]
				const shown = isButtonShown(button)
				const item = html`<li class="btr-nav-item">
					<button type="button" class="btr-nav-grip"></button>
					<div class="btr-nav-text"><span class="btr-nav-name">${name}</span></div>
				</li>`

				item.dataset["key"] = button
				item.classList.toggle("btr-nav-item-off", !shown)

				const grip = req(item, "button.btr-nav-grip")
				grip.append(gripIcon())
				grip.setAttribute("aria-label", `Move ${name}: drag, or use the up and down arrow keys`)
				grip.title = "Drag to move"

				item.append(eyeButton(name, shown, () => setButtonShown(button, !shown)))
				return item
			}),
		)

		if (focusKey) {
			find(list, `.btr-nav-item[data-key="${focusKey}"] .btr-nav-grip`)?.focus()
			focusKey = null
		}
	}

	sortable(
		list,
		(keys) => SETTINGS.set("general.quickPlayOrder", keys),
		(key) => (focusKey = key),
	)

	onCardButtonsChange(render)
	render()
}
