/** What a keydown needs to say for "/" to jump to search. */
export interface SlashKeyEvent {
	readonly key: string
	readonly ctrlKey: boolean
	readonly altKey: boolean
	readonly metaKey: boolean
	readonly isComposing: boolean
	readonly defaultPrevented: boolean
}

/** Where the key was pressed. */
export interface SlashKeyPlace {
	/** Typing in an input, textarea, select or contenteditable. */
	readonly typing: boolean
	/** A dialog or modal is open. */
	readonly dialogOpen: boolean
}

// Shift is allowed: on many layouts, such as German or French, "/" itself needs it.
export const isSlashShortcut = (ev: SlashKeyEvent, place: SlashKeyPlace): boolean =>
	ev.key === "/" &&
	!ev.ctrlKey &&
	!ev.altKey &&
	!ev.metaKey &&
	!ev.isComposing &&
	!ev.defaultPrevented &&
	!place.typing &&
	!place.dialogOpen
