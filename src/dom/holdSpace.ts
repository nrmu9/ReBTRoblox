import { btrLocalStorage } from "@/platform/localStorage"

// Space kept from the last visit, so what loads late doesn't push down what's under it.

const KEPT_FOR = 90 * 24 * 60 * 60e3
// What hasn't filled its space by then won't.
const HELD_FOR = 5000
// Still short of its usual height, it may be waiting for Roblox.
const HELD_LONGEST = 15000

const keyOf = (name: string) => `heldSpace-${name}`

/** The height `name` had when it last settled. */
export const heldSpace = (name: string): number => btrLocalStorage.getItem<number>(keyOf(name)) ?? 0

export const keepSpace = (name: string, height: number): void => {
	if (height > 0 && Math.abs(height - heldSpace(name)) > 1) {
		btrLocalStorage.setItem(keyOf(name), Math.round(height), { expires: Date.now() + KEPT_FOR })
	}
}

/** Gives `above` its usual height as a grid row of `holder`, so what's under it stays put while it loads. */
export const holdRow = (holder: HTMLElement, above: HTMLElement, name: string, signal: AbortSignal): void => {
	const { style } = holder
	const learn = () => keepSpace(name, above.offsetHeight)

	const stop = () => {
		clearTimeout(held)
		style.removeProperty("display")
		style.removeProperty("grid-template-rows")
		style.removeProperty("align-items")
	}

	const release = () => {
		learn()
		stop()
	}

	let held = setTimeout(() => {
		if (above.offsetHeight < heldSpace(name) - 1) {
			held = setTimeout(release, HELD_LONGEST - HELD_FOR)
		} else {
			release()
		}
	}, HELD_FOR)

	// Anything else in it would take the row.
	if (holder.firstElementChild === above && heldSpace(name)) {
		style.setProperty("display", "grid")
		style.setProperty("grid-template-rows", `minmax(${heldSpace(name)}px, auto)`)
		style.setProperty("align-items", "start")
	}

	signal.addEventListener("abort", stop, { once: true })
}
