import type { ExperimentHint } from "@/features/settingsPanel/experimentHints"
import type { SavedExperiments } from "@/features/settingsPanel/savedExperiments"
import type { SettingsPageName } from "@/features/settingsPanel/pageNames"

export interface ExperimentEntry {
	key: string
	row: HTMLElement
	unused: boolean
	edited: boolean
	render(): void
}

export interface ExperimentGroup {
	name: string
	details: HTMLElement
	rows: HTMLElement
	entries: Record<string, ExperimentEntry>
	sort(): void
}

export type { SavedExperiments }

export interface SettingsModalState {
	enabled: boolean
	visible?: boolean
	/** Made on first open. */
	settingsDiv?: HTMLElement
	contentDivs: Partial<Record<SettingsPageName, HTMLElement>>
	currentContent?: SettingsPageName
	themeObserver?: MutationObserver | null
	iconsChecked?: boolean
	searching?: boolean
	experiments: Record<string, ExperimentGroup>
	experimentHints: Record<string, ExperimentHint> | null
	loadingHints: boolean
	toggle(force?: boolean): void
	switchContent(name: string): void
	/** Builds the panel once and returns its root element. */
	init(): HTMLElement
	getSavedExperiments(): SavedExperiments
	loadExperimentHints(): void
	robloxExperimentsChanged(): void
	resetExperiments(): void
	clearSearch?: () => void
	refreshActivity?: () => unknown
	upgradeSelect?: (select: HTMLSelectElement) => void
}

/** The panel once built, which is when its parts are set up. */
export interface OpenSettingsModal extends SettingsModalState {
	settingsDiv: HTMLElement
}
