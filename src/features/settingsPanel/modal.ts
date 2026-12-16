import { html } from "@/dom/html"
import { emit } from "@/dom/btrEvents"
import { trapScroll } from "@/dom/util"
import { assert, must } from "@/util"
import { addNavigationEditor } from "@/features/settingsPanel/navigation"
import { setupRobuxToCash } from "@/features/settingsPanel/robuxToCash"
import { SETTINGS } from "@/platform/settings"
import { setupStoredActivity } from "@/features/settingsPanel/activity"
import { setupFriendLabels } from "@/features/settingsPanel/friendLabels"
import { setupHiding } from "@/features/settingsPanel/hiding"
import { setupBackup } from "@/features/settingsPanel/backup"
import { setupErrorLog } from "@/features/settingsPanel/errors"
import { showCurrentNotes } from "@/features/whatsNew/whatsNew"
import {
	getSavedExperiments,
	loadExperimentHints,
	resetExperiments,
	robloxExperimentsChanged,
	setupExperimentToolbar,
} from "@/features/settingsPanel/experiments"
import { addCardButtons } from "@/features/settingsPanel/cardButtons"
import { addHomeRows, addHomeSections } from "@/features/settingsPanel/homeRows"
import { addBookmarkLists } from "@/features/settingsPanel/bookmarkLists"
import { bindResetButtons, confirmClick, createRows } from "@/features/settingsPanel/rows"
import { buildPages, followTabKeys } from "@/features/settingsPanel/pages"
import { planPanel } from "@/features/settingsPanel/plan"
import { settingsShell } from "@/features/settingsPanel/shell"
import { addUnlistedSettings } from "@/features/settingsPanel/unlisted"
import { setupSearch } from "@/features/settingsPanel/search"
import { setupReloadPrompt } from "@/features/settingsPanel/reload"
import { upgradeSelects } from "@/features/settingsPanel/select"
import type { OpenSettingsModal, SettingsModalState } from "@/features/settingsPanel/state"
import { isSettingsPage, type SettingsPageName } from "@/features/settingsPanel/pageNames"
import { fadeOutModalHost, modalHost, onEscape, openModalHost, rememberFocus, trapFocus } from "@/ui/layers"
import { on } from "@/dom/events"
import { findAll, req } from "@/dom/query"
import { waitFor } from "@/dom/watch"

/** Ends when the panel closes, taking its Escape layer and focus trap with it. */
let openLayer: AbortController | null = null
let restoreFocus: (() => void) | null = null
/** The modal <dialog> holding the panel. It stays open while the panel fades out. */
let host: HTMLDialogElement | null = null

export const SettingsPanel: SettingsModalState = {
	enabled: false,

	toggle(force?: boolean) {
		assert(this.enabled, "not enabled")
		const settingsDiv = this.init()

		// Tracked rather than derived from the parent, since the node stays attached while it closes.
		const wasVisible = this.visible
		const visible = typeof force === "boolean" ? force : !this.visible
		this.visible = visible

		openLayer?.abort()
		openLayer = null

		if (visible) {
			// On the shared stack, so a dialog over the panel takes Escape first.
			openLayer = new AbortController()
			onEscape(() => this.toggle(false), openLayer.signal)
			trapFocus(settingsDiv, openLayer.signal)

			// Reopened while fading out, it keeps where the focus goes back to.
			if (!wasVisible && !host?.open) {
				restoreFocus = rememberFocus()
			}

			void waitFor("body").then((body) => {
				if (!body || !this.visible || !host) {
					return
				}

				const hadFocus = host.contains(document.activeElement)
				openModalHost(host)

				// showModal() focuses the first control. The panel itself takes it instead.
				if (!hadFocus) {
					req(settingsDiv, ".btr-settings").focus({ preventScroll: true })
				}

				// Every style is read before any class is set, or each read restyles the panel.
				if (!this.iconsChecked) {
					this.iconsChecked = true
					const icons = findAll(settingsDiv, ".icon")
					const missing = icons.map((icon) => getComputedStyle(icon).maskImage === "none")
					icons.forEach((icon, i) => icon.classList.toggle("btr-icon-missing", !!missing[i]))
				}

				// The open class lands a frame after the mount, or the starting state never paints.
				requestAnimationFrame(() => {
					if (this.visible) {
						settingsDiv.classList.add("btr-settings-open")
					}
				})
			})

			if (location.hostname === "create.roblox.com") {
				settingsDiv.classList.add("btr-dark-theme")
			} else {
				const copyThemeFromElement = (target: Element) => {
					settingsDiv.classList.toggle("btr-light-theme", target.classList.contains("light-theme"))
					settingsDiv.classList.toggle("btr-dark-theme", target.classList.contains("dark-theme"))
				}

				void waitFor(".light-theme:not(.btr-settings-modal), .dark-theme:not(.btr-settings-modal)", {
					late: true,
				}).then((target) => {
					if (!target || this.themeObserver || !settingsDiv.isConnected) {
						return
					}

					const observer = new MutationObserver(() => copyThemeFromElement(target))
					this.themeObserver = observer
					observer.observe(target, { attributeFilter: ["class"], attributes: true })
					copyThemeFromElement(target)
				})
			}

			const lastContentOpen = sessionStorage.getItem("btr-settings-open")
			if (isSettingsPage(lastContentOpen) && this.contentDivs[lastContentOpen]) {
				this.switchContent(lastContentOpen)
			} else {
				this.switchContent("main")
			}
		} else {
			this.switchContent("main")

			sessionStorage.removeItem("btr-settings-open")

			// transitionend alone would strand the node if the animation never runs.
			settingsDiv.classList.remove("btr-settings-open")

			if (host?.open) {
				const faded = new Promise<void>((resolve) => {
					settingsDiv.addEventListener("transitionend", () => resolve(), { once: true })
					setTimeout(resolve, 320)
				})

				void fadeOutModalHost(host, faded, () => {
					restoreFocus?.()
					restoreFocus = null
				})
			}

			if (this.themeObserver) {
				this.themeObserver.disconnect()
				this.themeObserver = null
			}

			if (wasVisible) {
				emit("btr-settings-closed")
			}
		}
	},

	switchContent(asked: string) {
		assert(this.enabled, "not enabled")

		// "main" is what older sessions stored for the front page.
		const name: SettingsPageName = isSettingsPage(asked) && this.contentDivs[asked] ? asked : "general"

		if (this.currentContent === name && !this.searching) {
			return
		}

		this.clearSearch?.()

		for (const [pageName, page] of Object.entries(this.contentDivs)) {
			page?.classList.toggle("selected", pageName === name)
		}

		const settingsDiv = must(this.settingsDiv, "settings panel")

		for (const tab of findAll(settingsDiv, ".btr-settings-tab")) {
			const selected = tab.dataset["page"] === name
			tab.classList.toggle("selected", selected)
			tab.setAttribute("aria-selected", String(selected))
			tab.tabIndex = selected ? 0 : -1
		}

		req(settingsDiv, ".btr-settings-title").textContent =
			must(this.contentDivs[name], "page").dataset["label"] ?? null
		req(settingsDiv, ".btr-settings-body").scrollTop = 0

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
			return this.settingsDiv
		}

		const settingsDiv = settingsShell()
		const open: OpenSettingsModal = Object.assign(this, { settingsDiv })
		trapScroll(settingsDiv, { covers: true })
		host = modalHost(() => this.toggle(false))
		host.append(settingsDiv)

		const body: HTMLElement = req(settingsDiv, ".btr-settings-body")

		if (SETTINGS.loadError) {
			body.prepend(
				html`<div class="btr-settings-alert">Settings failed to load, so changes may not save.</div>`,
			)
		}

		on(settingsDiv, "click", (ev: MouseEvent) => {
			if (ev.target === settingsDiv) {
				this.toggle(false)
			}
		})

		const rows = createRows()
		const plan = planPanel()

		const tabs = buildPages(open, plan, rows)
		followTabKeys(open, tabs)

		addNavigationEditor(open)
		addHomeRows(open)
		addHomeSections(open, rows)
		addCardButtons(open)
		addBookmarkLists(open)
		setupRobuxToCash(open)

		confirmClick(req(settingsDiv, "button#btr-reset-settings"), () => SETTINGS.resetToDefault())

		setupStoredActivity(open)
		setupFriendLabels(open)
		setupHiding(open)
		setupBackup(open)
		setupErrorLog(open)
		on(req(settingsDiv, ".btr-settings-brand-version"), "click", () => showCurrentNotes())
		addUnlistedSettings(open, plan, rows)
		bindResetButtons(open)
		setupSearch(open)
		setupReloadPrompt(open)
		upgradeSelects(open)
		setupExperimentToolbar(open)

		this.robloxExperimentsChanged()
		return settingsDiv
	},

	contentDivs: {},

	experiments: {},

	getSavedExperiments() {
		return getSavedExperiments()
	},

	experimentHints: null,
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
