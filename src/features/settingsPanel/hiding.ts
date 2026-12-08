import { toPlaceId } from "@/api/ids"
import { html } from "@/dom/html"
import { on } from "@/dom/events"
import { req } from "@/dom/query"
import { must } from "@/util"
import type { OpenSettingsModal } from "@/features/settingsPanel/state"
import { parseRobloxLink } from "@/features/social/parse"
import { getPlaceInfo } from "@/features/quickPlay/details"
import { hrefFor, namesFor, rememberName } from "@/features/hiding/names"
import {
	compileKeyword,
	entryKey,
	isCreator,
	parseKeywords,
	serializeKeywords,
	type HideEntry,
	type HideKind,
} from "@/features/hiding/rules"
import {
	hiddenEntries,
	keywordsText,
	onListsChange,
	setHidden,
	setKeywordsText,
	setShown,
	shownEntries,
} from "@/features/hiding/store"

const KIND_LABELS: Record<HideKind, string> = {
	game: "Game",
	asset: "Item",
	bundle: "Bundle",
	user: "Person, with their games and items",
	group: "Community, with its games and items",
}

const FALLBACK_NAMES: Record<HideKind, string> = {
	game: "Game",
	asset: "Item",
	bundle: "Bundle",
	user: "User",
	group: "Community",
}

const FIRST_ROWS = 25
const MORE_ROWS = 100

const addRow = (placeholder: string, button: string) =>
	html`<div class="btr-setting-row btr-setting-row-block btr-hiding-add">
		<div class="btr-hiding-add-controls">
			<input
				class="btr-exp-input"
				type="text"
				spellcheck="false"
				autocomplete="off"
				placeholder="${placeholder}"
				aria-label="${placeholder}"
			/>
			<button type="button" class="btr-settings-button">${button}</button>
		</div>
		<span class="btr-setting-desc btr-hiding-add-note" hidden></span>
	</div>`

/** The Hide sections' rows, wired up by setupHiding. */
export const hidingRows = {
	hiddenList: () => [
		html`<p class="btr-exp-intro">
			These don't show on Home, Charts, search or in the Marketplace, and neither do games and items by
			the people and communities here. To hide one, pick Hide on its page, in its ... menu or on a
			game's hover buttons.
		</p>`,
		html`<div class="btr-setting-card btr-hiding-hidden"></div>`,
	],

	hiddenKeywords: () =>
		html`<div
			class="btr-setting-row btr-setting-row-block btr-hiding-keywords-row"
			data-search="keywords words names regex pattern regular expression"
		>
			<div class="btr-setting-text">
				<label class="btr-setting-label" for="btr-hiding-keywords">Keywords</label>
				<span class="btr-setting-desc"
					>Games and items with one of these in their name are hidden. One per line, in any case.
					Write /pattern/ for a regular expression</span
				>
			</div>
			<textarea
				id="btr-hiding-keywords"
				class="btr-exp-input btr-hiding-keywords"
				rows="4"
				spellcheck="false"
				autocomplete="off"
			></textarea>
			<span class="btr-setting-desc btr-hiding-problems" hidden></span>
		</div>`,

	alwaysShown: () => [
		html`<p class="btr-exp-intro">
			Keywords never hide these games, or the games and items of these people and communities.
		</p>`,
		html`<div class="btr-setting-card btr-hiding-shown"></div>`,
	],
}

/** A game, item, person or community from a pasted link. Returns the reason as text when it isn't one. */
const entryFromLink = async (text: string): Promise<{ entry: HideEntry; name: string } | string> => {
	const trimmed = text.trim()
	const href = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
	const link = parseRobloxLink(href, href)

	if (!link) {
		return "That isn't a link to a Roblox game, item, person or community"
	}

	if (link.kind === "place") {
		const place = await getPlaceInfo(toPlaceId(link.id))

		if (!place) {
			return "Couldn't find that game"
		}

		rememberName({ kind: "game", id: place.universeId }, place.name, place.rootPlaceId)
		return { entry: { kind: "game", id: place.universeId }, name: place.name }
	}

	const entry: HideEntry = { kind: link.kind, id: link.id }
	const known = (await namesFor([entry])).get(entryKey(entry))

	return known ? { entry, name: known[0] } : "Couldn't find that on Roblox"
}

interface ListOptions {
	card: HTMLElement
	entries: () => HideEntry[]
	empty: string
	button: string
	remove: (entry: HideEntry) => void
	add: {
		placeholder: string
		button: string
		accepts: (entry: HideEntry) => string | null
		run: (entry: HideEntry) => boolean
	}
}

const setupList = (options: ListOptions) => {
	const { card } = options
	const add = addRow(options.add.placeholder, options.add.button)
	const input = req(add, "input")
	const note = req(add, ".btr-hiding-add-note")
	const rows = html`<div class="btr-hiding-rows"></div>`
	let limit = FIRST_ROWS
	let drawn = 0

	const say = (text: string) => {
		note.textContent = text
		note.hidden = !text
		input.classList.toggle("btr-exp-invalid", !!text)
	}

	const submit = async () => {
		if (!input.value.trim()) {
			return
		}

		const found = await entryFromLink(input.value)

		if (typeof found === "string") {
			say(found)
			return
		}

		const refused = options.add.accepts(found.entry)

		if (refused) {
			say(refused)
			return
		}

		rememberName(found.entry, found.name)

		if (!options.add.run(found.entry)) {
			say("The list is full. Remove some first")
			return
		}

		input.value = ""
		say("")
	}

	on(req(add, "button"), "click", () => void submit())
	on(input, "keydown", (ev: KeyboardEvent) => {
		if (ev.key === "Enter") {
			ev.preventDefault()
			void submit()
		}
	})
	on(input, "input", () => say(""))

	const draw = async () => {
		const build = ++drawn
		const entries = options.entries()
		const shown = entries.slice(0, limit)
		const names = await namesFor(shown)

		if (build !== drawn) {
			return
		}

		const list = shown.map((entry) => {
			const known = names.get(entryKey(entry))
			const href = hrefFor(entry, known)
			const row = html`<div class="btr-setting-row">
				<div class="btr-setting-text">
					<a class="btr-setting-label"
						>${known?.[0] || `${FALLBACK_NAMES[entry.kind]} ${entry.id}`}</a
					>
					<span class="btr-setting-desc">${KIND_LABELS[entry.kind]}</span>
				</div>
				<button type="button" class="btr-settings-button">${options.button}</button>
			</div>`

			if (href) {
				req(row, "a").setAttribute("href", href)
			}

			on(req(row, "button"), "click", () => options.remove(entry))
			return row
		})

		if (!entries.length) {
			list.push(
				html`<div class="btr-setting-row">
					<span class="btr-setting-desc">${options.empty}</span>
				</div>`,
			)
		} else if (entries.length > shown.length) {
			const more = html`<div class="btr-setting-row">
				<span class="btr-setting-desc btr-setting-text"
					>${`${entries.length - shown.length} more`}</span
				>
				<button type="button" class="btr-settings-button">Show more</button>
			</div>`

			on(req(more, "button"), "click", () => {
				limit += MORE_ROWS
				void draw()
			})
			list.push(more)
		}

		rows.replaceChildren(...list)
	}

	card.replaceChildren(add, rows)
	void draw()
	return draw
}

const setupKeywords = (page: HTMLElement) => {
	const area = req(page, "textarea.btr-hiding-keywords")
	const problems = req(page, ".btr-hiding-problems")
	let timer: ReturnType<typeof setTimeout> | undefined

	const check = () => {
		const found = parseKeywords(area.value)
			.map(compileKeyword)
			.filter((keyword) => keyword.problem)
			.map((keyword) => `${keyword.text}: ${keyword.problem}`)

		problems.textContent = found.join("\n")
		problems.hidden = !found.length
		area.classList.toggle("btr-exp-invalid", found.length > 0)
	}

	const fill = () => {
		area.value = keywordsText()
		check()
	}

	const save = () => {
		clearTimeout(timer)
		setKeywordsText(serializeKeywords(parseKeywords(area.value)))
	}

	area.placeholder = "obby\n/^free robux/i"

	on(area, "input", () => {
		check()
		clearTimeout(timer)
		timer = setTimeout(save, 500)
	})

	on(area, "blur", () => {
		save()
		fill()
	})

	onListsChange(() => {
		if (document.activeElement !== area) {
			fill()
		}
	})

	fill()
}

export const setupHiding = (modal: OpenSettingsModal) => {
	const page = must(modal.contentDivs["general"], "general page")

	const drawHidden = setupList({
		card: req(page, ".btr-hiding-hidden"),
		entries: hiddenEntries,
		empty: "Nothing hidden yet.",
		button: "Unhide",
		remove: (entry) => setHidden(entry, false),
		add: {
			placeholder: "Paste a link to a game, item, person or community",
			button: "Hide",
			accepts: () => null,
			run: (entry) => setHidden(entry, true),
		},
	})

	const drawShown = setupList({
		card: req(page, ".btr-hiding-shown"),
		entries: shownEntries,
		empty: "Nothing yet.",
		button: "Remove",
		remove: (entry) => setShown(entry, false),
		add: {
			placeholder: "Paste a link to a game, person or community",
			button: "Add",
			accepts: (entry) =>
				entry.kind === "game" || isCreator(entry)
					? null
					: "Only games, people and communities go here",
			run: (entry) => setShown(entry, true),
		},
	})

	onListsChange(() => {
		void drawHidden()
		void drawShown()
	})

	setupKeywords(page)
}
