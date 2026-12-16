import { defineFeature } from "@/runtime/define"
import { isId } from "@/platform/pageInput"
import { routePlaceId } from "@/features/game/dom"
import { observe, watch } from "@/dom/watch"
import { html } from "@/dom/html"
import { on } from "@/dom/events"
import { req } from "@/dom/query"
import type { ServerJoinInfo } from "@/platform/messages"
import { getCachedServerDetails, onServerDetails, regionLabel } from "@/features/servers/serverDetails"
import { injectScript } from "@/platform/messaging"
import { pageEvent } from "@/platform/pageEvents"
import { asCount, oneOf, shape } from "@/api/check"
import { getPlaceVersions } from "@/features/game/placeVersion"
import {
	isUptimeChoice,
	SCAN_STATES,
	scanText,
	UPTIME_CHOICES,
	uptimeOrder,
	uptimePasses,
	versionPasses,
	type ServerFilter,
	type UptimeChoice,
} from "@/features/servers/filterRules"
import { joinInfoOf, locationOf } from "@/features/servers/format"
import { must } from "@/util"
import type { BtrClass } from "@/ui/types"
import type { PlaceId } from "@/api/ids"

// Reads what the cards already looked up. The page world looks up the servers on other pages.

const PUBLIC_SERVERS = "#rbx-public-running-games"

const serverScanEvent = pageEvent("serverScan", {
	nullable: shape({ state: oneOf(SCAN_STATES), checked: asCount, matches: asCount, unknown: asCount }),
})

export interface FilterOptions {
	region: boolean
	uptime: boolean
	version: boolean
}

type Dropdowns = typeof import("@/ui/dropdown")

/** Labelled like Roblox's Sort By beside it, with the dropdown that one becomes. */
const selectGroup = (ui: Dropdowns, className: BtrClass, label: string) => {
	const group = html`<div class="select-group btr-server-filter ${className}">
		<span class="select-label text-label">${label}</span>
	</div>`

	group.append(ui.dropdown({ label, size: "medium", className: "btr-server-dropdown" }).element)
	return group
}

/** Roblox's own Sort By becomes the same dropdown. Its select stays as the value React reads. */
const initServerControls = (ui: Dropdowns, signal: AbortSignal) => {
	watch(
		`${PUBLIC_SERVERS} .server-list-options .rbx-select-group > select:not(.btr-picker-model)`,
		(select) => {
			const label = select.closest(".select-group")?.querySelector(".select-label")?.textContent?.trim()
			const shown = ui.dropdownFor(select, {
				label: label || "Sort by",
				size: "medium",
				className: "btr-server-dropdown",
				signal,
			})

			select.parentElement?.after(shown.element)
		},
		{ signal },
	)
}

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

const addFilters = (
	ui: Dropdowns,
	placeId: PlaceId,
	options: HTMLElement,
	wanted: FilterOptions,
	signal: AbortSignal,
) => {
	const section = options.closest(PUBLIC_SERVERS)

	if (!section || options.querySelector(".btr-server-filter")) {
		return
	}

	const region = wanted.region ? selectGroup(ui, "btr-region-filter", "Region") : null
	const uptime = wanted.uptime ? selectGroup(ui, "btr-uptime-filter", "Uptime") : null
	const version = wanted.version ? selectGroup(ui, "btr-version-filter", "Version") : null
	const regionSelect = region && req(region, "select")
	const uptimeSelect = uptime && req(uptime, "select")
	const versionSelect = version && req(version, "select")

	if (uptimeSelect) {
		setOptions(uptimeSelect, UPTIME_CHOICES)
	}

	// Their own row under Sort By, since one line can't fit them beside it.
	const row = html`<div class="btr-server-filters"></div>`
	row.append(...[region, uptime, version].filter((group) => group !== null))
	options.append(row)

	const empty = html`<p class="btr-server-filter-empty text-label">No servers match the filters</p>`

	const scan = html`<div class="btr-server-scan" hidden>
		<span class="btr-server-scan-text text-label"></span>
		<button type="button" class="btn-control-xs btr-server-scan-button"></button>
	</div>`
	const scanButton = req(scan, "button")
	let scanAction: "stop" | "continue" = "stop"
	options.append(scan)

	on(scanButton, "click", () => injectScript.send("setServerScan", scanAction))

	injectScript.listen(
		serverScanEvent,
		(status) => {
			const was = scan.hidden
			scan.hidden = !status

			if (status) {
				scanAction = status.state === "looking" ? "stop" : "continue"
				req(scan, ".btr-server-scan-text").textContent = scanText(status)
				scanButton.textContent = scanAction === "stop" ? "Stop" : "Continue"
				scanButton.hidden = status.state === "done" || status.state === "paused"
			}

			if (was !== scan.hidden) {
				apply()
			}
		},
		{ signal },
	)

	// Kept across pages, so the choices don't shrink to what one page has.
	const regions = new Set<string>()
	const versionsSeen = new Set<number>()
	let latest = 0
	let askedLatest = false

	const apply = () => {
		const list = section.querySelector(".rbx-public-game-server-item-container")

		if (!list) {
			return
		}

		const items = list.querySelectorAll<HTMLElement>(":scope > li")
		const rows: Array<{ item: HTMLElement; label: string; info: ServerJoinInfo | undefined }> = []

		// By index because Firefox content scripts can't iterate page DOM lists.
		for (let index = 0; index < items.length; index++) {
			const item = must(items[index], "server")
			const jobId = item.querySelector<HTMLElement>("[data-btr-instance-id]")?.dataset["btrInstanceId"]
			const details = jobId ? getCachedServerDetails(jobId) : null
			const label = regionLabel(locationOf(details))
			const info = joinInfoOf(details)

			if (label) {
				regions.add(label)
			}

			if (info?.placeVersion) {
				versionsSeen.add(info.placeVersion)
			}

			rows.push({ item, label, info })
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

			// Only the latest means nothing until a version is known.
			const latestChoice = versionsSeen.size || versionSelect.value === "latest"

			setOptions(versionSelect, [
				["", "Any"],
				...(latestChoice ? [["latest", "Only the latest"] as const] : []),
				...[...versionsSeen]
					.toSorted((a, b) => b - a)
					.map((number) => [String(number), `Version ${number}`] as const),
			])
		}

		// The line above the list already says how many match.
		if (shown || !rows.length || !scan.hidden) {
			empty.remove()
		} else if (empty.previousElementSibling !== list) {
			list.after(empty)
		}
	}

	const currentFilter = (): ServerFilter => ({
		region: regionSelect?.value ?? "",
		uptime: uptimeSelect && isUptimeChoice(uptimeSelect.value) ? uptimeSelect.value : "",
		version: versionSelect?.value ?? "",
		latest: Math.max(latest, ...versionsSeen),
	})

	// The page world pages through the servers that pass, so the filters cover every page.
	const sendFilter = () => injectScript.send("setServerFilter", currentFilter())

	for (const select of [regionSelect, uptimeSelect, versionSelect]) {
		if (select) {
			on(select, "change", () => {
				apply()
				sendFilter()
			})
		}
	}

	let seenFrame = 0

	// Servers looked up for the filter but not shown still add their region and version.
	onServerDetails((details) => {
		const label = regionLabel(locationOf(details))
		const version = joinInfoOf(details)?.placeVersion
		const before = regions.size + versionsSeen.size

		if (label) {
			regions.add(label)
		}

		if (version) {
			versionsSeen.add(version)
		}

		if (regions.size + versionsSeen.size !== before && !seenFrame) {
			seenFrame = requestAnimationFrame(() => {
				seenFrame = 0
				apply()
			})
		}
	}, signal)

	// The newest version servers run may not be on this page. Roblox knows the place's.
	if (versionSelect) {
		on(versionSelect, "change", async () => {
			if (versionSelect.value !== "latest" || askedLatest) {
				return
			}

			askedLatest = true
			latest = (await getPlaceVersions([placeId])).get(placeId) ?? 0
			apply()
			sendFilter()
		})
	}

	const ours = (node: Node) =>
		node === empty ||
		(node instanceof Element && !!node.closest(".btr-server-filters, .btr-server-scan, .btr-picker"))

	let frame = 0

	// Roblox rerenders the list on every page, sort and refresh, and lookups arrive one by one.
	const onMutations = (mutations: MutationRecord[]) => {
		const theirs = mutations.some((mutation) => {
			// Sliced by index because Firefox content scripts can't iterate page DOM lists.
			const nodes: Node[] = [
				...Array.prototype.slice.call(mutation.addedNodes),
				...Array.prototype.slice.call(mutation.removedNodes),
			]

			return !ours(mutation.target) && !(nodes.length && nodes.every(ours))
		})

		if (theirs && !frame) {
			frame = requestAnimationFrame(() => {
				frame = 0

				if (!signal.aborted) {
					apply()
				}
			})
		}
	}

	observe(section, { childList: true, subtree: true, characterData: true }, onMutations, { signal })

	apply()
}

export const initServerFilters = (
	ui: Dropdowns,
	placeId: PlaceId,
	wanted: FilterOptions,
	signal: AbortSignal,
) => {
	if (!wanted.region && !wanted.uptime && !wanted.version) {
		return
	}

	watch(
		`${PUBLIC_SERVERS} .server-list-options`,
		(options) => options instanceof HTMLElement && addFilters(ui, placeId, options, wanted, signal),
		{ signal },
	)
}

const REGION_CHOICES = ["region", "both", "combined"]

export const serverFiltersFeature = defineFeature({
	id: "serverFilters",
	settings: "gamedetails.enabled",
	pages: "gamedetails",
	live: false,
	async run(ctx) {
		const placeId = routePlaceId(ctx)
		const get = ctx.settings.get
		const cards = !!get("gamedetails.serverList")
		const filters = !!get("gamedetails.serverFilters")

		// Drawn as an icon by the css, so its name shows on hover.
		ctx.watch<HTMLElement>(
			".server-list-container-header .rbx-refresh",
			(refresh) => (refresh.title = "Refresh"),
		)

		const ui = await import("@/ui/dropdown")

		if (ctx.signal.aborted) {
			return
		}

		initServerControls(ui, ctx.signal)

		if (!isId(placeId)) {
			return
		}

		initServerFilters(
			ui,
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
