import { html } from "@/dom/html"
import { on } from "@/dom/events"
import { button } from "@/ui/button"
import { chip } from "@/ui/chip"
import { dialog } from "@/ui/dialog"
import { textInput } from "@/ui/input"
import { closeMenu, menu, menuItem } from "@/ui/menu"
import {
	addLabel,
	COLOR_NAMES,
	isFull,
	LABEL_COLORS,
	labelNameProblem,
	MAX_LABEL_NAME,
	MAX_LABELLED,
	MAX_LABELS,
	setPersonLabel,
	type LabelColor,
} from "@/features/profile/labelBook"
import { onLabelsChange, personLabels, readLabels, writeLabels } from "@/features/profile/labels"
import { formatNumber } from "@/util"
import { labelChip, labelDot, setChipText } from "@/features/profile/labelChips"

/** A radio group of the palette's colours. */
export const colorPicker = (initial: LabelColor, onPick: (color: LabelColor) => void) => {
	let current = initial
	const group = html`<div class="btr-label-colors" role="radiogroup" aria-label="Color"></div>`

	const swatches = LABEL_COLORS.map((color) => {
		const swatch = html<HTMLButtonElement>`<button
			type="button"
			role="radio"
			class="btr-label-swatch btr-label-${color}"
			aria-label="${COLOR_NAMES[color]}"
			title="${COLOR_NAMES[color]}"
		></button>`
		on(swatch, "click", () => pick(color))
		return swatch
	})

	const pick = (color: LabelColor) => {
		current = color
		swatches.forEach((swatch, index) => {
			const on = LABEL_COLORS[index] === color
			swatch.setAttribute("aria-checked", String(on))
			swatch.tabIndex = on ? 0 : -1
		})
		onPick(color)
	}

	// Arrow keys move along the swatches, as in any radio group.
	on(group, "keydown", (event: KeyboardEvent) => {
		const step =
			event.key === "ArrowRight" || event.key === "ArrowDown"
				? 1
				: event.key === "ArrowLeft" || event.key === "ArrowUp"
					? -1
					: 0

		if (step) {
			event.preventDefault()
			const index = (LABEL_COLORS.indexOf(current) + step + LABEL_COLORS.length) % LABEL_COLORS.length
			pick(LABEL_COLORS[index] ?? "gray")
			swatches[index]?.focus()
		}
	})

	group.append(...swatches)
	pick(initial)
	return { element: group, value: () => current, set: pick }
}

/** The next colour no label has yet, so new labels tell apart without picking. */
const unusedColor = (): LabelColor => {
	const used = new Set(readLabels().labels.map((label) => label.color))
	return LABEL_COLORS.find((color) => color !== "gray" && !used.has(color)) ?? "blue"
}

/** Name, colour and a preview, for making a label; calls `onAdd` with its id. */
const newLabelForm = (onAdd: (id: number) => void) => {
	const name = textInput({
		label: "Label name",
		placeholder: "Family, School, Trading…",
		size: "medium",
		maxLength: MAX_LABEL_NAME,
		className: "btr-label-name-input",
	})
	const preview = labelChip({ id: 0, name: "", color: "gray" })
	const problem = html`<span
		class="text-body-small content-system-alert btr-label-problem"
		role="alert"
	></span>`

	const picker = colorPicker(unusedColor(), (color) => {
		preview.className = `btr-label-chip btr-label-${color}`
	})

	const showPreview = () => {
		setChipText(preview, name.input.value.trim() || "Preview")
		problem.textContent = ""
	}

	const add = () => {
		const book = readLabels()
		const issue =
			book.labels.length >= MAX_LABELS
				? `You can have up to ${MAX_LABELS} labels`
				: labelNameProblem(book, name.input.value)

		if (issue) {
			problem.textContent = issue
			name.input.focus()
			return
		}

		let id = 0
		writeLabels((current) => {
			const made = addLabel(current, name.input.value, picker.value())
			id = made?.id ?? 0
			return made?.book ?? current
		})

		if (id) {
			name.input.value = ""
			picker.set(unusedColor())
			showPreview()
			onAdd(id)
		}
	}

	on(name.input, "input", showPreview)
	on(name.input, "keydown", (event: KeyboardEvent) => {
		if (event.key === "Enter") {
			event.preventDefault()
			add()
		}
	})

	const nameRow = html`<div class="flex items-center gap-small"></div>`
	nameRow.append(name.element, button({ label: "Add", size: "medium", onClick: add }))
	const colorRow = html`<div class="flex flex-wrap items-center gap-medium"></div>`
	colorRow.append(picker.element, preview)

	const element = html`<div class="btr-label-form flex flex-col gap-small"></div>`
	element.append(nameRow, colorRow, problem)
	showPreview()

	return { element, input: name.input }
}

/** Picks which labels someone has, and makes new ones. */
export const openLabelsDialog = (userId: number, name: string, options: { create?: boolean } = {}): void => {
	const list = html`<div class="btr-label-choices flex flex-wrap gap-small" role="group"></div>`
	const empty = html`<p class="text-body-medium content-muted margin-none">
		You have no labels yet. Make one below.
	</p>`
	const full = html`<p class="text-body-medium content-system-alert margin-none" hidden>
		You can label up to ${formatNumber(MAX_LABELLED)} people. Take labels off someone first.
	</p>`
	const lifetime = new AbortController()

	const render = () => {
		const book = readLabels()
		const mine = new Set(personLabels(userId).map((label) => label.id))
		const blocked = isFull(book, userId)

		empty.hidden = book.labels.length > 0
		full.hidden = !blocked

		list.replaceChildren(
			...book.labels.map((label) => {
				const choice = chip({
					label: label.name,
					leading: labelDot(label.color),
					pressed: mine.has(label.id),
					className: "btr-label-choice",
					onClick: () => {
						writeLabels((current) =>
							setPersonLabel(current, userId, label.id, !mine.has(label.id)),
						)
					},
				})
				choice.disabled = blocked && !mine.has(label.id)
				return choice
			}),
		)
	}

	const form = newLabelForm((id) => {
		writeLabels((current) => setPersonLabel(current, userId, id, true))
	})

	const shown = dialog({
		title: `Labels for ${name}`,
		body: [
			html`<p class="text-body-medium content-muted margin-none">
				Only you see these. They go with your settings when you sync or back up.
			</p>`,
			list,
			empty,
			full,
			html`<h3 class="text-title-medium margin-none">New label</h3>`,
			form.element,
		],
		actions: [button({ label: "Done", variant: "emphasis", onClick: () => void shown.close() })],
		bottom: "large",
		size: "medium",
		className: "btr-label-dialog",
		overlayClass: "btr-label-overlay",
		...(options.create ? { initialFocus: form.input } : {}),
		onClose: () => lifetime.abort(),
	})

	const stop = onLabelsChange(render)
	lifetime.signal.addEventListener("abort", stop)
	render()
}

/** A menu of the labels under `anchor`, ticked where `userId` has them; each pick toggles one. */
export const openLabelMenu = (anchor: HTMLElement, userId: number, name: () => string): void => {
	const book = readLabels()
	const mine = new Set(personLabels(userId).map((label) => label.id))
	const blocked = isFull(book, userId)

	const pick = (run: () => void) => (event: MouseEvent) => {
		event.preventDefault()
		event.stopPropagation()
		closeMenu()
		run()
	}

	const items = book.labels.map((label) => {
		const item = menuItem({
			label: label.name,
			role: "menuitemcheckbox",
			className: "btr-label-menu-item",
			onSelect: pick(() =>
				writeLabels((current) => setPersonLabel(current, userId, label.id, !mine.has(label.id))),
			),
		})

		item.setAttribute("aria-checked", String(mine.has(label.id)))
		item.disabled = blocked && !mine.has(label.id)
		item.firstElementChild?.after(labelDot(label.color))
		item.append(html`<span class="btr-glyph btr-glyph-check" aria-hidden="true"></span>`)
		return item
	})

	const create = menuItem({
		label: book.labels.length ? "New label…" : "Make a label…",
		className: "btr-label-menu-item",
		onSelect: pick(() => openLabelsDialog(userId, name(), { create: true })),
	})
	create.firstElementChild?.after(html`<span class="btr-glyph btr-glyph-plus" aria-hidden="true"></span>`)

	menu(anchor, [...items, create], { label: "Labels", className: "btr-label-menu" })
}
