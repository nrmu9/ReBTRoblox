import { reactHook } from "@/entries/inject/react"
import type { ServerDetails } from "@/core/messages"
import {
	formatUptime,
	performanceOf,
	SERVER_BLOCK_TEXT,
	serverBlock,
	type ServerBlock,
} from "@/feat/servers/format"

// What Server List Modifications adds to each server card, in the page world
// because the cards are Roblox's React: changing what a card renders keeps the
// additions through every render, where changing its DOM would be undone.
// The public, friends and private lists all draw the same card.

/** How often a card's uptime is written again. It shows minutes, so this is plenty. */
const UPTIME_TICK = 30e3

/** A row's height with the gap after it, as css/gamedetails.css sets them. */
const INFO_ROW_HEIGHT = 20

/** Which parts are on, read once when the page starts: hooks can't come and go between renders. */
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
	gamedetails.serverList
		? {
				uptime: !!gamedetails.serverUptime,
				version: !!gamedetails.serverVersion,
				fullId: !!gamedetails.fullServerId,
				fullIndicators: !!gamedetails.fullServerIndicators,
				performance: !!gamedetails.serverPerformance,
				misc: !!gamedetails.miscIndicators,
				address: !!gamedetails.serverAddress,
			}
		: null

// The newest and oldest version among the servers looked up on this page, so
// a card can say it runs the newest. Shared, so every card hears of a newer one.
let versionState: any = null

const versionRange = () => (versionState ??= reactHook.createGlobalState({ newest: 0, oldest: 0 }))

/** Takes note of a looked up server's version. */
export const noteServerVersion = (details: ServerDetails | null | undefined) => {
	const version = details?.info?.placeVersion

	if (!version) {
		return
	}

	const state = versionRange()
	const { newest, oldest } = state.value

	if (version > newest || !oldest || version < oldest) {
		state.set({ newest: Math.max(newest, version), oldest: oldest ? Math.min(oldest, version) : version })
	}
}

const Uptime = ({ startedAt }: { startedAt: number }) => {
	const [now, setNow] = React.useState(Date.now())

	React.useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), UPTIME_TICK)
		return () => clearInterval(timer)
	}, [])

	return formatUptime(now - startedAt)
}

const infoRow = (key: string, icon: string, text: unknown, title?: string) =>
	React.createElement(
		"div",
		{ key, className: `btr-server-info-row btr-server-${key}`, title },
		React.createElement("span", { className: `icon icon-${icon}`, "aria-hidden": true }),
		React.createElement("span", { className: "btr-server-info-text text-overflow" }, text),
	)

const BLOCK_ICON: Record<ServerBlock, string> = {
	full: "regular-person",
	paid: "regular-shopping-basket",
	private: "regular-lock-closed",
	ended: "regular-circle-slash",
	denied: "regular-circle-slash",
}

/** Why the server can't be joined, if the parts that say so are on. */
const blockOf = (props: any, details: ServerDetails | null, options: CardOptions): ServerBlock | null => {
	const block = serverBlock(details?.status, details?.message)
	const full = block === "full" || (props.maxPlayers > 0 && props.currentPlayersCount >= props.maxPlayers)

	if (full) {
		return options.fullIndicators ? "full" : null
	}

	return block && options.misc ? block : null
}

const infoRows = (
	props: any,
	details: ServerDetails | null,
	options: CardOptions,
	versions: any,
	block: any,
) => {
	const rows: unknown[] = []
	const info = details?.info

	if (options.performance) {
		const performance = performanceOf(props.fps)

		if (performance) {
			rows.push(
				infoRow(
					"performance",
					performance.low ? "filled-wifi-signal-poor" : "filled-wifi-signal-good",
					`${performance.percent}% performance`,
					`The server runs at ${Math.round(props.fps)} frames a second`,
				),
			)
		}
	}

	if (options.uptime && info?.startedAt) {
		rows.push(
			infoRow(
				"uptime",
				"regular-clock",
				React.createElement(Uptime, { startedAt: info.startedAt }),
				`Running since ${new Date(info.startedAt).toLocaleString()}`,
			),
		)
	}

	if (options.version && info?.placeVersion) {
		const newest = versions.newest > versions.oldest && info.placeVersion === versions.newest
		rows.push(
			infoRow(
				"version",
				"regular-tag",
				`Version ${info.placeVersion}${newest ? " (newest)" : ""}`,
				newest ? "Runs the newest version among the servers looked up here" : undefined,
			),
		)
	}

	if (block) {
		rows.push(infoRow("block", BLOCK_ICON[block as ServerBlock], SERVER_BLOCK_TEXT[block as ServerBlock]))
	}

	return rows
}

/**
 * Puts each server's id on its row in Roblox's private server list, which is
 * not the card the other lists use, for the content script to pin and lay out.
 */
export const tagPrivateServerRows = () => {
	reactHook.hijackConstructor(
		(props: any) => "vipServerId" in props && "onJoinClick" in props,
		(target: any, thisArg: any, args: any[]) => {
			const result = target.apply(thisArg, args)
			const id = args[0]?.vipServerId

			if (
				result?.props &&
				(typeof id === "number" || typeof id === "string") &&
				reactHook.canChangeProps()
			) {
				result.props["data-btr-private-server-id"] = String(id)
			}

			return result
		},
	)
}

/** An element in a render result, and the element whose children it is among. */
interface Found {
	parent: any
	element: any
}

/** The first element under `root` that passes `test`, within a few levels. */
const locate = (root: any, test: (element: any) => boolean, depth = 6): Found | null => {
	for (const child of [root?.props?.children].flat(16)) {
		if (!child?.props) {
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

const hasClass = (name: string) => (element: any) =>
	typeof element.props.className === "string" && element.props.className.split(/\s+/).includes(name)

/** Puts `addition` right after a found element, among its siblings. */
const insertAfter = ({ parent, element }: Found, addition: unknown) => {
	const siblings = [parent.props.children].flat(16)
	siblings.splice(siblings.indexOf(element) + 1, 0, reactHook.insertable(addition))
	parent.props.children = siblings
}

/** A hook for a card: the newest and oldest version looked up on the page, kept current. */
export const useServerVersions = () => reactHook.useGlobalState(versionRange())

/**
 * Adds the info rows, the whole server ID with its address under it, and the
 * full mark to a card's render result. `details` is the server's lookup, or
 * null while it is on its way or when lookups are off; `versions` is from
 * useServerVersions.
 */
export const extendServerCard = (
	result: any,
	props: any,
	details: ServerDetails | null,
	options: CardOptions,
	versions: { newest: number; oldest: number },
) => {
	const block = blockOf(props, details, options)
	const rows = infoRows(props, details, options, versions, block)
	const status = locate(result, hasClass("rbx-game-status"))

	// Room for the rows every server can have, so the Join buttons of a line of
	// cards stay level while lookups arrive, or when one server lacks a row.
	const reserved = [options.performance, options.uptime, options.version].filter(Boolean).length

	if ((rows.length || reserved) && status) {
		insertAfter(
			status,
			React.createElement(
				"div",
				{
					key: "btr-server-info",
					className: "btr-server-info text-info",
					style: { minHeight: `${reserved * INFO_ROW_HEIGHT}px` },
				},
				rows,
			),
		)
	}

	let id = locate(result, hasClass("server-id-text"))
	const serverDetails =
		!id && options.fullId && props.id ? locate(result, hasClass("game-server-details")) : null

	// Friends' servers come without an ID line; they get one like the others.
	if (serverDetails) {
		const element = React.createElement("div", {
			key: "btr-server-id",
			className: "server-id-text text-info xsmall",
		})

		serverDetails.element.props.children = [serverDetails.element.props.children, element].flat(16)
		id = { parent: serverDetails.element, element }
	}

	if (id && props.id) {
		if (options.fullId) {
			const friends = props.serverListType === "friends"

			id.element.props.className += " btr-server-id-full"
			// Someone could find a friend's server from its ID, as on a stream.
			id.element.props.children = [
				"ID: ",
				React.createElement(
					"span",
					{
						key: "id",
						className: friends ? "btr-server-id-spoiler" : undefined,
						title: friends ? "Point at it to show it" : undefined,
					},
					props.id,
				),
			]
		}

		if (options.address) {
			const dataCenter = details?.info?.dataCenterId

			insertAfter(
				id,
				React.createElement(
					"div",
					{ key: "btr-server-address", className: "btr-server-address text-info xsmall" },
					React.createElement("span", { title: "Server IP" }, details?.address ?? "---"),
					React.createElement(
						"span",
						{ title: "Datacenter ID" },
						dataCenter ? `DC ${dataCenter}` : "---",
					),
				),
			)
		}
	}

	const join = block === "full" ? locate(result, hasClass("game-server-join-btn")) : null

	if (join && typeof join.element.props.children === "string") {
		join.element.props.children = "Join (Full)"
		join.element.props.className += " btr-server-full-join"
	}
}
