import type { ExperimentHint } from "@/features/settingsPanel/experimentHints"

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

/** Saved overrides by experiment, then parameter, as JSON text. */
export type SavedExperiments = Record<string, Record<string, unknown>>

export interface SettingsModalState {
	enabled: boolean
	visible?: boolean
	/** Made on first open. */
	settingsDiv?: HTMLElement
	contentDivs: Record<string, HTMLElement>
	currentContent?: string
	themeObserver?: MutationObserver | null
	iconsChecked?: boolean
	searching?: boolean
	experiments: Record<string, ExperimentGroup>
	experimentHints: Record<string, ExperimentHint> | null
	loadingHints: boolean
	toggle(force?: boolean): void
	switchContent(name: string): void
	/** Builds the panel once; its root element. */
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
