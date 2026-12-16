import { SETTINGS } from "@/platform/settings"
import { applyRowOrder } from "@/features/home/homeOrder"

export const CARD_BUTTONS = ["play", "servers", "bookmark", "hide"] as const
export type CardButton = (typeof CARD_BUTTONS)[number]

export const CARD_BUTTON_NAMES: Readonly<Record<CardButton, string>> = {
	play: "Play",
	servers: "Private servers",
	bookmark: "Bookmark",
	hide: "Hide game",
}

export const orderButtons = (order: readonly string[]): CardButton[] =>
	applyRowOrder([...CARD_BUTTONS], (button) => button, order)

/** The buttons whose own feature is on, in the chosen order. */
export const availableButtons = (): CardButton[] =>
	orderButtons(SETTINGS.get("general.quickPlayOrder")).filter(
		(button) =>
			(button !== "bookmark" || SETTINGS.get("general.bookmarks")) &&
			(button !== "hide" || SETTINGS.get("general.hiding")),
	)

// Private servers had a switch before the others did.
export const isButtonShown = (button: CardButton): boolean =>
	button === "servers"
		? SETTINGS.get("general.quickPlayServers")
		: !SETTINGS.get("general.quickPlayHidden").includes(button)

export const setButtonShown = (button: CardButton, shown: boolean): void => {
	if (button === "servers") {
		SETTINGS.set("general.quickPlayServers", shown)
		return
	}

	const others = SETTINGS.get("general.quickPlayHidden").filter((name) => name !== button)
	SETTINGS.set("general.quickPlayHidden", shown ? others : [...others, button])
}

export const onCardButtonsChange = (fn: () => void): void => {
	for (const path of [
		"general.quickPlayOrder",
		"general.quickPlayHidden",
		"general.quickPlayServers",
		"general.bookmarks",
		"general.hiding",
	] as const) {
		SETTINGS.onChange(path, fn)
	}
}
