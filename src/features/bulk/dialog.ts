import { html } from "@/dom/html"
import { runPaced, type RunResult, type WriteAnswer } from "@/features/bulk/run"
import { button } from "@/ui/button"
import { dialog } from "@/ui/dialog"
import { on } from "@/dom/events"
import { find, req } from "@/dom/query"
import { must } from "@/util"
import { countText } from "@/features/bulk/select"

export interface BulkItem<K extends number = number> {
	id: K
	name: string
	detail?: string | undefined
}

export interface BulkJob<K extends number = number> {
	/** Asked as the title, e.g. "Unfriend 3 people?". */
	title: string
	/** Singular and plural item names for the finished title. */
	noun: readonly [one: string, many: string]
	intro: string
	warning?: string | undefined
	/** The button's verb, such as "Unfriend". `doing` and `done` are a row's status text. */
	action: string
	doing: string
	done: string
	items: BulkItem<K>[]
	/** Filled in as they load so the list shows right away. */
	icons?: Promise<Map<number, string>>
	roundIcons?: boolean
	gap: number
	write: (item: BulkItem<K>) => Promise<WriteAnswer>
	onItemDone?: (item: BulkItem<K>) => void
	onFinish?: (result: RunResult) => void
}

const STOP_TEXT = {
	rateLimit: "Stopped because Roblox asked ReBTRoblox to slow down. Try the rest again in a few minutes.",
	challenge: "Stopped because Roblox wants to check it's you. Do one by hand, then try the rest again.",
	cancelled: "Stopped.",
} as const

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

/** What went wrong, shown under the title. Empty when everything went through. */
export const summary = (result: RunResult): string => {
	const parts: string[] = []

	if (result.failed) {
		parts.push(`${result.failed} failed`)
	}

	if (result.left) {
		parts.push(`${plural(result.left, "wasn't", "weren't")} tried`)
	}

	return parts.join(", ")
}

/** Replaces the question once the run is done. */
export const resultTitle = (
	result: RunResult,
	total: number,
	done: string,
	[one, many]: readonly [string, string],
): string =>
	result.done === total
		? `${done} ${countText(total, one, many)}`
		: `${done} ${result.done.toLocaleString()} of ${countText(total, one, many)}`

const row = (item: BulkItem, round: boolean) =>
	html`<li class="btr-bulk-row flex items-center gap-medium" data-id="${item.id}">
		<span class="btr-bulk-icon bg-shift-200 shrink-0 ${round ? "radius-circle" : "radius-small"}"
			><img alt="" hidden
		/></span>
		<span class="flex flex-col min-width-0 grow-1">
			<span class="text-title-medium text-truncate-end text-no-wrap">${item.name}</span>
			<span class="text-caption-medium content-muted text-truncate-end text-no-wrap" hidden
				>${item.detail ?? ""}</span
			>
		</span>
		<span class="btr-bulk-status text-caption-medium content-muted text-no-wrap shrink-0"></span>
	</li>`

export const openBulkDialog = <K extends number>(job: BulkJob<K>): void => {
	const count = job.items.length
	let running = false
	let stopping = false
	let finished = false

	const intro = html`<p class="text-body-medium content-default margin-none">${job.intro}</p>`
	const warning = html`<div
		class="btr-bulk-warning flex items-start gap-small text-body-medium content-system-alert"
		hidden
	>
		<span class="icon icon-regular-triangle-exclamation size-[var(--icon-size-small)] shrink-0"></span>
		<span>${job.warning ?? ""}</span>
	</div>`
	const list = html`<ul
		class="btr-bulk-list flex flex-col gap-small list-none margin-none padding-none"
	></ul>`
	const progress = html`<p
		class="btr-bulk-progress text-body-medium content-default margin-none"
		role="status"
	></p>`

	const cancel = button({ label: "Cancel", fill: true, className: "btr-bulk-cancel" })
	const go = button({
		label: `${job.action} ${count}`,
		variant: "alert",
		fill: true,
		className: "btr-bulk-go",
	})

	const shown = dialog({
		title: job.title,
		body: [intro, warning, list, progress],
		actions: [cancel, go],
		size: "medium",
		className: "btr-bulk-dialog",
		overlayClass: "btr-bulk-overlay",
		canClose: () => !running,
	})

	const closeButton = must(shown.closeButton, "bulk dialog close button")
	const rows = new Map<number, HTMLElement>()

	for (const item of job.items) {
		const element = row(item, !!job.roundIcons)
		req(element, "[hidden].text-caption-medium").hidden = !item.detail
		rows.set(item.id, element)
		list.append(element)
	}

	warning.hidden = !job.warning

	void job.icons?.then((icons) => {
		for (const [id, element] of rows) {
			const url = icons.get(id)
			const img = req(element, "img")

			if (url) {
				img.src = url
				img.hidden = false
			}
		}
	})

	const goLabel = req(go, "span")
	const cancelLabel = req(cancel, "span")

	const setStatus = (id: number, text: string, state: "doing" | "done" | "failed" | "") => {
		const row = rows.get(id)
		const status = row && find(row, ".btr-bulk-status")

		if (status) {
			status.textContent = text
			status.dataset["state"] = state
			status.classList.toggle("content-muted", state === "doing" || state === "")
			status.classList.toggle("content-system-success", state === "done")
			status.classList.toggle("content-system-alert", state === "failed")
		}
	}

	const start = async () => {
		running = true
		go.disabled = true
		goLabel.textContent = `${job.doing}…`
		cancelLabel.textContent = "Stop"
		closeButton.hidden = true

		// Updated as it goes so a run that throws still reports what it did.
		let result: RunResult = { done: 0, failed: 0, left: count, stoppedBy: null }

		try {
			result = await runPaced(job.items, job.write, {
				gap: job.gap,
				cancelled: () => stopping,
				onStart: (item, index) => {
					setStatus(item.id, `${job.doing}…`, "doing")
					progress.textContent = `${job.doing} ${index + 1} of ${count}`
					rows.get(item.id)?.scrollIntoView({ block: "nearest" })
				},
				onResult: (item, _index, ok) => {
					result = { ...result, left: result.left - 1 }
					result[ok ? "done" : "failed"]++
					setStatus(item.id, ok ? job.done : "Failed", ok ? "done" : "failed")

					if (ok) {
						job.onItemDone?.(item)
					}
				},
			})
		} finally {
			running = false
			finished = true
			shown.heading.textContent = resultTitle(result, count, job.done, job.noun)
			progress.textContent = summary(result)

			if (result.stoppedBy) {
				progress.append(...(progress.textContent ? [html`<br />`] : []), STOP_TEXT[result.stoppedBy])
			}

			progress.hidden = !progress.textContent
			go.hidden = true
			cancelLabel.textContent = "Done"
			cancel.disabled = false
			closeButton.hidden = false
			job.onFinish?.(result)
		}
	}

	on(go, "click", () => {
		if (!running && !finished) {
			void start()
		}
	})

	on(cancel, "click", () => {
		if (running) {
			stopping = true
			cancel.disabled = true
			cancelLabel.textContent = "Stopping…"
		} else {
			void shown.close()
		}
	})
}
