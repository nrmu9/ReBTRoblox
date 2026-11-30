import { html } from "@/dom/html"
import { getSettingDef, SETTINGS } from "@/platform/settings"
import { unlistedSettings, type PanelPagePlan } from "@/features/settingsPanel/plan"
import { makeReset, makeRow, makeSwitch, type Rows } from "@/features/settingsPanel/rows"
import type { OpenSettingsModal } from "@/features/settingsPanel/state"
import { on } from "@/dom/events"
import { req } from "@/dom/query"
import { must } from "@/util"

export const unlistedCard = () => html`<div id="btr-settings-wip" class="btr-setting-card"></div>`

export const addUnlistedSettings = (
	modal: OpenSettingsModal,
	plan: readonly PanelPagePlan[],
	{ nextId }: Rows,
) => {
	const wip = req(modal.settingsDiv, "#btr-settings-wip")

	for (const path of unlistedSettings(plan)) {
		const def = must(getSettingDef(path), path)
		const value = SETTINGS.get(path)
		const id = nextId()
		const row = makeRow(path, null, id)
		row.dataset["path"] = path

		if (typeof value === "boolean") {
			const { wrap, input } = makeSwitch(id)
			row.append(makeReset(path), wrap)

			on(input, "change", () => SETTINGS.setDynamic(path, input.checked))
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

			on(select, "change", () => SETTINGS.setDynamic(path, select.value))
			const update = () => {
				select.value = String(SETTINGS.get(path))
			}
			SETTINGS.onChange(path, update)
			update()
		} else {
			req(row, ".btr-setting-label").textContent += ` (${typeof value})`
		}

		wip.append(row)
	}

	if (!wip.children.length) {
		wip.previousElementSibling?.remove()
		wip.remove()
	}
}
