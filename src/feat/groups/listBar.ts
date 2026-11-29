import { html } from "@/core/html"

/** The row under "Search My Communities" that the pending tab and select mode share. */
export const groupsListBar = (search: Element): HTMLElement => {
	const existing = search.parentElement?.querySelector<HTMLElement>(":scope > .btr-groups-bar")

	if (existing) {
		return existing
	}

	const bar = html`<div class="btr-groups-bar flex flex-wrap items-center gap-small">
		<span class="btr-groups-bar-start flex items-center gap-small"></span>
		<span class="btr-groups-bar-end flex items-center gap-small"></span>
	</div>`

	search.after(bar)
	return bar
}

export const GROUPS_SEARCH = "[group-react-groups-list] .groups-list-new > .groups-list-search"
