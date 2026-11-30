import { defineFeature } from "@/runtime/define"
import { observe, watch } from "@/dom/watch"
import { STATE_LAYER } from "@/ui/stateLayer"
import { html } from "@/dom/html"
import { SETTINGS } from "@/platform/settings"
import { req } from "@/dom/query"
import { on } from "@/dom/events"

const ROW = "[data-btr-private-server-id]"
const OTHERS_ROW = "[data-btr-private-server-owner='false']"
const HIDDEN = "gamedetails.hiddenPrivateServers"

const BUTTON =
	"foundation-web-button relative clip group/interactable focus-visible:outline-focus disabled:outline-none cursor-pointer flex items-center justify-center stroke-none padding-y-none select-none radius-medium text-label-small height-800 padding-x-small bg-action-standard content-action-standard"

export const readHidden = (value: string): Set<string> => {
	try {
		const list: unknown = JSON.parse(value || "[]")
		return new Set(Array.isArray(list) ? list.map(String) : [])
	} catch {
		return new Set()
	}
}

const hidden = () => readHidden(SETTINGS.get(HIDDEN))

const setHidden = (id: string, hide: boolean) => {
	const ids = hidden()

	if (hide) {
		ids.add(id)
	} else {
		ids.delete(id)
	}

	SETTINGS.set(HIDDEN, ids.size ? JSON.stringify([...ids]) : "")
}

const hideButton = (row: HTMLElement) => {
	const button = html<HTMLButtonElement>`<button type="button" class="${BUTTON} btr-ps-hide">
		<div aria-hidden="true" class="${STATE_LAYER}"></div>
		<span class="flex items-center min-width-0 gap-xsmall">
			<span class="padding-y-xsmall text-truncate-end text-no-wrap btr-ps-hide-label">Hide</span>
		</span>
	</button>`

	on(button, "click", (ev: MouseEvent) => {
		ev.preventDefault()
		ev.stopPropagation()

		// Read at the click: React may hand the row to another server.
		const id = row.dataset["btrPrivateServerId"]

		if (id) {
			setHidden(id, !row.classList.contains("btr-ps-hidden"))
		}
	})

	return button
}

const footer = () => {
	const box = html`<div class="btr-ps-hidden-note text-body-medium content-muted">
		<span class="btr-ps-hidden-count"></span>
		<button type="button" class="btr-ps-hidden-toggle text-body-medium content-default">Show</button>
	</div>`

	on(req(box, ".btr-ps-hidden-toggle"), "click", () => {
		const list = box.previousElementSibling
		const showing = !list?.classList.contains("btr-ps-show-hidden")
		list?.classList.toggle("btr-ps-show-hidden", showing)
		req(box, ".btr-ps-hidden-toggle").textContent = showing ? "Hide them" : "Show"
	})

	return box
}

export const initHidePrivateServers = (signal: AbortSignal) => {
	const lists = new Set<HTMLElement>()

	const apply = () => {
		const ids = hidden()

		for (const list of lists) {
			if (!list.isConnected) {
				lists.delete(list)
				continue
			}

			let count = 0

			// By index: Firefox content scripts can't iterate page DOM lists.
			for (let index = 0; index < list.children.length; index++) {
				const row = list.children[index] as HTMLElement

				if (!row.matches(ROW)) {
					continue
				}

				const hide =
					row.dataset["btrPrivateServerOwner"] === "false" &&
					ids.has(row.dataset["btrPrivateServerId"] ?? "")
				row.classList.toggle("btr-ps-hidden", hide)
				count += Number(hide)

				const label = row.querySelector(".btr-ps-hide-label")
				if (label) {
					label.textContent = hide ? "Unhide" : "Hide"
				}
			}

			let note = list.nextElementSibling

			if (!note?.classList.contains("btr-ps-hidden-note")) {
				note = footer()
				list.after(note)
			}

			;(note as HTMLElement).hidden = !count
			req(note, ".btr-ps-hidden-count").textContent =
				count === 1 ? "1 private server hidden" : `${count} private servers hidden`

			if (!count) {
				list.classList.remove("btr-ps-show-hidden")
				req(note, ".btr-ps-hidden-toggle").textContent = "Show"
			}
		}
	}

	let queued = false
	const schedule = () => {
		if (!queued) {
			queued = true
			queueMicrotask(() => {
				queued = false
				apply()
			})
		}
	}

	watch(
		OTHERS_ROW,
		(element) => {
			const row = element as HTMLElement
			const actions = row.lastElementChild

			if (actions && actions !== row.firstElementChild && !actions.querySelector(".btr-ps-hide")) {
				actions.prepend(hideButton(row))
			}

			if (row.parentElement) {
				lists.add(row.parentElement)
			}

			// React reuses rows for other servers, which changes these.
			const attributeFilter = ["data-btr-private-server-id", "data-btr-private-server-owner"]
			observe(row, { attributes: true, attributeFilter }, schedule, { signal })
			schedule()
		},
		{ signal },
	)

	const stop = SETTINGS.onChange(HIDDEN, schedule)
	signal.addEventListener("abort", stop, { once: true })
}

export const hidePrivateServersFeature = defineFeature({
	id: "hidePrivateServers",
	settings: ["gamedetails.enabled", "gamedetails.hidePrivateServers"],
	pages: "gamedetails",
	live: false,
	run: (ctx) => initHidePrivateServers(ctx.signal),
})
