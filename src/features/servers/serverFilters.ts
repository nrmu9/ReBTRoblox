import { defineFeature } from "@/runtime/define"
import { isId } from "@/platform/pageInput"
import { routePlaceId } from "@/features/game/dom"
import { observe, watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { on } from "@/dom/events"
import { req } from "@/dom/query"
import type { ServerJoinInfo } from "@/platform/messages"
import { getCachedServerDetails, regionLabel } from "@/features/servers/serverDetails"
import { getPlaceVersions } from "@/features/game/placeVersion"
import {
	isUptimeChoice,
	UPTIME_CHOICES,
	uptimeOrder,
	uptimePasses,
	versionPasses,
	type UptimeChoice,
} from "@/features/servers/filterRules"
import { must } from "@/util"

// Reads what the cards already looked up, so filtering asks Roblox for nothing more.

const PUBLIC_SERVERS = "#rbx-public-running-games"

export interface FilterOptions {
	region: boolean
	uptime: boolean
	version: boolean
}

const selectGroup = (className: string, label: string) =>
	html`<div class="select-group btr-server-filter ${className}">
		<label class="select-label text-label">${label}</label>
		<div class="rbx-select-group select-group">
			<select class="input-field rbx-select select-option"></select>
			<span class="icon-arrow icon-down-16x16"></span>
		</div>
	</div>`

const setOptions = (select: HTMLSelectElement, options: ReadonlyArray<readonly [string, string]>) => {
	const have = Array.prototype.map.call(select.options, (option: HTMLOptionElement) => option.value)

	if (have.join("\n") === options.map(([value]) => value).join("\n")) {
		return
	}

	const value = select.value
	select.replaceChildren(
		...options.map(([optionValue, text]) => {
			const option = document.createElement("option")
			option.value = optionValue
			option.textContent = text
			return option
		}),
	)
	select.value = value
}

const addFilters = (placeId: number, options: HTMLElement, wanted: FilterOptions, signal: AbortSignal) => {
	const section = options.closest(PUBLIC_SERVERS)

	if (!section || options.querySelector(".btr-server-filter")) {
		return
	}

	const region = wanted.region ? selectGroup("btr-region-filter", "Region") : null
	const uptime = wanted.uptime ? selectGroup("btr-uptime-filter", "Uptime") : null
	const version = wanted.version ? selectGroup("btr-version-filter", "Version") : null
	const regionSelect = region && req(region, "select")
	const uptimeSelect = uptime && req(uptime, "select")
	const versionSelect = version && req(version, "select")

	if (uptimeSelect) {
		setOptions(uptimeSelect, UPTIME_CHOICES)
	}

	// A row of their own under Sort By, which one line can't fit beside them.
	const row = html`<div class="btr-server-filters"></div>`
	row.append(...[region, uptime, version].filter((group) => group !== null))
	options.append(row)

	const empty = html`<p class="btr-server-filter-empty text-label">
		No servers on this page match the filters
	</p>`

	const versionsSeen = new Set<number>()
	let latest = 0
	let askedLatest = false

	const apply = () => {
		const list = section.querySelector(".rbx-public-game-server-item-container")

		if (!list) {
			return
		}

		const items = list.querySelectorAll<HTMLElement>(":scope > li")
		const regions = new Set<string>()
		const rows: Array<{ item: HTMLElement; label: string; info: ServerJoinInfo | undefined }> = []

		// By index: Firefox content scripts can't iterate page DOM lists.
		for (let index = 0; index < items.length; index++) {
			const item = must(items[index], "server")
			const jobId = item.querySelector<HTMLElement>("[data-btr-instance-id]")?.dataset["btrInstanceId"]
			const details = jobId ? getCachedServerDetails(jobId) : null
			const label = regionLabel(details?.location)

			if (label) {
				regions.add(label)
			}

			if (details?.info?.placeVersion) {
				versionsSeen.add(details.info.placeVersion)
			}

			rows.push({ item, label, info: details?.info })
		}

		const uptimeChoice: UptimeChoice =
			uptimeSelect && isUptimeChoice(uptimeSelect.value) ? uptimeSelect.value : ""
		const versionChoice = versionSelect?.value ?? ""
		const newest = Math.max(latest, ...versionsSeen)
		const now = Date.now()
		let shown = 0

		for (const { item, label, info } of rows) {
			// A server not looked up has no region, so choosing one hides it, as before.
			const hide =
				(!!regionSelect?.value && label !== regionSelect.value) ||
				!uptimePasses(info?.startedAt, now, uptimeChoice) ||
				!versionPasses(info?.placeVersion, versionChoice, newest)

			item.classList.toggle("btr-server-filtered", hide)
			shown += hide ? 0 : 1
		}

		const order = uptimeOrder(
			rows.map(({ info }) => info?.startedAt ?? null),
			uptimeChoice,
		)
		const sorting = uptimeChoice === "newest" || uptimeChoice === "oldest"
		list.classList.toggle("btr-server-sorted", sorting)
		rows.forEach(({ item }, index) => (item.style.order = sorting ? String(order[index]) : ""))

		if (regionSelect) {
			// The chosen region stays listed even when this page has none of it.
			if (regionSelect.value) {
				regions.add(regionSelect.value)
			}

			setOptions(regionSelect, [
				["", "All regions"],
				...[...regions].toSorted().map((name) => [name, name] as const),
			])
		}

		if (versionSelect) {
			if (versionSelect.value && versionSelect.value !== "latest") {
				versionsSeen.add(Number(versionSelect.value))
			}

			setOptions(versionSelect, [
				["", "Any"],
				["latest", "Only the latest"],
				...[...versionsSeen]
					.toSorted((a, b) => b - a)
					.map((number) => [String(number), `Version ${number}`] as const),
			])
		}

		if (shown || !rows.length) {
			empty.remove()
		} else if (empty.previousElementSibling !== list) {
			list.after(empty)
		}
	}

	for (const select of [regionSelect, uptimeSelect, versionSelect]) {
		if (select) {
			on(select, "change", apply)
		}
	}

	// The newest version servers run may not be on this page; Roblox knows the place's.
	if (versionSelect) {
		on(versionSelect, "change", async () => {
			if (versionSelect.value !== "latest" || askedLatest) {
				return
			}

			askedLatest = true
			latest = (await getPlaceVersions([placeId])).get(placeId) ?? 0
			apply()
		})
	}

	const ours = (node: Node) =>
		node === empty || (node instanceof Element && !!node.closest(".btr-server-filters"))

	// Roblox rerenders the list on every page, sort and refresh, and lookups arrive one by one.
	const onMutations = (mutations: MutationRecord[]) => {
		const theirs = mutations.some((mutation) => {
			// Sliced by index: Firefox content scripts can't iterate page DOM lists.
			const nodes: Node[] = [
				...Array.prototype.slice.call(mutation.addedNodes),
				...Array.prototype.slice.call(mutation.removedNodes),
			]

			return !ours(mutation.target) && !(nodes.length && nodes.every(ours))
		})

		if (theirs) {
			apply()
		}
	}

	observe(section, { childList: true, subtree: true, characterData: true }, onMutations, { signal })

	apply()
}

export const initServerFilters = (placeId: number, wanted: FilterOptions, signal: AbortSignal) => {
	if (!wanted.region && !wanted.uptime && !wanted.version) {
		return
	}

	watch(
		`${PUBLIC_SERVERS} .server-list-options`,
		(options) => addFilters(placeId, options as HTMLElement, wanted, signal),
		{ signal },
	)
}

const REGION_CHOICES = ["region", "both", "combined"]

export const serverFiltersFeature = defineFeature({
	id: "serverFilters",
	settings: "gamedetails.enabled",
	pages: "gamedetails",
	live: false,
	run(ctx) {
		const placeId = routePlaceId(ctx)
		const get = ctx.settings.get
		const cards = !!get("gamedetails.serverList")
		const filters = !!get("gamedetails.serverFilters")

		if (!isId(placeId)) {
			return
		}

		initServerFilters(
			placeId,
			{
				region:
					!!get("gamedetails.serverTools") &&
					REGION_CHOICES.includes(get("gamedetails.showServerRegion")),
				uptime: filters && cards && !!get("gamedetails.serverUptime"),
				version: filters && cards && !!get("gamedetails.serverVersion"),
			},
			ctx.signal,
		)
	},
})
