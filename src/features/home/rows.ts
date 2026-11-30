import { emit } from "@/dom/btrEvents"
import { defineFeature } from "@/runtime/define"
import { html } from "@/dom/html"
import { injectScript } from "@/platform/messaging"
import { isKey, isRecord, isText } from "@/platform/pageInput"
import { btrLocalStorage } from "@/platform/localStorage"
import { HOME_ROWS_KEY } from "@/features/home/rowKeys"
import { req } from "@/dom/query"
import { on } from "@/dom/events"

type KnownRows = Record<string, { title: string; subtitle: unknown }>

const rememberRows = (rows: unknown) => {
	const known = btrLocalStorage.getItem<KnownRows>(HOME_ROWS_KEY) ?? {}
	let changed = false

	for (const row of Array.isArray(rows) ? rows.slice(0, 200) : []) {
		if (!isRecord(row) || !isKey(row["id"]) || !isText(row["title"]) || !isText(row["subtitle"] ?? "")) {
			continue
		}

		if (
			row["id"] &&
			row["title"] &&
			(known[row["id"]]?.title !== row["title"] || known[row["id"]]?.subtitle !== row["subtitle"])
		) {
			known[row["id"]] = { title: row["title"], subtitle: row["subtitle"] }
			changed = true
		}
	}

	if (changed) {
		btrLocalStorage.setItem(HOME_ROWS_KEY, known)
	}
}

// One listener serves the whole document; the page world sends every row it draws.
let recording = false

/** Remembers Home's rows, so the settings can list them to reorder and hide. */
export const homeRowsFeature = defineFeature({
	id: "homeRows",
	pages: "home",
	page: { name: "homeRows", eager: true },
	run() {
		if (!recording) {
			recording = true
			injectScript.listen("homeRows", rememberRows)
		}
	},
})

/** Under Home's rows: how many are hidden, with a way to the settings that hid them. */
export const hiddenRowsNoteFeature = defineFeature({
	id: "hiddenRowsNote",
	pages: "home",
	run(ctx) {
		let hidden: unknown = []

		try {
			hidden = JSON.parse(ctx.settings.get("home.hiddenRows") || "[]")
		} catch {}

		if (!Array.isArray(hidden) || !hidden.length) {
			return
		}

		const count = hidden.length

		ctx.watch<HTMLElement>(
			".game-home-page-container",
			(container) => {
				if (container.querySelector(":scope > .btr-hidden-rows")) {
					return
				}

				const note = html`<div class="btr-hidden-rows text-label">
					${count === 1 ? "1 row hidden" : `${count} rows hidden`} ·
					<button type="button" class="btr-hidden-rows-manage">Manage</button>
				</div>`

				on(req(note, "button"), "click", () => emit("btr-open-settings", "home"))
				container.append(note)
			},
			{ once: true },
		)
	},
})
