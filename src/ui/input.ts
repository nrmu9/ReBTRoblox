import { html } from "@/dom/html"
import { req } from "@/dom/query"
import { textInputBox, textInputField, type InputSize } from "@/ui/inputClasses"
import { iconClass, type BtrClass, type Icon } from "@/ui/types"

export interface TextInputOptions {
	/** Read out as its name. */
	label: string
	placeholder?: string
	value?: string
	size?: InputSize
	/** Sits before the text, like the magnifying glass in Roblox's search boxes. */
	icon?: Icon
	inputMode?: "text" | "numeric"
	maxLength?: number
	className?: BtrClass
}

export interface TextInput {
	/** The box to place. It fills its parent's width. */
	element: HTMLElement
	input: HTMLInputElement
}

/** Roblox Foundation's text input. */
export const textInput = (options: TextInputOptions): TextInput => {
	const size = options.size ?? "medium"
	const element = html`<div class="${textInputBox(size)}">
		<input
			type="text"
			class="${textInputField(size)}"
			style="appearance: none"
			aria-label="${options.label}"
			placeholder="${options.placeholder ?? ""}"
			inputmode="${options.inputMode ?? "text"}"
			autocomplete="off"
			spellcheck="false"
		/>
	</div>`

	const input = req<HTMLInputElement>(element, "input")
	input.value = options.value ?? ""

	if (options.maxLength) {
		input.maxLength = options.maxLength
	}

	if (options.icon) {
		// Foundation sizes the icon with the input.
		input.before(
			html`<span
				aria-hidden="true"
				class="grow-0 shrink-0 basis-auto ${iconClass(options.icon, size)} content-emphasis"
			></span>`,
		)
	}

	if (options.className) {
		element.classList.add(options.className)
	}

	return { element, input }
}
