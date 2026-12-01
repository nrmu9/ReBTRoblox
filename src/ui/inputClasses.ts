/** Roblox Foundation's input sizes, shared by its text input, text area and dropdown. */
export type InputSize = "small" | "medium" | "large"

/** The box every Foundation input draws, its focus ring included. */
export const INPUT_BOX =
	"foundation-web-input bg-none stroke-standard radius-medium stroke-contrast-alpha focus-within:stroke-system-emphasis"

/** The field inside a text input's box, which draws nothing of its own. */
export const INPUT_FIELD =
	"width-full padding-none bg-none stroke-none outline-none content-emphasis placeholder:content-muted"

// Foundation's own size tables for TextInput and Dropdown.
export const INPUT_HEIGHTS = {
	small: "height-800",
	medium: "height-1000",
	large: "height-1200",
} as const satisfies Record<InputSize, string>

export const INPUT_TEXT = {
	small: "text-body-small placeholder:text-body-small",
	medium: "text-body-medium placeholder:text-body-medium",
	large: "text-body-large placeholder:text-body-large",
} as const satisfies Record<InputSize, string>

/** A text input's box at a size, for markup built elsewhere, as in the page world. */
export const textInputBox = (size: InputSize): string =>
	`${INPUT_BOX} flex items-center width-full ${INPUT_HEIGHTS[size]} padding-x-medium gap-x-small`

export const textInputField = (size: InputSize): string => `${INPUT_FIELD} ${INPUT_TEXT[size]}`
