import { html } from "@/core/html"
import { watch } from "@/core/watch"
import { btrLocalStorage } from "@/core/storage"
import { SETTINGS } from "@/feat/settings"
import { addToHistory, parseHistory, type HistoryEntry } from "@/feat/quickSearch/match"

const HISTORY_KEY = "searchHistory"
export const HISTORY_SIZE = 8

const LANDING_FEED = '#search-landing-root [data-testid="SearchLandingPageOmniFeedTestId"]'

const historyOn = () => SETTINGS.get("general.fastSearchHistory") !== false

export const readHistory = (): HistoryEntry[] => {
	try {
		return parseHistory(btrLocalStorage.getItem(HISTORY_KEY), HISTORY_SIZE)
	} catch {
		return []
	}
}

export const rememberSearch = (entry: HistoryEntry): void => {
	if (historyOn() && entry.label.trim()) {
		btrLocalStorage.setItem(HISTORY_KEY, addToHistory(readHistory(), entry, HISTORY_SIZE))
	}
}

const chip = (entry: HistoryEntry) => {
	const link = html<HTMLAnchorElement>`<a class="btr-qs-chip" href="${entry.url}" title="${entry.label}">
		<span
			class="btr-qs-chip-body bg-shift-300 content-action-utility relative clip group/interactable flex items-center gap-xsmall radius-circle padding-left-medium padding-right-medium height-800 text-label-medium"
		>
			<span
				aria-hidden="true"
				class="absolute inset-[0] transition-colors group-hover/interactable:bg-[var(--color-state-hover)] group-active/interactable:bg-[var(--color-state-press)]"
			></span>
			<span class="btr-qs-chip-label text-no-wrap text-truncate-end">${entry.label}</span>
		</span>
	</a>`

	const label = link.querySelector(".btr-qs-chip-label")

	if (entry.thumb) {
		label?.before(
			html`<img
				class="btr-qs-chip-thumb ${entry.kind === "user" ? "radius-circle" : "radius-small"}"
				src="${entry.thumb}"
				alt=""
			/>`,
		)
	} else {
		label?.before(
			html`<span
				class="btr-qs-chip-icon icon ${entry.icon ?? "icon-regular-magnifying-glass"}"
			></span>`,
		)
	}

	link.addEventListener("click", () => rememberSearch(entry))
	return link
}

const section = (entries: readonly HistoryEntry[]) => {
	const root = html`<div class="btr-qs-history">
		<div class="game-sort-header-container btr-qs-history-header">
			<div class="container-header">
				<h2 class="sort-header"><span>Recent searches</span></h2>
			</div>
			<button type="button" class="btr-qs-history-clear text-label-medium content-muted">Clear</button>
		</div>
		<div class="btr-qs-history-chips"></div>
	</div>`

	root.querySelector(".btr-qs-history-chips")?.append(...entries.map(chip))

	const clear = root.querySelector(".btr-qs-history-clear")
	// Keeps the search box focused, so the panel stays open.
	clear?.addEventListener("mousedown", (ev) => ev.preventDefault())
	clear?.addEventListener("click", () => {
		btrLocalStorage.removeItem(HISTORY_KEY)
		root.remove()
	})

	return root
}

const showHistory = (feed: Element) => {
	const entries = historyOn() ? readHistory() : []

	feed.querySelector(":scope > .btr-qs-history")?.remove()

	if (entries.length) {
		feed.append(section(entries))
	}
}

/** Roblox keeps the panel between searches, so it is redrawn each time the box gets focus. */
export const refreshSearchHistory = (): void => {
	for (const feed of Array.from(document.querySelectorAll(LANDING_FEED))) {
		showHistory(feed)
	}
}

/** Adds your recent searches to the panel Roblox opens on an empty, focused search box. */
export const watchSearchHistory = (): void => {
	watch(LANDING_FEED, showHistory)
}
