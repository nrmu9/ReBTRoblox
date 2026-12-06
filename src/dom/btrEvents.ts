import { isSettingsPage, type SettingsPageName } from "@/features/settingsPanel/pageNames"

/** Custom DOM events the content script sends itself on document, by name, with their detail. */
export interface BtrEvents {
	/** Opens the settings panel, on this page or the general one. */
	"btr-open-settings": SettingsPageName | undefined
	/** The settings panel closed. */
	"btr-settings-closed": undefined
}

export type BtrEventName = keyof BtrEvents

// Page scripts can send these too, so every detail is checked; null drops the event.
const PARSE: { [K in BtrEventName]: (detail: unknown) => BtrEvents[K] | null } = {
	"btr-open-settings": (detail) => (isSettingsPage(detail) ? detail : undefined),
	"btr-settings-closed": () => undefined,
}

type DetailArgs<K extends BtrEventName> = undefined extends BtrEvents[K]
	? [detail?: BtrEvents[K]]
	: [detail: BtrEvents[K]]

export const emit = <K extends BtrEventName>(type: K, ...[detail]: DetailArgs<K>): void => {
	document.dispatchEvent(new CustomEvent(type, { detail }))
}

export const listen = <K extends BtrEventName>(
	type: K,
	fn: (detail: BtrEvents[K]) => void,
	options: { signal?: AbortSignal } = {},
): void => {
	document.addEventListener(
		type,
		(event) => {
			const detail = PARSE[type]((event as CustomEvent<unknown>).detail)

			if (detail !== null) {
				fn(detail)
			}
		},
		options,
	)
}
