import { html } from "@/dom/html"
import { SETTINGS } from "@/platform/settings"
import { CUSTOM_RENDERERS } from "@/features/settingsPanel/custom"
import type { PanelPagePlan } from "@/features/settingsPanel/plan"
import { makeReset, makeRow, makeSwitch, type Rows } from "@/features/settingsPanel/rows"
import type { OpenSettingsModal } from "@/features/settingsPanel/state"
import { req, findAll } from "@/dom/query"
import { on } from "@/dom/events"
import { must } from "@/util"

const buildMaster = (page: HTMLElement, master: NonNullable<PanelPagePlan["master"]>, { nextId }: Rows) => {
	const { path, row: decl } = master
	const id = nextId()
	const row = makeRow(decl.label, decl.desc ?? null, id)
	const { wrap, input } = makeSwitch(id)

	row.classList.add("btr-setting-master")
	row.dataset["path"] = path
	row.append(makeReset(path), wrap)

	on(input, "change", () => SETTINGS.setDynamic(path, input.checked))

	const update = () => {
		input.checked = !!SETTINGS.get(path)
		page.classList.toggle("btr-page-disabled", !input.checked)
	}

	SETTINGS.onChange(path, update)
	update()

	page.append(html`<div class="btr-setting-card btr-setting-card-master"></div>`)
	must(page.lastElementChild, "section").append(row)
}

const buildPage = (plan: PanelPagePlan, rows: Rows) => {
	const page = html`<section class="btr-settings-page" role="tabpanel">
		<h3 class="btr-settings-page-title">${plan.label}</h3>
	</section>`
	page.dataset["name"] = plan.name
	page.dataset["label"] = plan.label

	// Consecutive rows share a card. A heading or any other block starts a new one.
	let card: HTMLElement | null = null
	const cardFor = () => {
		if (!card) {
			card = html`<div class="btr-setting-card"></div>`
			page.append(card)
		}
		return card
	}

	if (plan.master) {
		buildMaster(page, plan.master, rows)
	}

	const pageToggle = plan.master?.path ?? null

	for (const section of plan.sections) {
		if (section.heading) {
			page.append(html`<h4 class="btr-setting-heading">${section.heading}</h4>`)
			card = null
		}

		for (const entry of section.entries) {
			if (entry.kind === "toggle") {
				cardFor().append(rows.buildToggle(entry, pageToggle))
			} else if (entry.kind === "choice") {
				cardFor().append(rows.buildChoice(entry, pageToggle))
			} else {
				for (const node of [CUSTOM_RENDERERS[entry.id]()].flat()) {
					if (node.classList.contains("btr-setting-row")) {
						cardFor().append(node)
					} else {
						page.append(node)
						card = null
					}
				}
			}
		}
	}

	return page
}

/** Builds every page and its tab from the plan, before the "no results" note. */
export const buildPages = (modal: OpenSettingsModal, plan: readonly PanelPagePlan[], rows: Rows) => {
	modal.contentDivs = {}
	const tabs = req(modal.settingsDiv, ".btr-settings-tabs")
	const empty = req(modal.settingsDiv, ".btr-settings-empty")

	for (const pagePlan of plan) {
		const page = buildPage(pagePlan, rows)
		empty.before(page)
		modal.contentDivs[pagePlan.name] = page

		const tab = html<HTMLButtonElement>`<button type="button" class="btr-settings-tab" role="tab">
			<span class="icon" aria-hidden="true"></span>
			<span class="btr-settings-tab-label">${pagePlan.label}</span>
		</button>`
		tab.dataset["page"] = pagePlan.name
		must(tab.firstElementChild, "tab icon").classList.add(`icon-regular-${pagePlan.icon}`)
		tab.tabIndex = -1
		on(tab, "click", () => modal["switchContent"](pagePlan.name))
		tabs.append(tab)
	}

	return tabs
}

export const followTabKeys = (modal: OpenSettingsModal, tabs: HTMLElement) => {
	on(tabs, "keydown", (ev: KeyboardEvent) => {
		const all = findAll<HTMLElement>(tabs, "> *")
		const index = all.indexOf(document.activeElement as HTMLElement)

		const target =
			ev.key === "ArrowDown"
				? all[(index + 1) % all.length]
				: ev.key === "ArrowUp"
					? all[(index - 1 + all.length) % all.length]
					: ev.key === "Home"
						? all[0]
						: ev.key === "End"
							? all[all.length - 1]
							: null

		if (index !== -1 && target) {
			ev.preventDefault()
			target.focus()
			modal.switchContent(target.dataset["page"] ?? "")
		}
	})
}
