import { storage } from "@/platform/extensionStorage"
import { html } from "@/dom/html"
import {
	bugReportUrl,
	clearErrorLog,
	errorReport,
	groupErrors,
	readErrorLog,
	stackFunction,
	type ErrorEntry,
	type ErrorGroup,
} from "@/platform/errorLog"
import type { OpenSettingsModal } from "@/features/settingsPanel/state"
import { on } from "@/dom/events"
import { dateSince } from "@/util/date"
import { find, req } from "@/dom/query"

const SHOWN = 10

const entryRow = (entry: ErrorGroup) => {
	const row = html`<li class="btr-error-log-entry">
		<div class="btr-error-log-head">
			<span class="btr-error-log-where"></span>
			<span class="btr-error-log-when"></span>
		</div>
		<div class="btr-error-log-message"></div>
	</li>`

	req(row, ".btr-error-log-where").textContent = [entry.where, stackFunction(entry.stack), entry.page]
		.filter(Boolean)
		.join(" · ")
	req(row, ".btr-error-log-when").textContent =
		entry.count > 1
			? `${entry.count} times, last ${dateSince(new Date(entry.at))}`
			: dateSince(new Date(entry.at))
	req(row, ".btr-error-log-message").textContent = entry.message

	return row
}

export const errorLogCard = () =>
	html`<div class="btr-setting-card btr-error-log">
		<div class="btr-setting-row" data-search="errors bug report copy log github issue">
			<div class="btr-setting-text">
				<span class="btr-setting-label btr-error-log-summary">No errors</span>
				<span class="btr-setting-desc"
					>Recent errors, saved on this device. Report on GitHub copies them and opens a bug report
					to paste them into</span
				>
			</div>
			<div class="btr-activity-clear-controls">
				<button type="button" class="btr-settings-button btr-error-log-clear">Clear</button>
				<button type="button" class="btr-settings-button btr-error-log-copy">Copy report</button>
				<button type="button" class="btr-settings-button btr-error-log-report">
					Report on GitHub
				</button>
			</div>
		</div>
		<ol class="btr-error-log-list"></ol>
	</div>`

export const setupErrorLog = (modal: OpenSettingsModal) => {
	const advanced = modal.contentDivs["advanced"]
	const card = advanced ? find(advanced, ".btr-error-log") : null

	if (!card) {
		return
	}

	const summary = req(card, ".btr-error-log-summary")
	const list = req(card, ".btr-error-log-list")
	const copy = req<HTMLButtonElement>(card, ".btr-error-log-copy")
	const clear = req<HTMLButtonElement>(card, ".btr-error-log-clear")
	const report = req<HTMLButtonElement>(card, ".btr-error-log-report")
	let log: ErrorEntry[] = []

	const render = async () => {
		log = await readErrorLog()

		const total = log.reduce((sum, entry) => sum + entry.count, 0)
		summary.textContent = total ? `${total} error${total === 1 ? "" : "s"} lately` : "No errors"
		copy.disabled = clear.disabled = !log.length

		list.replaceChildren(...groupErrors(log).slice(0, SHOWN).map(entryRow))
		list.hidden = !log.length
	}

	on(copy, "click", async () => {
		try {
			await navigator.clipboard.writeText(errorReport(log))
			copy.textContent = "Copied"
		} catch {
			copy.textContent = "Could not copy"
		}

		setTimeout(() => (copy.textContent = "Copy report"), 2000)
	})

	on(report, "click", async () => {
		// Copied before the new tab takes focus, which the clipboard needs.
		if (log.length) {
			await navigator.clipboard.writeText(errorReport(log)).catch(() => {})
		}

		window.open(
			bugReportUrl(chrome.runtime.getManifest().version, navigator.userAgent),
			"_blank",
			"noopener",
		)
	})

	on(clear, "click", () => clearErrorLog())

	storage.onChanged("errorLog", () => void render())
	void render()
}
