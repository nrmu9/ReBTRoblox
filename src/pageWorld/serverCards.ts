import { reactHook, type GlobalState } from "@/pageWorld/react"
import { isElement, type ReactElement } from "@/pageWorld/types"
import type { ServerDetails } from "@/platform/messages"
import {
	addressOf,
	formatUptime,
	fullBlock,
	joinInfoOf,
	performanceOf,
	SERVER_BLOCK_TEXT,
	serverBlock,
	unlocatedReason,
	type ServerBlock,
} from "@/features/servers/format"
import {
	placeName,
	placeTitle,
	playerFill,
	versionTag,
	widenRange,
	type VersionRange,
} from "@/features/servers/cardInfo"
import { FLAG_VIEWBOX, flagParts } from "@/features/servers/flags"
import { SECOND } from "@/util/time"

// Page world: a changed React render survives rerenders, where DOM changes would be undone.

const UPTIME_TICK = 30 * SECOND

/** Line height plus gap, as css/gamedetails.css sets them. */
const INFO_ROW_HEIGHT = 20

/** Roblox's GameInstanceCard props that the cards read, unchecked. */
export interface ServerCardProps {
	id?: string
	placeId?: number
	maxPlayers?: number
	currentPlayersCount?: number
	fps?: unknown
	ping?: unknown
	serverListType?: string
	gameServerStatus?: unknown
}

/** Read once at page start: hooks can't come and go between renders. */
export interface CardOptions {
	uptime: boolean
	version: boolean
	fullId: boolean
	fullIndicators: boolean
	performance: boolean
	misc: boolean
	address: boolean
}

export const cardOptions = (gamedetails: Record<string, unknown>): CardOptions | null =>
	gamedetails["serverList"]
		? {
				uptime: !!gamedetails["serverUptime"],
				version: !!gamedetails["serverVersion"],
				fullId: !!gamedetails["fullServerId"],
				fullIndicators: !!gamedetails["fullServerIndicators"],
				performance: !!gamedetails["serverPerformance"],
				misc: !!gamedetails["miscIndicators"],
				address: !!gamedetails["serverAddress"],
			}
		: null

/** Server Info's choice, which stands apart from Server List Modifications. */
export interface PlaceOptions {
	ping: boolean
	region: boolean
	countryOnly: boolean
}

export const placeOptions = (choice: unknown): PlaceOptions => {
	// Older versions stored a plain on or off.
	const value = choice === true ? "both" : typeof choice === "string" ? choice : "none"

	return {
		ping: value === "ping" || value === "both",
		region: value === "region" || value === "both" || value === "combined",
		countryOnly: value === "combined",
	}
}

let versionState: GlobalState<VersionRange> | null = null

const versionRange = () =>
	(versionState ??= reactHook.createGlobalState({ newest: 0, oldest: 0 } satisfies VersionRange))

export const noteServerVersion = (details: ServerDetails | null | undefined) => {
	const version = joinInfoOf(details)?.placeVersion

	if (!version) {
		return
	}

	const state = versionRange()
	const range = state.value

	if (version > range.newest || !range.oldest || version < range.oldest) {
		state.set(widenRange(range, version))
	}
}

export const useServerVersions = (): VersionRange => reactHook.useGlobalState(versionRange())

const clockListeners = new Set<(now: number) => void>()
let clock: ReturnType<typeof setInterval> | undefined

const onClockTick = (fn: (now: number) => void) => {
	clockListeners.add(fn)
	clock ??= setInterval(() => {
		const now = Date.now()
		clockListeners.forEach((listener) => listener(now))
	}, UPTIME_TICK)

	return () => {
		clockListeners.delete(fn)

		if (!clockListeners.size) {
			clearInterval(clock)
			clock = undefined
		}
	}
}

const Uptime = ({ startedAt }: { startedAt: number }) => {
	const [now, setNow] = React.useState(Date.now())

	React.useEffect(() => onClockTick(setNow), [])

	return formatUptime(now - startedAt)
}

const h = (type: unknown, props: Record<string, unknown> | null, ...children: unknown[]) =>
	React.createElement(type, props, ...children)

const icon = (name: string) => h("span", { className: `icon icon-${name}`, "aria-hidden": true })

const infoLine = (key: string, iconName: string, text: unknown, title?: string) =>
	h(
		"div",
		{ key, className: `btr-server-info-row btr-server-${key}`, title },
		icon(iconName),
		h("span", { className: "btr-server-info-text text-overflow" }, ...[text].flat()),
	)

const chip = (key: string, title: string | undefined, ...children: unknown[]) =>
	h("span", { key, className: `btr-server-chip btr-server-${key}`, title }, ...children)

const label = (text: string) => h("span", { className: "btr-server-chip-text" }, text)

const flag = (code: string) => {
	const parts = flagParts(code)

	if (!parts) {
		return h("span", { className: "btr-flag btr-flag-code", "aria-hidden": true }, code)
	}

	return h(
		"svg",
		{ className: "btr-flag", viewBox: FLAG_VIEWBOX, preserveAspectRatio: "none", "aria-hidden": true },
		...parts.map(([paint, d, width], index) =>
			width
				? h("path", { key: index, d, fill: "none", stroke: paint, strokeWidth: width })
				: h("path", { key: index, d, fill: paint }),
		),
	)
}

const BLOCK_ICON: Record<ServerBlock, string> = {
	full: "regular-person",
	held: "regular-person",
	paid: "regular-shopping-basket",
	private: "regular-lock-closed",
	ended: "regular-circle-slash",
	denied: "regular-circle-slash",
}

const blockOf = (
	props: ServerCardProps,
	details: ServerDetails | null,
	options: CardOptions,
): ServerBlock | null => {
	const block = details?.kind === "refused" ? serverBlock(details.status, details.message) : null
	const { maxPlayers = 0, currentPlayersCount = 0 } = props
	const full = fullBlock(currentPlayersCount, maxPlayers, block === "full")

	if (full) {
		return options.fullIndicators ? full : null
	}

	return block && options.misc ? block : null
}

const heldTitle = (props: ServerCardProps) =>
	`${props.currentPlayersCount ?? 0} of ${props.maxPlayers ?? 0} are in, but Roblox turned a join away. It holds the other slots for friends and players already joining`

const infoLines = (
	props: ServerCardProps,
	details: ServerDetails | null,
	options: CardOptions,
	versions: VersionRange,
	block: ServerBlock | null,
) => {
	const lines: unknown[] = []
	const info = joinInfoOf(details)

	if (options.uptime && info?.startedAt) {
		lines.push(
			infoLine(
				"uptime",
				"regular-clock",
				h(Uptime, { startedAt: info.startedAt }),
				`Running since ${new Date(info.startedAt).toLocaleString()}`,
			),
		)
	} else if (options.uptime && info) {
		// Keeps the card as tall as its neighbours, whose rows line up across the grid.
		lines.push(
			infoLine("uptime", "regular-clock", "Unknown", "Roblox didn't say when this server started"),
		)
	}

	if (options.version && info?.placeVersion) {
		const tag = versionTag(info.placeVersion, versions)

		lines.push(
			infoLine(
				"version",
				"regular-tag",
				[
					`Version ${info.placeVersion}`,
					tag &&
						h(
							"span",
							{
								key: "tag",
								className: `btr-server-version-tag btr-server-${tag.toLowerCase()}`,
							},
							tag,
						),
				],
				tag ? `The ${tag.toLowerCase()} version among the servers looked up here` : undefined,
			),
		)
	}

	if (block) {
		const title = block === "held" ? heldTitle(props) : undefined
		lines.push(infoLine("block", BLOCK_ICON[block], SERVER_BLOCK_TEXT[block], title))
	}

	return lines
}

const regionChip = (details: ServerDetails | null, countryOnly: boolean) => {
	if (details?.kind !== "located") {
		return chip(
			"region",
			details ? unlocatedReason(details) : "Looking up where this server is",
			icon("filled-globe-simplified"),
			label(details ? "Unknown" : "Loading"),
		)
	}

	const { location, address } = details
	const title = placeTitle(location) + (address ? ` (${address})` : "")
	return chip("region", title, flag(location.country.code), label(placeName(location, countryOnly)))
}

const placeChips = (
	props: ServerCardProps,
	details: ServerDetails | null,
	options: CardOptions | null,
	place: PlaceOptions,
) => {
	const chips: unknown[] = []
	const performance = options?.performance ? performanceOf(props.fps) : null

	if (performance) {
		chips.push(
			h(
				"span",
				{
					key: "performance",
					className: `btr-server-chip btr-server-performance${performance.low ? " btr-server-low" : ""}`,
					title: `Runs at ${Math.round(props.fps as number)} frames a second`,
				},
				icon(performance.low ? "filled-wifi-signal-poor" : "filled-wifi-signal-good"),
				`${performance.percent}%`,
			),
		)
	}

	// Roblox leaves the ping out for some servers.
	if (place.ping && typeof props.ping === "number" && props.ping >= 0) {
		chips.push(chip("ping", "Ping", `${props.ping}ms`))
	}

	if (place.region) {
		chips.push(regionChip(details, place.countryOnly))
	}

	return chips
}

/** Roblox's private server list uses a different card. Its rows are tagged for the content script. */
export const tagPrivateServerRows = () => {
	reactHook.hijackConstructor(
		(props) => "vipServerId" in props && "onJoinClick" in props,
		(target, thisArg, args) => {
			const result = target.apply(thisArg, args)
			const id = args[0]["vipServerId"]

			if (
				isElement(result) &&
				(typeof id === "number" || typeof id === "string") &&
				reactHook.canChangeProps()
			) {
				result.props["data-btr-private-server-id"] = String(id)
				result.props["data-btr-private-server-owner"] = String(args[0]["isOwner"] === true)
			}

			return result
		},
	)
}

interface Found {
	parent: ReactElement
	element: ReactElement
}

const locate = (root: ReactElement, test: (element: ReactElement) => boolean, depth = 6): Found | null => {
	for (const child of [root.props.children].flat(16)) {
		if (!isElement(child)) {
			continue
		}

		if (test(child)) {
			return { parent: root, element: child }
		}

		const found = depth > 0 ? locate(child, test, depth - 1) : null

		if (found) {
			return found
		}
	}

	return null
}

const hasClass = (name: string) => (element: ReactElement) =>
	typeof element.props.className === "string" && element.props.className.split(/\s+/).includes(name)

const insertAfter = ({ parent, element }: Found, additions: unknown[]) => {
	const siblings = [parent.props.children].flat(16)
	const inserted = additions.filter(Boolean).map((addition) => reactHook.insertable(addition))
	siblings.splice(siblings.indexOf(element) + 1, 0, ...inserted)
	parent.props.children = siblings
}

/** Roblox's own gauge is a separate component out of reach here, so the css hides it. */
const fillBar = (props: ServerCardProps, block: ServerBlock | null) => {
	const fill = playerFill(props.currentPlayersCount, props.maxPlayers)

	if (!fill) {
		return null
	}

	// A full server only reads as full where Full Server Indicators asked for it.
	const full = block === "full" || block === "held"
	const level = full ? "full" : fill.level === "full" ? "busy" : fill.level

	return h(
		"div",
		{
			key: "btr-server-fill",
			className: `btr-server-fill btr-server-fill-${level}`,
			"aria-hidden": true,
		},
		h("div", { className: "btr-server-fill-bar", style: { width: `${fill.percent}%` } }),
	)
}

const extendServerId = (
	result: ReactElement,
	props: ServerCardProps,
	details: ServerDetails | null,
	options: CardOptions,
) => {
	let id = locate(result, hasClass("server-id-text"))
	const serverDetails =
		!id && options.fullId && props.id ? locate(result, hasClass("game-server-details")) : null

	// Friends' servers come without an ID line. They get one like the others.
	if (serverDetails) {
		const element = h("div", { key: "btr-server-id", className: "server-id-text text-info xsmall" })

		serverDetails.element.props.children = [serverDetails.element.props.children, element].flat(16)
		id = { parent: serverDetails.element, element }
	}

	if (!id || !props.id) {
		return
	}

	if (options.fullId) {
		const friends = props.serverListType === "friends"

		id.element.props.className = `${id.element.props.className} btr-server-id-full`
		id.element.props["title"] = "Server ID"
		// Someone could find a friend's server from its ID, as on a stream.
		id.element.props.children = [
			h(
				"span",
				{
					key: "id",
					className: friends ? "btr-server-id-spoiler" : undefined,
					title: friends ? "Server ID. Point at it to show it" : undefined,
				},
				props.id,
			),
		]
	}

	if (options.address) {
		const dataCenter = joinInfoOf(details)?.dataCenterId

		insertAfter(id, [
			h(
				"div",
				{ key: "btr-server-address", className: "btr-server-address text-info xsmall" },
				h("span", { title: "Server IP" }, addressOf(details) ?? "---"),
				h("span", { title: "Datacenter ID" }, dataCenter ? `DC ${dataCenter}` : "---"),
			),
		])
	}
}

export const extendServerCard = (
	result: unknown,
	props: ServerCardProps,
	details: ServerDetails | null,
	options: CardOptions | null,
	place: PlaceOptions,
	versions: VersionRange | null,
) => {
	const status = isElement(result) ? locate(result, hasClass("rbx-game-status")) : null

	if (!status || !isElement(result)) {
		return
	}

	const block = options ? blockOf(props, details, options) : null
	const added: unknown[] = []

	if (options && versions) {
		const lines = infoLines(props, details, options, versions, block)
		// Reserve the lines every server can have, so Join buttons in a row stay level.
		const reserved = [options.uptime, options.version].filter(Boolean).length

		if (lines.length || reserved) {
			added.push(
				h(
					"div",
					{
						key: "btr-server-info",
						className: "btr-server-info text-info",
						style: { minHeight: `${reserved * INFO_ROW_HEIGHT}px` },
					},
					...lines,
				),
			)
		}

		added.push(fillBar(props, block))
	}

	const chips = placeChips(props, details, options, place)

	if (chips.length || options?.performance || place.ping || place.region) {
		added.push(h("div", { key: "btr-server-chips", className: "btr-server-chips" }, ...chips))
	}

	if (added.some(Boolean)) {
		insertAfter(status, added)
	}

	if (options) {
		extendServerId(result, props, details, options)
	}

	const join =
		block === "full" || block === "held" ? locate(result, hasClass("game-server-join-btn")) : null

	if (join && typeof join.element.props.children === "string") {
		join.element.props.children = "Join (Full)"
		join.element.props.className = `${join.element.props.className} btr-server-full-join`
	}
}
