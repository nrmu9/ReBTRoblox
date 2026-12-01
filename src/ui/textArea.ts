import { html } from "@/dom/html"
import { INPUT_BOX, INPUT_TEXT, type InputSize } from "@/ui/inputClasses"
import type { BtrClass } from "@/ui/types"

export interface TextAreaOptions {
	label: string
	placeholder?: string
	value?: string
	size?: InputSize
	rows?: number
	maxLength?: number
	className?: BtrClass
}

/** Roblox Foundation's text area. */
export const textArea = (options: TextAreaOptions): HTMLTextAreaElement => {
	const element = html<HTMLTextAreaElement>`<textarea
		class="foundation-web-text-area ${INPUT_BOX} outline-none content-emphasis placeholder:content-muted ${
			INPUT_TEXT[options.size ?? "medium"]
		} padding-x-medium padding-y-small width-full"
		aria-label="${options.label}"
		placeholder="${options.placeholder ?? ""}"
		rows="${options.rows ?? 4}"
	></textarea>`

	element.value = options.value ?? ""

	if (options.maxLength) {
		element.maxLength = options.maxLength
	}

	if (options.className) {
		element.classList.add(options.className)
	}

	return element
}
