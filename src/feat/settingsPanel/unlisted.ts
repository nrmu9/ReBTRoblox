import { html } from "@/core/html"
import { getSettingDef, SETTING_PATHS, SETTINGS } from "@/feat/settings"
import { makeReset, makeRow, makeSwitch, type Rows } from "@/feat/settingsPanel/rows"
import type { SettingsModalState } from "@/feat/settingsPanel/state"

export const addUnlistedSettings = (modal: SettingsModalState, { nextId, settingsDone }: Rows) => {
	const wip = modal.settingsDiv.$req("#btr-settings-wip")

	for (const path of SETTING_PATHS) {
		const def = getSettingDef(path)!

		if (settingsDone[path] || def.hidden) {
			continue
		}

		const value = SETTINGS.get(path)
		const id = nextId()
		const row = makeRow(path, null, id)
		row.dataset.path = path

		if (typeof value === "boolean") {
			const { wrap, input } = makeSwitch(id)
			row.append(makeReset(path), wrap)

			input.$on("change", () => SETTINGS.set(path, input.checked))
			const update = () => {
				input.checked = !!SETTINGS.get(path)
			}
			SETTINGS.onChange(path, update)
			update()
		} else if (typeof value === "string" && def.validValues) {
			const select = html<HTMLSelectElement>`<select></select>`
			select.id = id

			for (const valid of def.validValues) {
				select.append(html<HTMLOptionElement>`<option value="${valid}">${valid}</option>`)
			}

			const wrap = html`<span class="btr-select"></span>`
			wrap.append(select)
			row.append(makeReset(path), wrap)

			select.$on("change", () => SETTINGS.set(path, select.value))
			const update = () => {
				select.value = String(SETTINGS.get(path))
			}
			SETTINGS.onChange(path, update)
			update()
		} else {
			row.$req(".btr-setting-label").textContent += ` (${typeof value})`
		}

		wip.append(row)
	}

	if (!wip.children.length) {
		wip.previousElementSibling?.remove()
		wip.remove()
	}
}
