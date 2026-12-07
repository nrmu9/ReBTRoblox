import { LIST_NAME_LENGTH, cleanListName } from "@/features/bookmarks/list"
import { button } from "@/ui/button"
import { dialog } from "@/ui/dialog"
import { textInput } from "@/ui/input"
import { on } from "@/dom/events"

export interface NameDialogOptions {
	title: string
	value?: string
	confirm: string
}

/** Resolves the cleaned name, or null when cancelled. */
export const askListName = (options: NameDialogOptions): Promise<string | null> =>
	new Promise((resolve) => {
		let answer: string | null = null

		const { element, input } = textInput({
			label: "List name",
			placeholder: "List name",
			value: options.value ?? "",
			maxLength: LIST_NAME_LENGTH,
		})

		const cancel = button({ label: "Cancel", fill: true })
		const save = button({ label: options.confirm, variant: "emphasis", fill: true })

		const update = () => {
			save.disabled = !cleanListName(input.value)
		}

		const submit = () => {
			if (!save.disabled) {
				answer = cleanListName(input.value)
				void shown.close()
			}
		}

		on(input, "input", update)
		on(input, "keydown", (ev: KeyboardEvent) => {
			if (ev.key === "Enter") {
				ev.preventDefault()
				submit()
			}
		})
		on(cancel, "click", () => void shown.close())
		on(save, "click", submit)

		const shown = dialog({
			title: options.title,
			body: [element],
			actions: [cancel, save],
			size: "small",
			className: "btr-bookmark-name-dialog",
			overlayClass: "btr-bookmark-name-overlay",
			closeButton: false,
			gap: "small",
			bottom: "large",
			initialFocus: input,
			onClose: () => resolve(answer),
		})

		update()
		input.select()
	})
