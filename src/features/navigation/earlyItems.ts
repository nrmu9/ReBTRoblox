import { isRecord } from "@/platform/pageInput"
import { parseJson, recordOf } from "@/platform/settings/json"

/** Whether each shows by default, for items css/early.css hides from first paint. */
export const EARLY_HIDDEN = {
	header_robux: false,
	header_agebracket: false,
	header_notifications: true,
	sidebar_referral: false,
	sidebar_home: false,
	sidebar_trade: true,
	sidebar_plus: true,
	sidebar_shop: true,
	sidebar_giftcards: true,
	sidebar_messages: true,
	sidebar_friends: true,
}

/** The same for items we add, whose place css/early.css holds until React has hydrated the page. */
export const EARLY_ADDED = {
	header_home: true,
	sidebar_activity: false,
	sidebar_money: false,
	sidebar_blogfeed: true,
}

/** A saved state, as true/false in older versions. */
export type ElementState = boolean | { enabled?: unknown } | undefined

export const isShown = (state: ElementState, byDefault: boolean): boolean => {
	const enabled = typeof state === "boolean" ? state : state?.enabled
	return typeof enabled === "boolean" ? enabled : byDefault
}

/** navigation.elements: each item's state by name. */
export const readElementStates = recordOf((state): ElementState | null =>
	typeof state === "boolean" || isRecord(state) ? state : null,
)

/** The data-btr-early flags for navigation.elements as saved. */
export const navigationFlags = (elements: string | undefined): string[] => {
	const states = parseJson(elements, readElementStates, {})

	return [
		...Object.entries(EARLY_HIDDEN)
			.filter(([name, byDefault]) => !isShown(states[name], byDefault))
			.map(([name]) => `hide-${name}`),
		...Object.entries(EARLY_ADDED)
			.filter(([name, byDefault]) => isShown(states[name], byDefault))
			.map(([name]) => `hold-${name}`),
	]
}
