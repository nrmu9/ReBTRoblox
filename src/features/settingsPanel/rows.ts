import { html } from "@/dom/html"
import { SETTINGS, type SettingPath } from "@/platform/settings"
import type { PanelEntry, Requires } from "@/features/settingsPanel/plan"
import type { OpenSettingsModal } from "@/features/settingsPanel/state"
import { req, findAll } from "@/dom/query"
import { on } from "@/dom/events"
import { must } from "@/util"
import { SECOND } from "@/util/time"

/** Runs `action` on a second click within three seconds. The first click starts a countdown. */
export const confirmClick = (button: HTMLButtonElement, action: () => void) => {
	const label = button.textContent ?? ""
	let timer: ReturnType<typeof setInterval> | null = null
	let left = 0

	const stop = () => {
		if (timer !== null) {
			clearInterval(timer)
		}
		timer = null
		button.textContent = label
		button.classList.remove("btr-settings-button-armed")
	}

	on(button, "click", () => {
		if (timer === null) {
			left = 3
			button.textContent = `Confirm (${left})`
			button.classList.add("btr-settings-button-armed")

			timer = setInterval(() => {
				if (--left > 0) {
					button.textContent = `Confirm (${left})`
				} else {
					stop()
				}
			}, SECOND)
			return
		}

		stop()
		action()
	})
}

export const makeRow = (labelText: string, descText: string | null, id?: string) => {
	const row = html`<div class="btr-setting-row">
		<label class="btr-setting-text">
			<span class="btr-setting-label">${labelText}</span>
		</label>
	</div>`

	if (id) {
		req(row, "label").setAttribute("for", id)
	}

	if (descText) {
		req(row, ".btr-setting-text").append(html`<span class="btr-setting-desc">${descText}</span>`)
	}

	return row
}

export const makeSwitch = (id: string) => {
	const wrap = html`<span class="btr-setting-switch">
		<input type="checkbox" role="switch" />
		<span class="btr-setting-switch-track" aria-hidden="true"
			><span class="btr-setting-switch-knob"></span
		></span>
	</span>`

	const input = req(wrap, "input")
	input.id = id

	return { wrap, input }
}

export const makeReset = (path: string) =>
	html<HTMLButtonElement>`<button type="button" class="btr-setting-reset" path=${path}>Reset</button>`

const followRequirement = (row: HTMLElement, control: HTMLElement, requires: Requires | null) => {
	if (!requires) {
		return
	}

	const update = () => {
		const active = !!SETTINGS.get(requires.path) !== requires.inverted
		row.classList.toggle("btr-setting-disabled", !active)
		control.toggleAttribute("disabled", !active)
	}

	SETTINGS.onChange(requires.path, update)
	update()
}

/** Indented under the setting it depends on, unless that is the page's own switch. */
const indent = (row: HTMLElement, requires: Requires | null, pageToggle: SettingPath | null) => {
	if (requires && requires.path !== pageToggle) {
		row.classList.add("btr-setting-child")
	}
}

type Entry<K extends PanelEntry["kind"]> = Extract<PanelEntry, { kind: K }>

export const createRows = () => {
	let inputCounter = 0
	const nextId = () => `btr-settings-input-${inputCounter++}`

	const buildToggle = ({ path, row: decl, requires }: Entry<"toggle">, pageToggle: SettingPath | null) => {
		const inverted = !!decl.inverted
		const mode = (decl.mode as SettingPath | undefined) ?? null

		const id = nextId()
		const row = makeRow(decl.label, decl.desc ?? null, id)
		const { wrap, input } = makeSwitch(id)

		row.dataset["path"] = path
		if (decl.search) {
			row.dataset["search"] = decl.search
		}
		row.append(makeReset(path), wrap)

		// A mode is the live half of a feature that needs a reload. One switch sets both.
		on(input, "change", () => {
			SETTINGS.setDynamic(path, input.checked !== inverted)

			if (mode) {
				SETTINGS.setDynamic(mode, input.checked ? "always" : "never")
			}
		})

		const update = () => {
			input.checked = !!SETTINGS.get(path) !== inverted && (!mode || SETTINGS.get(mode) !== "never")
		}

		SETTINGS.onChange(path, update)
		if (mode) {
			SETTINGS.onChange(mode, update)
		}
		update()

		indent(row, requires, pageToggle)
		followRequirement(row, input, requires)
		return row
	}

	const buildChoice = ({ path, row: decl, requires }: Entry<"choice">, pageToggle: SettingPath | null) => {
		const id = nextId()
		const row = makeRow(decl.label, decl.desc ?? null, id)
		const select = html<HTMLSelectElement>`<select></select>`
		select.id = id

		for (const [value, label] of decl.options) {
			select.append(html<HTMLOptionElement>`<option value="${value}">${label}</option>`)
		}

		const wrap = html`<span class="btr-select"></span>`
		wrap.append(select)

		row.dataset["path"] = path
		if (decl.search) {
			row.dataset["search"] = decl.search
		}
		row.append(makeReset(path), wrap)

		on(select, "change", () => SETTINGS.setDynamic(path, select.value))

		const update = () => {
			select.value = String(SETTINGS.get(path))
		}

		SETTINGS.onChange(path, update)
		update()

		indent(row, requires, pageToggle)
		followRequirement(row, select, requires)
		return row
	}

	return { nextId, buildToggle, buildChoice }
}

export type Rows = ReturnType<typeof createRows>

export const bindResetButtons = (modal: OpenSettingsModal) => {
	for (const btn of findAll(modal.settingsDiv, "button.btr-setting-reset[path]")) {
		const path = must(btn.getAttribute("path"), "path")

		if (!SETTINGS.hasSetting(path)) {
			continue
		}

		btn.title = "Reset to default"

		const update = () => {
			btn.classList.toggle("btr-setting-reset-shown", !SETTINGS.getIsDefault(path))
		}

		on(btn, "click", (ev: Event) => {
			ev.preventDefault()
			SETTINGS.reset(path)
		})

		SETTINGS.onChange(path, update)
		update()
	}
}
