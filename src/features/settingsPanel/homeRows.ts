import { html } from "@/dom/html"
import { SETTINGS } from "@/platform/settings"
import { makeRow, makeSwitch, type Rows } from "@/features/settingsPanel/rows"
import type { OpenSettingsModal } from "@/features/settingsPanel/state"
import { HOME_ROWS_KEY, HOME_SECTIONS_KEY, sectionLabel } from "@/features/home/rowKeys"
import { btrLocalStorage } from "@/platform/localStorage"
import { applyRowOrder, parseRowOrder } from "@/features/home/homeOrder"
import { withBookmarkRows } from "@/features/bookmarks/rowKeys"
import { getBookmarkLists, onBookmarksChange } from "@/features/bookmarks/store"
import { eyeButton, gripIcon, sortable } from "@/features/settingsPanel/navigation"
import { on } from "@/dom/events"
import { req, find } from "@/dom/query"

/** Placeholders, replaced by addHomeSections and addHomeRows. */
export const homeSectionsRow = () => html`<div class="btr-settings-home-sections"></div>`
export const homeRowsRow = () => html`<div class="btr-settings-home-rows"></div>`

export const addHomeRows = (modal: OpenSettingsModal) => {
	const placeholder = req(modal.settingsDiv, ".btr-settings-home-rows")
	const card = html`<div class="btr-setting-card btr-home-rows">
		<div class="btr-setting-row">
			<div class="btr-setting-text">
				<span class="btr-setting-desc"></span>
			</div>
		</div>
		<ol class="btr-nav-list"></ol>
	</div>`
	placeholder.replaceWith(card)

	const head = req(card, ".btr-setting-row")
	const list = req(card, ".btr-nav-list")
	const known =
		btrLocalStorage.getItem<Record<string, { title: string; subtitle: unknown }>>(HOME_ROWS_KEY) ?? {}

	const getHidden = (): string[] => {
		try {
			const list = JSON.parse(SETTINGS.get("home.hiddenRows") || "[]")
			return Array.isArray(list) ? list.map(String) : []
		} catch {
			return []
		}
	}

	const setHidden = (id: string, hide: boolean) => {
		const hidden = new Set(getHidden())

		if (hide) {
			hidden.add(id)
		} else {
			hidden.delete(id)
		}

		SETTINGS.set("home.hiddenRows", hidden.size ? JSON.stringify([...hidden]) : "")
	}

	// Saving redraws the list, so the moved row's handle gets the focus back.
	let focusKey: string | null = null

	const render = () => {
		const order = parseRowOrder(SETTINGS.get("home.rowOrder"))
		const rows = applyRowOrder(
			withBookmarkRows(
				Object.entries(known),
				SETTINGS.get("general.bookmarks") ? getBookmarkLists() : [],
			),
			([id]) => id,
			order,
		)
		const hidden = getHidden()

		req(head, ".btr-setting-desc").textContent = rows.length
			? "Drag rows to reorder Home. Click the eye to show or hide a row."
			: "Open Home once and its rows show up here"
		// Search matches the rows by name through this line.
		head.dataset["search"] = `home row hide order move ${rows.map(([, row]) => row.title).join(" ")}`

		find(head, ".btr-nav-reset")?.remove()

		if (order.length) {
			const reset = html<HTMLButtonElement>`<button type="button" class="btr-nav-reset">
				Reset order
			</button>`
			on(reset, "click", () => SETTINGS.set("home.rowOrder", ""))
			head.append(reset)
		}

		list.replaceChildren(
			...rows.map(([id, row]) => {
				const shown = !hidden.includes(id)
				const item = html`<li class="btr-nav-item">
					<button type="button" class="btr-nav-grip"></button>
					<div class="btr-nav-text">
						<span class="btr-nav-name">${row.title}</span>
					</div>
				</li>`

				item.dataset["key"] = id
				item.classList.toggle("btr-nav-item-off", !shown)

				if (row.subtitle) {
					req(item, ".btr-nav-text").append(html`<span class="btr-nav-note">${row.subtitle}</span>`)
				}

				const grip = req<HTMLButtonElement>(item, ".btr-nav-grip")
				grip.append(gripIcon())
				grip.setAttribute("aria-label", `Move ${row.title}: drag, or use the up and down arrow keys`)
				grip.title = "Drag to move"

				item.append(eyeButton(row.title, shown, () => setHidden(id, shown)))
				return item
			}),
		)

		if (focusKey) {
			find<HTMLElement>(
				list,
				`.btr-nav-item[data-key="${CSS.escape(focusKey)}"] .btr-nav-grip`,
			)?.focus()
			focusKey = null
		}
	}

	sortable(
		list,
		(keys) => SETTINGS.set("home.rowOrder", JSON.stringify(keys)),
		(key) => (focusKey = key),
	)

	SETTINGS.onChange("home.rowOrder", render)
	SETTINGS.onChange("home.hiddenRows", render)
	onBookmarksChange(render)
	SETTINGS.onChange("general.bookmarks", render)
	render()
}

export const addHomeSections = (modal: OpenSettingsModal, { nextId }: Rows) => {
	const placeholder = req(modal.settingsDiv, ".btr-settings-home-sections")
	const card = html`<div class="btr-setting-card"></div>`
	placeholder.replaceWith(card)

	const known = btrLocalStorage.getItem<Record<string, { example?: string }>>(HOME_SECTIONS_KEY) ?? {}

	const getHidden = (): string[] => {
		try {
			const list = JSON.parse(SETTINGS.get("home.hiddenSections") || "[]")
			return Array.isArray(list) ? list.map(String) : []
		} catch {
			return []
		}
	}

	const sections = Object.entries(known)

	if (!sections.length) {
		card.append(
			html`<div class="btr-setting-row">
				<div class="btr-setting-text">
					<span class="btr-setting-desc">Open Home once and its sections show up here</span>
				</div>
			</div>`,
		)
	}

	for (const [key, section] of sections) {
		const inputId = nextId()
		const elem = makeRow(
			`Show ${sectionLabel(key)}`,
			key === "friends"
				? "Shows the row of friends at the top of Home"
				: section.example
					? `Like "${section.example}"`
					: null,
			inputId,
		)
		const { wrap, input } = makeSwitch(inputId)

		elem.dataset["search"] = "home section banner hide"
		elem.append(wrap)
		card.append(elem)

		on(input, "change", () => {
			const hidden = new Set(getHidden())

			if (input.checked) {
				hidden.delete(key)
			} else {
				hidden.add(key)
			}

			SETTINGS.set("home.hiddenSections", hidden.size ? JSON.stringify([...hidden]) : "")
		})

		const update = () => {
			input.checked = !getHidden().includes(key)
		}

		SETTINGS.onChange("home.hiddenSections", update)
		update()
	}
}
