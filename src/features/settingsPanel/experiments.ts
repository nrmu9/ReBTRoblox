import { html } from "@/dom/html"
import { injectScript } from "@/platform/messaging"
import { SETTINGS } from "@/platform/settings"
import { robloxExperiments } from "@/features/settingsPanel/robloxExperiments"
import { discoverExperimentHints, getExperimentPage } from "@/features/settingsPanel/experimentHints"
import type {
	ExperimentEntry,
	ExperimentGroup,
	OpenSettingsModal,
	SavedExperiments,
	SettingsModalState,
} from "@/features/settingsPanel/state"
import { isRecord } from "@/api/check"
import { on } from "@/dom/events"
import { find, req } from "@/dom/query"

export const experimentRows = () => [
	html`<div class="btr-exp-toolbar">
		<label class="btr-settings-search btr-exp-filter">
			<span class="icon icon-regular-magnifying-glass" aria-hidden="true"></span>
			<input type="search" placeholder="Filter experiments" spellcheck="false" autocomplete="off" />
		</label>
		<button type="button" id="btr-exp-edited" class="btr-settings-button" aria-pressed="false">
			Edited only
		</button>
		<button type="button" id="btr-exp-reset" class="btr-settings-button">Reset all</button>
	</div>`,
	html`<p class="btr-exp-intro">
		Some of these are only used by Roblox's apps, not the website. Those are greyed out because changing
		them does nothing here. Most changes apply after you reload.
	</p>`,
	html`<p class="btr-exp-note"></p>`,
	html`<div id="btr-settings-experiments"></div>`,
]

export const setupExperimentToolbar = (modal: OpenSettingsModal) => {
	const filter = req(modal.settingsDiv, ".btr-exp-filter input") as HTMLInputElement

	on(filter, "input", () => {
		const words = filter.value.toLowerCase().split(/\s+/).filter(Boolean)

		for (const group of Object.values(modal.experiments)) {
			const groupHit = words.every((word) => group.name.toLowerCase().includes(word))
			let shown = 0

			for (const entry of Object.values(group.entries)) {
				const hit = groupHit || words.every((word) => entry.key.toLowerCase().includes(word))
				entry.row.hidden = !hit
				shown += hit ? 1 : 0
			}

			group.details.hidden = shown === 0
		}
	})

	on(req(modal.settingsDiv, "#btr-exp-reset"), "click", () => modal.resetExperiments())

	const editedOnly = req(modal.settingsDiv, "#btr-exp-edited") as HTMLButtonElement
	on(editedOnly, "click", () => {
		const active = editedOnly.getAttribute("aria-pressed") !== "true"
		editedOnly.setAttribute("aria-pressed", String(active))
		req(modal.settingsDiv, "#btr-settings-experiments").classList.toggle("btr-exp-edited-only", active)
	})
}

export const getSavedExperiments = (): SavedExperiments => {
	const data = SETTINGS.get("general.experiments")
	let saved: unknown

	try {
		saved = JSON.parse(data || "{}")
	} catch (ex) {
		console.error(ex)
	}

	return isRecord(saved)
		? Object.fromEntries(
				Object.entries(saved).filter((entry): entry is [string, Record<string, unknown>] =>
					isRecord(entry[1]),
				),
			)
		: {}
}

export const loadExperimentHints = (modal: SettingsModalState) => {
	if (modal.experimentHints || modal.loadingHints || !modal.settingsDiv) {
		return
	}

	modal.loadingHints = true
	const note: HTMLElement = req(modal.settingsDiv, ".btr-exp-note")
	note.textContent = "Reading Roblox's scripts for the values each parameter accepts..."

	const keys = Object.values(modal.experiments).flatMap((group) => Object.keys(group.entries))

	void discoverExperimentHints(keys).then(
		async (hints) => {
			// Parameters that turned up while the scripts were read; they are cached by now.
			const missing = Object.values(modal.experiments)
				.flatMap((group) => Object.keys(group.entries))
				.filter((key) => !(key in hints))

			if (missing.length) {
				Object.assign(hints, await discoverExperimentHints(missing))
			}

			modal.experimentHints = hints
			note.textContent = ""

			for (const group of Object.values(modal.experiments)) {
				for (const entry of Object.values(group.entries)) {
					entry.render()
				}
				group.sort()
			}
		},
		() => {
			modal.loadingHints = false
			note.textContent = "Couldn't read Roblox's scripts, so only typed values are offered"
		},
	)
}

export const robloxExperimentsChanged = (modal: SettingsModalState) => {
	const root = modal.settingsDiv ? find(modal.settingsDiv, "#btr-settings-experiments") : null

	if (!root) {
		return
	}

	const format = (json: string) => {
		try {
			const value = JSON.parse(json)
			return typeof value === "string" ? value : String(value)
		} catch {
			return json
		}
	}

	const save = (experiment: string, key: string, value: string) => {
		const data = modal.getSavedExperiments()
		const known = data[experiment]

		if ((known?.[key] || "") === value) {
			return
		}

		injectScript.send("updateExperiment", experiment, key, value)

		if (value) {
			;(data[experiment] ??= {})[key] = value
		} else if (known) {
			delete known[key]

			if (Object.keys(known).length === 0) {
				delete data[experiment]
			}
		}

		// Nothing left goes back to the default, not to "{}".
		SETTINGS.set("general.experiments", Object.keys(data).length ? JSON.stringify(data) : "")
	}

	const addGroup = (experiment: string) => {
		const details = html`<details class="btr-exp-group" open>
			<summary>
				<span class="btr-exp-title"></span>
				<span class="btr-exp-count"></span>
			</summary>
			<div class="btr-exp-rows"></div>
		</details>`

		req(details, ".btr-exp-title").textContent = experiment

		// Experiments only show up on the page that asked for them.
		const page = getExperimentPage(experiment)
		if (page) {
			req(details, ".btr-exp-count").before(html`<span class="btr-exp-page">${page}</span>`)
		}
		details.title = experiment

		const group: ExperimentGroup = {
			name: experiment,
			details,
			rows: req(details, ".btr-exp-rows"),
			entries: {},

			sort() {
				const entries = Object.values(this.entries).toSorted(
					(a, b) => Number(a.unused) - Number(b.unused) || a.key.localeCompare(b.key),
				)

				this.rows.append(...entries.map((entry) => entry.row))

				const edited = entries.filter((entry) => entry.edited).length
				const used = entries.filter((entry) => !entry.unused).length

				req(details, ".btr-exp-count").textContent = edited ? `${edited} edited` : ""
				details.classList.toggle("btr-exp-unused", !!modal.experimentHints && used === 0)

				const groups = Object.values(modal.experiments).toSorted(
					(a, b) =>
						Number(a.details.classList.contains("btr-exp-unused")) -
							Number(b.details.classList.contains("btr-exp-unused")) ||
						a.name.localeCompare(b.name),
				)

				root.append(...groups.map((other) => other.details))
			},
		}

		modal.experiments[experiment] = group
		root.append(details)
		return group
	}

	const addEntry = (group: ExperimentGroup, key: string) => {
		const row = html`<div class="btr-exp-row">
			<span class="btr-exp-name"></span>
			<span class="btr-exp-control"></span>
		</div>`

		req(row, ".btr-exp-name").textContent = key
		req(row, ".btr-exp-name").title = key

		const entry: ExperimentEntry = {
			key,
			row,
			unused: false,
			edited: false,

			render() {
				const experiment = group.name
				const hint = modal.experimentHints?.[key]
				const current = robloxExperiments[experiment]?.[key]
				const saved = String(modal.getSavedExperiments()[experiment]?.[key] || "")
				const currentJson = current === undefined ? "" : JSON.stringify(current)

				this.unused = !!hint && !hint.used
				this.edited = !!saved
				row.classList.toggle("btr-exp-unused", this.unused)
				row.classList.toggle("btr-exp-edited", this.edited)

				const choices = new Set<string>(
					hint?.flag || typeof current === "boolean" ? ["true", "false"] : (hint?.values ?? []),
				)

				const slot = req(row, ".btr-exp-control")

				if (choices.size) {
					if (currentJson) {
						choices.add(currentJson)
					}
					if (saved) {
						choices.add(saved)
					}

					const select = html<HTMLSelectElement>`<select aria-label="${key}"></select>`
					const defaultOption = document.createElement("option")
					defaultOption.value = ""
					defaultOption.textContent = currentJson ? `Default (${format(currentJson)})` : "Default"
					select.append(defaultOption)

					for (const choice of choices) {
						const option = document.createElement("option")
						option.value = choice
						option.textContent = format(choice)
						select.append(option)
					}

					select.value = saved
					on(select, "change", () => {
						save(experiment, key, select.value)
						entry.render()
						group.sort()
					})

					const wrap = html`<span class="btr-select"></span>`
					wrap.append(select)
					slot.replaceChildren(wrap)
					modal.upgradeSelect?.(select)
				} else {
					const input = html<HTMLInputElement>`<input
						class="btr-exp-input"
						type="text"
						spellcheck="false"
						aria-label="${key}"
					/>`

					input.value = saved
					input.placeholder = currentJson || "Not set"

					const commit = () => {
						let valid = true

						if (input.value) {
							try {
								JSON.parse(input.value)
							} catch {
								valid = false
							}
						}

						input.classList.toggle("btr-exp-invalid", !valid)

						if (valid) {
							save(experiment, key, input.value)
							entry.edited = !!input.value
							row.classList.toggle("btr-exp-edited", entry.edited)
							group.sort()
						}
					}

					on(input, "keydown", (ev: KeyboardEvent) => ev.key === "Enter" && input.blur())
					on(input, "blur", commit)
					slot.replaceChildren(input)
				}
			},
		}

		group.entries[key] = entry
		entry.render()

		// Looked up on its own; the scripts themselves are cached by then.
		const known = modal.experimentHints

		if (known && !(key in known)) {
			void discoverExperimentHints([key]).then((hints) => {
				Object.assign(known, hints)
				entry.render()
				group.sort()
			})
		}
	}

	const all: Record<string, Set<string>> = {}

	for (const source of [robloxExperiments, modal.getSavedExperiments()]) {
		for (const [experiment, values] of Object.entries(source)) {
			for (const key of Object.keys(values ?? {})) {
				;(all[experiment] ??= new Set()).add(key)
			}
		}
	}

	for (const [experiment, keys] of Object.entries(all)) {
		const group = modal.experiments[experiment] ?? addGroup(experiment)

		for (const key of keys) {
			const entry = group.entries[key]

			if (entry) {
				entry.render()
			} else {
				addEntry(group, key)
			}
		}

		group.sort()
	}
}

export const resetExperiments = (modal: SettingsModalState) => {
	for (const [experiment, values] of Object.entries(modal.getSavedExperiments())) {
		for (const key of Object.keys(values ?? {})) {
			injectScript.send("updateExperiment", experiment, key, "")
		}
	}

	SETTINGS.set("general.experiments", "")
	modal.robloxExperimentsChanged()
}
