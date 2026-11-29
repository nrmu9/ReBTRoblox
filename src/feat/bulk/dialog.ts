import { html } from "@/core/html"
import { runPaced, type RunResult, type WriteAnswer } from "@/feat/bulk/run"

export interface BulkItem {
	id: number
	name: string
	detail?: string | undefined
}

export interface BulkJob {
	/** Asked as the title, e.g. "Unfriend 3 people?". */
	title: string
	intro: string
	warning?: string | undefined
	/** The button's verb, "Unfriend", and what a row says while and once done. */
	action: string
	doing: string
	done: string
	items: BulkItem[]
	/** Filled in when they load, so the list shows at once. */
	icons?: Promise<Map<number, string>>
	roundIcons?: boolean
	gap: number
	write: (item: BulkItem) => Promise<WriteAnswer>
	onItemDone?: (item: BulkItem) => void
	onFinish?: (result: RunResult) => void
}

const STATE_LAYER =
	"absolute inset-[0] transition-colors group-hover/interactable:bg-[var(--color-state-hover)] group-active/interactable:bg-[var(--color-state-press)] group-disabled/interactable:bg-none"
const BUTTON =
	"foundation-web-button relative clip group/interactable focus-visible:outline-focus disabled:outline-none cursor-pointer flex items-center justify-center stroke-none padding-y-none select-none radius-medium text-label-medium height-1000 padding-x-medium flex-1"

const STOP_TEXT = {
	rateLimit: "Roblox asked to slow down, so it stopped here. Try the rest again in a few minutes.",
	challenge:
		"Roblox asked to confirm it's you, so it stopped here. Do one by hand, then try the rest again.",
	cancelled: "Stopped.",
} as const

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

export const summary = (result: RunResult, done: string): string => {
	const parts = result.done || (!result.failed && !result.left) ? [`${done} ${result.done}`] : []

	if (result.failed) {
		parts.push(`${result.failed} failed`)
	}

	if (result.left) {
		parts.push(`${plural(result.left, "wasn't", "weren't")} tried`)
	}

	return parts.join(", ")
}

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

export const openBulkDialog = (job: BulkJob): void => {
	const count = job.items.length
	const overlay = html`<div
		class="foundation-web-dialog-overlay padding-medium foundation-web-portal-zindex bg-common-backdrop btr-bulk-overlay"
		data-state="open"
	>
		<div
			role="dialog"
			aria-modal="true"
			aria-labelledby="btr-bulk-title"
			class="relative radius-large bg-surface-100 stroke-muted stroke-standard foundation-web-dialog-content shadow-transient-high btr-bulk-dialog"
			data-size="Medium"
			tabindex="-1"
		>
			<div class="absolute foundation-web-dialog-close-container">
				<button
					type="button"
					class="foundation-web-close-affordance flex stroke-none bg-none cursor-pointer relative clip group/interactable focus-visible:outline-focus bg-over-media-100 padding-small radius-circle btr-bulk-close"
					aria-label="Close"
				>
					<span class="icon icon-regular-x size-[var(--icon-size-medium)]"></span>
				</button>
			</div>
			<div class="padding-x-xlarge padding-top-xlarge flex flex-col gap-medium">
				<h2 id="btr-bulk-title" class="text-heading-small margin-none">${job.title}</h2>
				<p class="text-body-medium content-default margin-none">${job.intro}</p>
				<div
					class="btr-bulk-warning flex items-start gap-small text-body-medium content-system-alert"
					hidden
				>
					<span
						class="icon icon-regular-triangle-exclamation size-[var(--icon-size-small)] shrink-0"
					></span>
					<span>${job.warning ?? ""}</span>
				</div>
				<ul class="btr-bulk-list flex flex-col gap-small list-none margin-none padding-none"></ul>
				<p class="btr-bulk-progress text-body-medium content-default margin-none" role="status"></p>
			</div>
			<div class="padding-xlarge flex flex-row gap-small">
				<button
					type="button"
					class="${BUTTON} bg-action-standard content-action-standard btr-bulk-cancel"
				>
					<span class="text-truncate-end text-no-wrap">Cancel</span>
				</button>
				<button type="button" class="${BUTTON} bg-system-alert btr-bulk-go">
					<span class="text-truncate-end text-no-wrap">${job.action} ${count}</span>
				</button>
			</div>
		</div>
	</div>`

	for (const button of overlay.$findAll("button")) {
		button.prepend(html`<div aria-hidden="true" class="${STATE_LAYER}"></div>`)
	}

	const list = overlay.$req(".btr-bulk-list")
	const rows = new Map<number, HTMLElement>()

	for (const item of job.items) {
		const element = row(item, !!job.roundIcons)
		element.$req<HTMLElement>("[hidden].text-caption-medium").hidden = !item.detail
		rows.set(item.id, element)
		list.append(element)
	}

	overlay.$req<HTMLElement>(".btr-bulk-warning").hidden = !job.warning

	void job.icons?.then((icons) => {
		for (const [id, element] of rows) {
			const url = icons.get(id)
			const img = element.$req<HTMLImageElement>("img")

			if (url) {
				img.src = url
				img.hidden = false
			}
		}
	})

	const progress = overlay.$req(".btr-bulk-progress")
	const cancel = overlay.$req<HTMLButtonElement>(".btr-bulk-cancel")
	const go = overlay.$req<HTMLButtonElement>(".btr-bulk-go")
	const goLabel = go.$req("span")
	const cancelLabel = cancel.$req("span")

	let running = false
	let stopping = false
	let finished = false

	const close = () => {
		if (running) {
			return
		}

		document.removeEventListener("keydown", onKey, true)
		overlay.remove()
	}

	const onKey = (ev: KeyboardEvent) => {
		if (ev.key === "Escape") {
			ev.stopPropagation()
			close()
		}
	}

	const setStatus = (id: number, text: string, state: "doing" | "done" | "failed" | "") => {
		const status = rows.get(id)?.$find<HTMLElement>(".btr-bulk-status")

		if (status) {
			status.textContent = text
			status.dataset.state = state
			status.classList.toggle("content-muted", state === "doing" || state === "")
			status.classList.toggle("content-system-success", state === "done")
			status.classList.toggle("content-system-alert", state === "failed")
		}
	}

	const start = async () => {
		running = true
		go.disabled = true
		goLabel.textContent = `${job.doing}...`
		cancelLabel.textContent = "Stop"
		overlay.$req(".btr-bulk-close").hidden = true

		const result = await runPaced(job.items, job.write, {
			gap: job.gap,
			cancelled: () => stopping,
			onStart: (item, index) => {
				setStatus(item.id, `${job.doing}...`, "doing")
				progress.textContent = `${job.doing} ${index + 1} of ${count}`
				rows.get(item.id)?.scrollIntoView({ block: "nearest" })
			},
			onResult: (item, _index, ok) => {
				setStatus(item.id, ok ? job.done : "Failed", ok ? "done" : "failed")

				if (ok) {
					job.onItemDone?.(item)
				}
			},
		})

		running = false
		finished = true
		progress.textContent = summary(result, job.done)

		if (result.stoppedBy) {
			progress.append(html`<br />`, STOP_TEXT[result.stoppedBy])
		}

		go.hidden = true
		cancelLabel.textContent = "Done"
		cancel.disabled = false
		overlay.$req(".btr-bulk-close").hidden = false
		job.onFinish?.(result)
	}

	go.$on("click", () => {
		if (!running && !finished) {
			void start()
		}
	})

	cancel.$on("click", () => {
		if (running) {
			stopping = true
			cancel.disabled = true
			cancelLabel.textContent = "Stopping..."
		} else {
			close()
		}
	})

	overlay.$req(".btr-bulk-close").$on("click", close)
	overlay.$on("mousedown", (ev: MouseEvent) => {
		if (ev.target === overlay) {
			close()
		}
	})

	document.addEventListener("keydown", onKey, true)
	document.body.append(overlay)
	overlay.$req<HTMLElement>("[role=dialog]").focus()
}
