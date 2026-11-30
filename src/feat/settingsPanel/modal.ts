import { html } from "@/core/html"
import { trapScroll } from "@/core/dom"
import { assert } from "@/core/util"
import { addNavigationEditor } from "@/feat/settingsPanel/navigation"
import { setupRobuxToCash } from "@/feat/settingsPanel/robuxToCash"
import { SETTINGS } from "@/feat/settings"
import { setupStoredActivity } from "@/feat/settingsPanel/activity"
import { setupBackup } from "@/feat/settingsPanel/backup"
import { setupErrorLog } from "@/feat/settingsPanel/errors"
import { showCurrentNotes } from "@/feat/whatsNew"
import type { ExperimentHint } from "@/feat/experimentHints"
import {
	getSavedExperiments,
	loadExperimentHints,
	resetExperiments,
	robloxExperimentsChanged,
	setupExperimentToolbar,
} from "@/feat/settingsPanel/experiments"
import { addHomeRows, addHomeSections } from "@/feat/settingsPanel/homeRows"
import { bindResetButtons, confirmClick, createRows } from "@/feat/settingsPanel/rows"
import { buildPages, followTabKeys } from "@/feat/settingsPanel/pages"
import { planPanel } from "@/feat/settingsPanel/plan"
import { settingsShell } from "@/feat/settingsPanel/shell"
import { addUnlistedSettings } from "@/feat/settingsPanel/unlisted"
import { setupSearch } from "@/feat/settingsPanel/search"
import { setupReloadPrompt } from "@/feat/settingsPanel/reload"
import { upgradeSelects } from "@/feat/settingsPanel/select"
import type { SettingsModalState } from "@/feat/settingsPanel/state"
import { onEscape, trapFocus } from "@/ui/layers"
import { on } from "@/core/events"
import { findAll, req } from "@/core/query"
import { waitFor } from "@/core/watch"

/** Ends when the panel closes, taking its Escape layer and focus trap with it. */
let openLayer: AbortController | null = null

export const SettingsPanel: SettingsModalState = {
	enabled: false,

	toggle(force: boolean) {
		assert(this.enabled, "not enabled")
		this.init()

		// Tracked, not derived from the parent: the node stays attached while it closes.
		const visible = typeof force === "boolean" ? force : !this.visible
		this.visible = visible

		openLayer?.abort()
		openLayer = null

		if (visible) {
			// On the shared stack, so a dialog over the panel takes Escape first.
			openLayer = new AbortController()
			onEscape(() => this.toggle(false), openLayer.signal)
			trapFocus(this.settingsDiv, openLayer.signal)

			void waitFor("body").then((body) => {
				if (!body || !this.visible) {
					return
				}

				body.appendChild(this.settingsDiv)

				// Every style is read before any class is set, or each read restyles the panel.
				if (!this.iconsChecked) {
					this.iconsChecked = true
					const icons: HTMLElement[] = Array.prototype.slice.call(
						(this.settingsDiv as HTMLElement).querySelectorAll(".icon"),
					)
					const missing = icons.map((icon) => getComputedStyle(icon).maskImage === "none")
					icons.forEach((icon, i) => icon.classList.toggle("btr-icon-missing", missing[i]))
				}

				// The open class lands a frame after the mount, or the starting state never paints.
				requestAnimationFrame(() => {
					if (this.visible) {
						this.settingsDiv.classList.add("btr-settings-open")
					}
				})
			})

			if (location.hostname === "create.roblox.com") {
				this.settingsDiv.classList.add("btr-dark-theme")
			} else {
				const copyThemeFromElement = (target: Element) => {
					this.settingsDiv.classList.toggle(
						"btr-light-theme",
						target.classList.contains("light-theme"),
					)
					this.settingsDiv.classList.toggle(
						"btr-dark-theme",
						target.classList.contains("dark-theme"),
					)
				}

				void waitFor(
					".light-theme:not(.btr-settings-modal), .dark-theme:not(.btr-settings-modal)",
				).then((target) => {
					if (!target || this.themeObserver || !this.settingsDiv.parentNode) {
						return
					}

					this.themeObserver = new MutationObserver(() => copyThemeFromElement(target))
					this.themeObserver.observe(target, { attributeFilter: ["class"], attributes: true })
					copyThemeFromElement(target)
				})
			}

			const lastContentOpen = sessionStorage.getItem("btr-settings-open")
			if (lastContentOpen && this.contentDivs[lastContentOpen]) {
				this.switchContent(lastContentOpen)
			} else {
				this.switchContent("main")
			}
		} else {
			this.switchContent("main")

			sessionStorage.removeItem("btr-settings-open")

			// transitionend alone would strand the node if the animation never runs.
			this.settingsDiv.classList.remove("btr-settings-open")

			const unmount = () => {
				if (!this.visible) {
					this.settingsDiv.remove()
				}
			}

			this.settingsDiv.addEventListener("transitionend", unmount, { once: true })
			setTimeout(unmount, 320)

			if (this.themeObserver) {
				this.themeObserver.disconnect()
				this.themeObserver = null
			}
		}
	},

	switchContent(name: string) {
		assert(this.enabled, "not enabled")

		// "main" is what older sessions stored for the front page.
		if (name === "main" || !this.contentDivs?.[name]) {
			name = "general"
		}

		if (this.currentContent === name && !this.searching) {
			return
		}

		this.clearSearch?.()

		for (const [pageName, page] of Object.entries(this.contentDivs) as [string, HTMLElement][]) {
			page.classList.toggle("selected", pageName === name)
		}

		for (const tab of findAll(this.settingsDiv, ".btr-settings-tab")) {
			const selected = tab.dataset.page === name
			tab.classList.toggle("selected", selected)
			tab.setAttribute("aria-selected", String(selected))
			tab.tabIndex = selected ? 0 : -1
		}

		req(this.settingsDiv, ".btr-settings-title").textContent = this.contentDivs[name].dataset.label
		req(this.settingsDiv, ".btr-settings-body").scrollTop = 0

		this.currentContent = name
		sessionStorage.setItem("btr-settings-open", name)

		if (name === "advanced") {
			this.loadExperimentHints()
		} else if (name === "activity") {
			void this.refreshActivity?.()
		}
	},

	init() {
		assert(this.enabled, "not enabled")
		if (this.settingsDiv) {
			return
		}

		this.settingsDiv = settingsShell()
		trapScroll(this.settingsDiv, { covers: true })

		const body: HTMLElement = req(this.settingsDiv, ".btr-settings-body")

		if (SETTINGS.loadError) {
			body.prepend(
				html`<div class="btr-settings-alert">Settings failed to load, so changes may not save.</div>`,
			)
		}

		on(this.settingsDiv, "click", (ev: MouseEvent) => {
			if (ev.target === this.settingsDiv) {
				this.toggle(false)
			}
		})

		const rows = createRows()
		const plan = planPanel()

		const tabs = buildPages(this, plan, rows)
		followTabKeys(this, tabs)

		addNavigationEditor(this)
		addHomeRows(this)
		addHomeSections(this, rows)
		setupRobuxToCash(this)

		confirmClick(req<HTMLButtonElement>(this.settingsDiv, "#btr-reset-settings"), () =>
			SETTINGS.resetToDefault(),
		)

		setupStoredActivity(this)
		setupBackup(this)
		setupErrorLog(this)
		on(req(this.settingsDiv, ".btr-settings-brand-version"), "click", () => showCurrentNotes())
		addUnlistedSettings(this, plan, rows)
		bindResetButtons(this)
		setupSearch(this)
		setupReloadPrompt(this)
		upgradeSelects(this)
		setupExperimentToolbar(this)

		this.robloxExperimentsChanged()
	},

	experiments: {},

	getSavedExperiments() {
		return getSavedExperiments()
	},

	experimentHints: null as Record<string, ExperimentHint> | null,
	loadingHints: false,

	loadExperimentHints() {
		loadExperimentHints(this)
	},

	robloxExperimentsChanged() {
		robloxExperimentsChanged(this)
	},

	resetExperiments() {
		resetExperiments(this)
	},
}
