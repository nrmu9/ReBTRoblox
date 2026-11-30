import { defineFeature } from "@/runtime/define"
import { STATE_LAYER } from "@/ui/stateLayer"
import { html } from "@/dom/html"
import { SETTINGS } from "@/platform/settings"
import { req } from "@/dom/query"
import { on } from "@/dom/events"
import { must } from "@/util"

// Rows are tagged by inject/serverCards.ts; layout is all CSS, leaving Roblox's markup.

const ROW = "[data-btr-private-server-id]"
const PINS = "gamedetails.pinnedPrivateServers"

const BUTTON =
	"foundation-web-button relative clip group/interactable focus-visible:outline-focus disabled:outline-none cursor-pointer flex items-center justify-center stroke-none padding-y-none select-none radius-medium text-label-small height-800 padding-x-small bg-action-standard content-action-standard"

const readPins = (): Set<string> => {
	try {
		const list: unknown = JSON.parse(SETTINGS.get(PINS) || "[]")
		return new Set(Array.isArray(list) ? list.map(String) : [])
	} catch {
		return new Set()
	}
}

const togglePin = (id: string) => {
	const pins = readPins()

	if (!pins.delete(id)) {
		pins.add(id)
	}

	SETTINGS.set(PINS, pins.size ? JSON.stringify([...pins]) : "")
}

/** Roblox's banner and Create row share the list and must stay first. */
const markList = (list: Element, grid: boolean) => {
	list.classList.add("btr-private-servers")
	list.classList.toggle("btr-private-grid", grid)

	let beforeRows = true

	// By index: Firefox content scripts can't iterate page DOM lists.
	for (let index = 0; index < list.children.length; index++) {
		const child = must(list.children[index], "row")
		beforeRows &&= !child.matches(ROW)
		child.classList.toggle("btr-private-head", beforeRows)
	}
}

const pinButton = (row: HTMLElement) => {
	const button = html<HTMLButtonElement>`<button type="button" class="${BUTTON} btr-private-pin">
		<div aria-hidden="true" class="${STATE_LAYER}"></div>
		<span class="flex items-center min-width-0 gap-xsmall">
			<span class="padding-y-xsmall text-truncate-end text-no-wrap btr-private-pin-label">Pin</span>
		</span>
	</button>`

	on(button, "click", (ev: MouseEvent) => {
		ev.preventDefault()
		ev.stopPropagation()

		// Read at the click: React may hand the row to another server.
		const id = row.dataset["btrPrivateServerId"]

		if (id) {
			togglePin(id)
		}
	})

	return button
}

const showPin = (row: HTMLElement, pins: Set<string>) => {
	const pinned = pins.has(row.dataset["btrPrivateServerId"] ?? "")
	row.classList.toggle("btr-private-pinned", pinned)

	const button = row.querySelector<HTMLButtonElement>(".btr-private-pin")

	if (button) {
		req(button, ".btr-private-pin-label").textContent = pinned ? "Unpin" : "Pin"
		button.title = pinned
			? "Stop keeping this server at the top"
			: "Keep this server at the top of the list"
		button.setAttribute("aria-pressed", String(pinned))
	}
}

export const privateServerListFeature = defineFeature({
	id: "privateServerList",
	settings: ["gamedetails.enabled", "gamedetails.serverList"],
	pages: "gamedetails",
	live: false,
	run(ctx) {
		const grid = !!ctx.settings.get("gamedetails.privateServerGrid")
		const pin = !!ctx.settings.get("gamedetails.pinPrivateServers")

		if (!(grid || pin)) {
			return
		}

		const rows = new Set<HTMLElement>()

		const showAll = () => {
			const pins = readPins()

			for (const row of rows) {
				if (row.isConnected) {
					showPin(row, pins)
				} else {
					rows.delete(row)
				}
			}
		}

		ctx.watch<HTMLElement>(ROW, (row) => {
			const list = row.parentElement

			if (list) {
				markList(list, grid)
			}

			if (!pin) {
				return
			}

			// Beside Join, in the box Roblox keeps the row's buttons in.
			row.querySelector("button")?.parentElement?.parentElement?.prepend(pinButton(row))
			rows.add(row)
			showPin(row, readPins())
		})

		if (pin) {
			ctx.onSettingChange(PINS, showAll)
		}
	},
})
