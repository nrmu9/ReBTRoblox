import { watch } from "@/core/hook"
import { html } from "@/core/html"
import { SETTINGS } from "@/feat/settings"

// Private Server Grid and Pin Private Servers, on Roblox's private server list
// of a game page. The page world puts each server's id on its row
// (src/entries/inject/serverCards.ts); the rest is layout, done with classes on
// the rows and their list, so Roblox's own order and markup stay as they are.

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

/**
 * The rows sit in one list with Roblox's banner and Create row before them.
 * Those stay first, pinned servers come next, then the rest, by CSS order.
 */
const markList = (list: Element, grid: boolean) => {
	list.classList.add("btr-private-servers")
	list.classList.toggle("btr-private-grid", grid)

	let beforeRows = true

	// By index: Firefox content scripts can't iterate page DOM lists.
	for (let index = 0; index < list.children.length; index++) {
		const child = list.children[index]!
		beforeRows &&= !child.matches(ROW)
		child.classList.toggle("btr-private-head", beforeRows)
	}
}

const pinButton = (row: HTMLElement) => {
	const button = html<HTMLButtonElement>`<button type="button" class="${BUTTON} btr-private-pin">
		<div
			aria-hidden="true"
			class="absolute inset-[0] transition-colors group-hover/interactable:bg-[var(--color-state-hover)] group-active/interactable:bg-[var(--color-state-press)] group-disabled/interactable:bg-none"
		></div>
		<span class="flex items-center min-width-0 gap-xsmall">
			<span class="padding-y-xsmall text-truncate-end text-no-wrap btr-private-pin-label">Pin</span>
		</span>
	</button>`

	button.$on("click", (ev: MouseEvent) => {
		ev.preventDefault()
		ev.stopPropagation()

		// Read at the click: React may hand the row to another server.
		const id = row.dataset.btrPrivateServerId

		if (id) {
			togglePin(id)
		}
	})

	return button
}

const showPin = (row: HTMLElement, pins: Set<string>) => {
	const pinned = pins.has(row.dataset.btrPrivateServerId ?? "")
	row.classList.toggle("btr-private-pinned", pinned)

	const button = row.querySelector<HTMLButtonElement>(".btr-private-pin")

	if (button) {
		button.$req(".btr-private-pin-label").textContent = pinned ? "Unpin" : "Pin"
		button.title = pinned
			? "Stop keeping this server at the top"
			: "Keep this server at the top of the list"
		button.setAttribute("aria-pressed", String(pinned))
	}
}

export const initPrivateServers = (signal: AbortSignal) => {
	const grid = !!SETTINGS.get("gamedetails.privateServerGrid")
	const pin = !!SETTINGS.get("gamedetails.pinPrivateServers")

	if (!SETTINGS.get("gamedetails.serverList") || !(grid || pin)) {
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

	watch(
		ROW,
		(element) => {
			const row = element as HTMLElement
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
		},
		{ signal },
	)

	if (pin) {
		const stop = SETTINGS.onChange(PINS, showAll)
		signal.addEventListener("abort", stop, { once: true })
	}
}
