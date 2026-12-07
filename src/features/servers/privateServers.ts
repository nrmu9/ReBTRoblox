import { defineFeature } from "@/runtime/define"
import { glyphButton, setGlyph } from "@/ui/button"
import { SETTINGS } from "@/platform/settings"
import { on } from "@/dom/events"
import { must } from "@/util"

// Rows are tagged by inject/serverCards.ts; layout is all CSS, leaving Roblox's markup.

const ROW = "[data-btr-private-server-id]"
const PINS = "gamedetails.pinnedPrivateServers"

// Ids of servers long gone are never cleared otherwise; the oldest go first.
const MAX_PINS = 200

const PIN_LABEL = "Pin: keep this server at the top of the list"
const UNPIN_LABEL = "Unpin: stop keeping this server at the top"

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

	SETTINGS.set(PINS, pins.size ? JSON.stringify([...pins].slice(-MAX_PINS)) : "")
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
	// An icon button like Roblox's own beside it.
	const button = glyphButton({
		glyph: "pin",
		label: PIN_LABEL,
		size: "small",
		className: "btr-private-pin",
	})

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
		setGlyph(button, pinned ? "unpin" : "pin", pinned ? UNPIN_LABEL : PIN_LABEL)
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
		const unmarked = new Set<Element>()

		const markLists = () => {
			for (const list of unmarked) {
				markList(list, grid)
			}

			unmarked.clear()
		}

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

			// Once per batch of rows, as each mark walks the whole list.
			if (list) {
				if (!unmarked.size) {
					queueMicrotask(markLists)
				}

				unmarked.add(list)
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
