import {
	exportBackup,
	importBackup,
	readBackup,
	type Backup,
	type OnProgress,
} from "@/features/activity/backup"
import { countedText, rowProgress } from "@/features/settingsPanel/progress"
import { html } from "@/dom/html"
import type { OpenSettingsModal } from "@/features/settingsPanel/state"
import { req } from "@/dom/query"
import { on } from "@/dom/events"
import { dateFormat } from "@/util/date"
import { messageOf, must } from "@/util"
import { normalizeNote } from "@/features/profile/noteBook"
import { MINUTE } from "@/util/time"

const count = (value: number) => value.toLocaleString("en-US")
const notesText = (notes: number) => `${count(notes)} ${notes === 1 ? "note" : "notes"}`

const entriesOf = (value: number) => `${count(value)} ${value === 1 ? "entry" : "entries"}`

const describeBackup = (backup: Backup, full: boolean) => {
	const entries = backup.presence.length + backup.events.length
	const span =
		backup.from && backup.to
			? ` from ${dateFormat(new Date(backup.from), "MMM D, YYYY")} to ${dateFormat(new Date(backup.to), "MMM D, YYYY")}`
			: ""
	const watched = backup.lists.watchedUsers?.length ?? 0
	const tracked = (backup.lists.trackedGames?.length ?? 0) + (backup.lists.trackedGroups?.length ?? 0)
	const notes = full
		? Object.values(backup.local?.profileNotes ?? {}).filter((note) => normalizeNote(note?.text)).length
		: 0
	const lists = [
		watched ? `${watched} watched ${watched === 1 ? "person" : "people"}` : "",
		tracked ? `${tracked} tracked` : "",
		notes ? notesText(notes) : "",
	].filter(Boolean)
	const settings = full ? (backup.settings ? "Settings and " : "No settings, only ") : ""

	return `${settings}${entriesOf(entries)}${span}${lists.length ? `, with ${lists.join(" and ")}` : ""}`
}

/** Downloads what `make` gives, named with today's date. */
export const setupExport = (options: {
	text: HTMLElement
	button: HTMLButtonElement
	fileName: string
	make: (onProgress: OnProgress) => Promise<Blob>
}) => {
	const { text, button, fileName, make } = options
	const progress = rowProgress(text)

	on(button, "click", async () => {
		button.disabled = true
		progress.show("Exporting…", 0)

		try {
			const link = document.createElement("a")
			link.href = URL.createObjectURL(
				await make((done, total) =>
					progress.show(countedText("Exported", done, total), total ? done / total : null),
				),
			)
			link.download = `${fileName}-${dateFormat(new Date(), "YYYY-MM-DD")}.json`
			link.click()
			setTimeout(() => URL.revokeObjectURL(link.href), MINUTE)
			progress.end()
		} catch (err) {
			progress.end(`Couldn't export: ${messageOf(err)}`)
		}

		button.disabled = false
	})
}

/** A full backup restores settings too. */
export const setupImport = (options: {
	text: HTMLElement
	button: HTMLButtonElement
	cancel: HTMLButtonElement
	input: HTMLInputElement
	full: boolean
	onDone?: () => unknown
}) => {
	const { text, button, cancel, input, full } = options
	const idle = button.textContent?.trim() ?? "Import"
	const progress = rowProgress(text)
	let pending: Backup | null = null

	const reset = (message?: string) => {
		pending = null
		progress.end(message)
		button.textContent = idle
		button.disabled = false
		cancel.hidden = true
	}

	on(input, "change", async () => {
		const file = input.files?.[0]
		input.value = ""

		if (!file) {
			return
		}

		button.disabled = true
		cancel.hidden = true
		progress.show("Reading the file…", 0)

		try {
			pending = await readBackup(file, (share) => progress.show("Reading the file…", share))
			const entries = pending.presence.length + pending.events.length
			progress.end(
				full
					? `${describeBackup(pending, true)}. Your settings will be replaced. Activity you already have is kept.`
					: `${describeBackup(pending, false)}. Entries you already have are skipped.`,
			)
			button.disabled = false
			button.textContent = full ? "Restore" : `Add ${count(entries)}`
			cancel.hidden = false
		} catch (err) {
			reset(messageOf(err))
		}
	})

	on(cancel, "click", () => reset())

	on(button, "click", async () => {
		if (!pending) {
			input.click()
			return
		}

		const backup = pending
		button.disabled = true
		cancel.hidden = true

		try {
			const result = await importBackup(
				backup,
				(done, total) =>
					progress.show(countedText("Importing", done, total), total ? done / total : null),
				{ settings: full },
			)

			reset(
				[
					full && backup.settings
						? `Restored ${result.settingsChanged} ${result.settingsChanged === 1 ? "setting" : "settings"}`
						: "",
					`added ${entriesOf(result.added)}`,
					result.notesChanged ? `restored ${notesText(result.notesChanged)}` : "",
					result.keptChanged
						? `restored saved details of ${count(result.keptChanged)} ${result.keptChanged === 1 ? "person" : "people"}`
						: "",
					result.skipped ? `skipped ${count(result.skipped)} already here` : "",
					result.invalid ? `${count(result.invalid)} couldn't be read` : "",
				]
					.filter(Boolean)
					.join(", ")
					.replace(/^./, (first) => first.toUpperCase()) +
					(full && result.settingsChanged ? ". Reload Roblox pages for all of them to apply." : ""),
			)
		} catch (err) {
			reset(`Couldn't import: ${messageOf(err)}`)
		}

		void options.onDone?.()
	})
}

export const backupCard = () =>
	html`<div class="btr-setting-card">
		<div class="btr-setting-row" data-search="backup export everything settings activity json">
			<div class="btr-setting-text">
				<span class="btr-setting-label">Back Up Everything</span>
				<span class="btr-setting-desc btr-backup-export-text"
					>Downloads your settings, profile notes and all recorded activity as one file. It holds
					what you recorded about other people, so keep it to yourself</span
				>
			</div>
			<button type="button" class="btr-settings-button btr-backup-export">Back up</button>
		</div>
		<div class="btr-setting-row" data-search="restore import backup settings activity json">
			<div class="btr-setting-text">
				<span class="btr-setting-label">Restore</span>
				<span class="btr-setting-desc btr-backup-import-text"
					>Brings back settings and activity from a backup. Activity already here is kept</span
				>
			</div>
			<div class="btr-activity-clear-controls">
				<button type="button" class="btr-settings-button btr-backup-import-cancel" hidden>
					Cancel
				</button>
				<button type="button" class="btr-settings-button btr-backup-import">Restore</button>
			</div>
			<input type="file" class="btr-backup-import-file" accept=".json,application/json" hidden />
		</div>
	</div>`

/** Its button is wired up by the panel, which resets every setting on a confirmed click. */
export const resetAllCard = () =>
	html`<div class="btr-setting-card">
		<div class="btr-setting-row" data-search="reset default all">
			<div class="btr-setting-text">
				<span class="btr-setting-label">Reset All Settings</span>
				<span class="btr-setting-desc">Puts every setting back to its default</span>
			</div>
			<button
				type="button"
				id="btr-reset-settings"
				class="btr-settings-button btr-settings-button-alert"
			>
				Reset
			</button>
		</div>
	</div>`

export const setupBackup = (modal: OpenSettingsModal) => {
	const page = must(modal.contentDivs["backup"], "backup page")

	setupExport({
		text: req(page, ".btr-backup-export-text"),
		button: req(page, "button.btr-backup-export"),
		fileName: "rebtroblox-private-backup",
		make: (onProgress) => exportBackup(true, onProgress),
	})

	setupImport({
		text: req(page, ".btr-backup-import-text"),
		button: req(page, "button.btr-backup-import"),
		cancel: req(page, "button.btr-backup-import-cancel"),
		input: req(page, "input.btr-backup-import-file"),
		full: true,
		onDone: () => modal["refreshActivity"]?.(),
	})
}
