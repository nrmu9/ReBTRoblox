import { html } from "@/dom/html"
import { on } from "@/dom/events"
import { onEscape } from "@/ui/layers"
import { req } from "@/dom/query"
import { selectValue } from "@/dom/select"
import { SETTINGS } from "@/platform/settings"
import { confirmClick } from "@/features/settingsPanel/rows"
import type { OpenSettingsModal } from "@/features/settingsPanel/state"
import {
	addLabel,
	COLOR_NAMES,
	deleteLabel,
	editLabel,
	LABEL_COLORS,
	labelCounts,
	labelNameProblem,
	MAX_LABEL_NAME,
	MAX_LABELS,
	type FriendLabel,
	type LabelColor,
} from "@/features/profile/labelBook"
import { readLabels, writeLabels } from "@/features/profile/labels"
import { labelChip } from "@/features/profile/labelChips"
import { formatNumber, must } from "@/util"

export const friendLabelsRows = () => [
	html`<p class="btr-exp-intro">
		Give these to people from the ... menu on their profile or the tag on their friend card. Deleting a
		label takes it off everyone.
	</p>`,
	html`<div
		class="btr-setting-card btr-labels-card"
		data-search="friend labels tags colors rename delete"
	></div>`,
]

const colorSelect = (color: LabelColor, label: string) => {
	const holder = html`<span class="btr-select"><select aria-label="${label}"></select></span>`
	const select = req(holder, "select")

	for (const option of LABEL_COLORS) {
		select.append(html<HTMLOptionElement>`<option value="${option}">${COLOR_NAMES[option]}</option>`)
	}

	select.value = color
	return { holder, select, value: () => selectValue(select, LABEL_COLORS, color) }
}

const peopleText = (count: number) => `${formatNumber(count)} ${count === 1 ? "person" : "people"}`

export const setupFriendLabels = (modal: OpenSettingsModal) => {
	const page = must(modal.contentDivs["profile"], "profile page")
	const card = req(page, ".btr-labels-card")
	const upgrade = (select: HTMLSelectElement) => modal["upgradeSelect"]?.(select)

	const labelRow = (label: FriendLabel, count: number) => {
		const row = html`<div class="btr-setting-row btr-label-row">
			<div class="btr-setting-text">
				<span class="btr-setting-label"></span>
				<span class="btr-setting-desc">${peopleText(count)}</span>
			</div>
			<button type="button" class="btr-settings-button btr-label-rename">Rename</button>
			<button type="button" class="btr-settings-button btr-settings-button-alert btr-label-delete">
				Delete
			</button>
		</div>`

		const name = req(row, ".btr-setting-label")
		name.append(labelChip(label))

		const color = colorSelect(label.color, `Color of ${label.name}`)
		req(row, ".btr-setting-text").after(color.holder)
		on(color.select, "change", () =>
			writeLabels((book) => editLabel(book, label.id, { color: color.value() })),
		)

		on(req(row, ".btr-label-rename"), "click", () => {
			const input = html<HTMLInputElement>`<input
				class="btr-exp-input btr-label-name"
				type="text"
				spellcheck="false"
				autocomplete="off"
				aria-label="Name of ${label.name}"
			/>`
			input.maxLength = MAX_LABEL_NAME
			input.value = label.name
			name.replaceChildren(input)
			input.focus()
			input.select()

			let done = false
			const finish = (save: boolean) => {
				if (done) {
					return
				}

				done = true
				stopEscape()
				const problem = save ? labelNameProblem(readLabels(), input.value, label.id) : null

				if (save && !problem && input.value.trim() !== label.name) {
					writeLabels((book) => editLabel(book, label.id, { name: input.value }))
				} else {
					name.replaceChildren(labelChip(label))
				}
			}

			// On the shared stack, or the panel would take Escape and close.
			const stopEscape = onEscape(() => finish(false))

			on(input, "keydown", (event: KeyboardEvent) => {
				if (event.key === "Enter") {
					event.preventDefault()
					event.stopPropagation()
					finish(true)
				}
			})
			on(input, "blur", () => finish(true))
		})

		confirmClick(req(row, "button.btr-label-delete"), () =>
			writeLabels((book) => deleteLabel(book, label.id)),
		)

		return { row, select: color.select }
	}

	const newRow = () => {
		const book = readLabels()
		const row = html`<div class="btr-setting-row btr-label-row">
			<div class="btr-setting-text">
				<input
					class="btr-exp-input btr-label-name"
					type="text"
					spellcheck="false"
					autocomplete="off"
					placeholder="New label"
					aria-label="New label's name"
				/>
				<span class="btr-setting-desc btr-label-new-text"></span>
			</div>
			<button type="button" class="btr-settings-button btr-label-add">Add</button>
		</div>`

		const input = req(row, "input")
		const text = req(row, ".btr-label-new-text")
		input.maxLength = MAX_LABEL_NAME

		const used = new Set(book.labels.map((label) => label.color))
		const color = colorSelect(
			LABEL_COLORS.find((each) => each !== "gray" && !used.has(each)) ?? "blue",
			"New label's color",
		)
		req(row, ".btr-setting-text").after(color.holder)

		const full = book.labels.length >= MAX_LABELS
		input.disabled = full
		req(row, "button.btr-label-add").disabled = full
		text.textContent = full ? `You can have up to ${MAX_LABELS} labels` : ""
		text.hidden = !full

		const add = () => {
			const problem = labelNameProblem(readLabels(), input.value)

			if (problem) {
				text.textContent = problem
				text.hidden = false
				input.focus()
				return
			}

			writeLabels((current) => addLabel(current, input.value, color.value())?.book ?? current)
		}

		on(req(row, ".btr-label-add"), "click", add)
		on(input, "keydown", (event: KeyboardEvent) => {
			if (event.key === "Enter") {
				event.preventDefault()
				add()
			}
		})

		return { row, select: color.select }
	}

	let built = false

	const render = () => {
		const book = readLabels()
		const counts = labelCounts(book)
		const rows = [...book.labels.map((label) => labelRow(label, counts.get(label.id) ?? 0)), newRow()]

		card.replaceChildren(...rows.map((made) => made.row))

		// The first build's selects are upgraded along with the rest of the panel.
		if (built) {
			rows.forEach((made) => upgrade(made.select))
		}

		built = true
	}

	SETTINGS.onChange("profile.friendLabelData", render)
	render()
}
